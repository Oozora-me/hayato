import { bidRank, parseBid, type Call, type Suit } from '@hayato/bridge-core';
import type { HandView } from '@hayato/bridge-constraints';
import type { CallFacts } from '@hayato/bridge-system';

/**
 * 代码级自然 fallback 层（对照 BridgeBidder inference/fallback.py）：
 * 当规则森林没有硬命中/合理软拟合时，不再默认 Pass，而是按通用桥牌逻辑生成
 * 有意义的候选（加叫 / 新花 / 无将 / 加倍 / 逼局落位），保证：
 *  - 逼局未到局时绝不 Pass 出局；
 *  - 己方已到局且无逼叫时不发明加叫；
 *  - 等级按总点/支持点/套长判断；
 *  - 所有候选带 isUndiscussed 语义（mode='fallback'）。
 */
export interface NaturalFallback {
  call: Call;
  priority: number;
  show: string;
  forcing: 'none' | 'one_round' | 'game';
  agreedSuit?: Suit;
  penaltyPass?: boolean;
}

export interface FallbackInput {
  legal: readonly Call[];
  facts: CallFacts;
  view: HandView;
  /** 本方是否已经叫过牌（决定 Pass 的含义） */
  weHaveActed: boolean;
}

const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
const NEW_SUIT_MIN: Record<number, number> = { 1: 6, 2: 10, 3: 12, 4: 14, 5: 16, 6: 18, 7: 20 };
const RAISE_MIN: Record<number, number> = { 2: 6, 3: 10, 4: 12, 5: 15, 6: 18, 7: 21 };
const NT_RANGES: Record<number, [number, number]> = { 1: [6, 11], 2: [11, 14], 3: [14, 19], 4: [19, 22] };

function cheapestLegalInSuit(legal: readonly Call[], suit: string, minLevel = 1): { call: Call; level: number } | null {
  let best: { call: Call; level: number; rank: number } | null = null;
  for (const call of legal) {
    const bid = parseBid(call);
    if (!bid || bid.denom !== suit || bid.level < minLevel) continue;
    const rank = bidRank(call);
    if (rank === null) continue;
    if (!best || rank < best.rank) best = { call, level: bid.level, rank };
  }
  return best ? { call: best.call, level: best.level } : null;
}

function legalCallAt(legal: readonly Call[], level: number, suit: string): Call | null {
  const want = `${level}${suit}` as Call;
  return legal.includes(want) ? want : null;
}

function fitPoints(view: HandView, trump: Suit): number {
  const hcp = view.hcp();
  const dist = (['S', 'H', 'D', 'C'] as Suit[]).reduce((sum, s) => {
    const len = view.length(s);
    return sum + (len === 0 ? 3 : len === 1 ? 2 : len === 2 ? 1 : 0);
  }, 0);
  const extraTrump = Math.max(0, view.length(trump) - 4);
  return hcp + dist + extraTrump;
}

function isGameContract(call: Call): boolean {
  const bid = parseBid(call);
  if (!bid) return false;
  if (bid.denom === 'NT') return bid.level >= 3;
  if (bid.denom === 'H' || bid.denom === 'S') return bid.level >= 4;
  return bid.level >= 5;
}

function isBalancedish(view: HandView): boolean {
  const [a, b, c] = view.shapeSorted();
  return a <= 5 && c >= 2 && !(a === 5 && b === 5);
}

export function generateNaturalFallbacks(input: FallbackInput): NaturalFallback[] {
  const { legal, facts, view } = input;
  const out: NaturalFallback[] = [];
  const hcp = view.hcp();
  const seen = new Set<Call>();
  const add = (cand: NaturalFallback) => {
    if (!legal.includes(cand.call) || seen.has(cand.call)) return;
    seen.add(cand.call);
    out.push(cand);
  };

  const highest = facts.highest_bid ? parseBid(facts.highest_bid) : null;
  const gameReached = highest ? isGameContract(facts.highest_bid!) : false;
  const ourSideHolds = facts.highest_bid_by === 'ours';
  const gfActive = Boolean(facts.game_force_active);
  const passForbidden = (gfActive || Boolean(facts.forcing_active)) && !gameReached && !facts.opponent_bid;
  // 己方在竞争或已到局且无逼叫时，不发明加叫（BB quiet 逻辑）
  const quiet = ourSideHolds && !gfActive && (Boolean(facts.opponent_bid) || gameReached);

  // ---- Pass ----
  if (!passForbidden) {
    const priority = quiet ? 30 : input.weHaveActed ? 8 : 4;
    add({ call: 'P', priority, show: input.weHaveActed ? 'Pass：无可叫（自然等待/止叫）' : 'Pass：弱牌无合适开叫/应叫', forcing: 'none' });
  }

  // ---- 加叫同伴套 / 已约定将牌 ----
  const raiseSuits: Suit[] = [];
  if (facts.agreed_suit && facts.agreed_suit !== 'none') raiseSuits.push(facts.agreed_suit as Suit);
  if (facts.partner_suit && facts.partner_suit !== 'none' && !raiseSuits.includes(facts.partner_suit as Suit)) {
    raiseSuits.push(facts.partner_suit as Suit);
  }
  if (!quiet) {
    for (const suit of raiseSuits) {
      const cheapest = cheapestLegalInSuit(legal, suit);
      if (!cheapest || cheapest.level > 4) continue;
      if (view.length(suit) < 3) continue;
      const sp = fitPoints(view, suit);
      const lo = RAISE_MIN[cheapest.level] ?? 20;
      const nextLo = RAISE_MIN[cheapest.level + 1] ?? 40;
      // 非竞争且未到局时，便宜加叫只覆盖到下一档前（强牌走加叫到局，避免 25 点只叫 2S）
      const hi = quiet || facts.opponent_bid || cheapest.level >= 4 ? 40 : nextLo - 1;
      if (sp >= lo && sp <= hi) {
        add({
          call: cheapest.call, priority: 12,
          show: `自然加叫：3+ ${suit}，约 ${lo}-${hi >= 40 ? '40' : hi} 支持点`,
          forcing: 'none', agreedSuit: suit,
        });
      }
      if (cheapest.level < 4 && sp >= Math.max(12, nextLo)) {
        const gameCall = legalCallAt(legal, 4, suit);
        if (gameCall) {
          add({
            call: gameCall, priority: 12,
            show: `加叫到局：3+ ${suit}，${Math.max(12, nextLo)}+ 支持点`,
            forcing: 'none', agreedSuit: suit,
          });
        }
      }
    }

    // ---- 新花 / 再叫自己套（只到 3 阶）----
    const oppSuit = facts.opp_suit && facts.opp_suit !== 'none' ? (facts.opp_suit as Suit) : null;
    for (const suit of SUITS) {
      if (raiseSuits.includes(suit) || suit === oppSuit) continue;
      const len = view.length(suit);
      if (len < 4) continue;
      for (let level = 1; level <= 3; level += 1) {
        const call = legalCallAt(legal, level, suit);
        if (!call) continue;
        const lo = NEW_SUIT_MIN[level] ?? 20;
        if (hcp >= lo) {
          const forcing = !gfActive && raiseSuits.length > 0 && level <= 2 ? 'one_round' : gfActive ? 'game' : 'none';
          add({
            call, priority: 11,
            show: `自然叫 ${suit}（4+ 张，约 ${lo}+ 点，未讨论局面）`,
            forcing,
            ...(('SHDC'.includes(suit) && len >= 4) ? {} : {}),
          });
        }
        break;
      }
    }

    // ---- 无将（1–3 阶，均型 + 点力区间）----
    if (isBalancedish(view)) {
      for (const level of [1, 2, 3] as const) {
        const call = legalCallAt(legal, level, 'NT');
        if (!call) continue;
        const [lo, hi] = NT_RANGES[level]!;
        if (hcp >= lo && hcp <= hi) {
          add({ call, priority: 10, show: `自然无将：${lo}-${hi} 点均型（未讨论局面）`, forcing: 'none' });
        }
        break;
      }
    }
  }

  // ---- 逼局未到局：必须落位（绝不 Pass）----
  if (passForbidden) {
    const partner = facts.partner_suit && facts.partner_suit !== 'none' ? (facts.partner_suit as Suit) : null;
    if (partner === 'H') {
      const c4h = legalCallAt(legal, 4, 'H');
      if (c4h) add({ call: c4h, priority: 14, show: '逼局落位：加叫同伴 ♥ 到 4♥', forcing: 'game', agreedSuit: 'H' });
    }
    if (partner === 'S') {
      const c4s = legalCallAt(legal, 4, 'S');
      if (c4s) add({ call: c4s, priority: 14, show: '逼局落位：加叫同伴 ♠ 到 4♠', forcing: 'game', agreedSuit: 'S' });
    }
    const c3nt = legalCallAt(legal, 3, 'NT');
    if (c3nt && isBalancedish(view)) {
      add({ call: c3nt, priority: 13, show: '逼局落位：均型叫 3NT', forcing: 'game' });
    }
    if (facts.asking_pending) {
      // 问叫未答且规则缺席时由上层语义答叫处理；此处不添乱
    }
    // 保底：最便宜合法叫品（优先非 NT 的 4 阶/3 阶自然套；否则最便宜叫品）
    if (out.filter((x) => x.call !== 'P').length === 0) {
      const cheapest = legal
        .filter((c) => parseBid(c) !== null)
        .sort((a, b) => (bidRank(a) ?? 999) - (bidRank(b) ?? 999))[0];
      if (cheapest) add({ call: cheapest, priority: 7, show: `逼局落位：最便宜合法叫品 ${cheapest}`, forcing: 'game' });
    }
  }

  // 保底 Pass（即使 GF 也总得返回点东西；上层会在 GF 时优先非 Pass）
  if (out.length === 0) add({ call: 'P', priority: 1, show: 'Pass：无合适候选', forcing: 'none' });
  return out.sort((a, b) => b.priority - a.priority || (bidRank(a.call) ?? 999) - (bidRank(b.call) ?? 999));
}
