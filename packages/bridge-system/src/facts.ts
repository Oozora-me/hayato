import type { Call, Suit } from '@hayato/bridge-core';
import { nextSeat, parseBid, sideOf } from '@hayato/bridge-core';
import type { CallFacts, ConfigValue, FactContext, Phase, Role } from './types';

function seatCalls(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): Array<{ call: Call; index: number }> {
  const out: Array<{ call: Call; index: number }> = [];
  for (let i = 0; i < auction.length; i += 1) {
    if (nextSeat(dealer, i) === seat) out.push({ call: auction[i]!, index: i });
  }
  return out;
}

function firstNonPassIndexBy(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): number {
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P' && nextSeat(dealer, i) === seat) return i;
  }
  return -1;
}

/** 花色叫品（忽略 P/X/XX/NT）→ Suit | 'none' */
function suitOfCall(call: Call | undefined): Suit | 'none' {
  if (!call) return 'none';
  const bid = parseBid(call);
  if (!bid || bid.denom === 'NT') return 'none';
  return bid.denom;
}

function lastSuitBid(calls: readonly Call[]): Suit | 'none' {
  for (let i = calls.length - 1; i >= 0; i -= 1) {
    const s = suitOfCall(calls[i]!);
    if (s !== 'none') return s;
  }
  return 'none';
}

function isOurSeat(dealer: 'N' | 'E' | 'S' | 'W', index: number, seat: 'N' | 'E' | 'S' | 'W'): boolean {
  return sideOf(nextSeat(dealer, index)) === sideOf(seat);
}

/** 4NT 之后紧接着的 5 阶答叫不当作自然花色，避免把 RKCB 的 5♦ 读成方块配合 */
function keycardReplyIndexes(auction: readonly Call[]): Set<number> {
  const skip = new Set<number>();
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== '4NT') continue;
    for (let j = i + 1; j < auction.length; j += 1) {
      if (auction[j] === 'P') continue;
      const bid = parseBid(auction[j]!);
      if (bid && bid.level === 5) skip.add(j);
      break;
    }
  }
  return skip;
}

const SUIT_RANK: Record<Suit, number> = { C: 1, D: 2, H: 3, S: 4 };

function bidIsGame(call: Call): boolean {
  const bid = parseBid(call);
  if (!bid) return false;
  if (bid.denom === 'NT') return bid.level >= 3;
  if (bid.denom === 'H' || bid.denom === 'S') return bid.level >= 4;
  return bid.level >= 5;
}

function opponentActed(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): boolean {
  return auction.some((call, i) => call !== 'P' && !isOurSeat(dealer, i, seat));
}

function isReverseCall(
  auction: readonly Call[],
  dealer: 'N' | 'E' | 'S' | 'W',
  seat: 'N' | 'E' | 'S' | 'W',
  index: number,
): boolean {
  let openIdx = -1;
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P') {
      openIdx = i;
      break;
    }
  }
  if (openIdx < 0 || index !== openIdx + 4) return false;
  if (!isOurSeat(dealer, openIdx, seat) || opponentActed(auction, dealer, seat)) return false;
  const openBid = parseBid(auction[openIdx]!);
  const resp = auction[openIdx + 2] ? parseBid(auction[openIdx + 2]!) : null;
  const rebid = parseBid(auction[index]!);
  return Boolean(openBid && openBid.level === 1 && openBid.denom !== 'NT' && auction[openIdx + 1] === 'P'
    && resp && auction[openIdx + 3] === 'P' && rebid && rebid.level === 2 && rebid.denom !== 'NT'
    && rebid.denom !== openBid.denom && rebid.denom !== resp.denom
    && SUIT_RANK[rebid.denom] > SUIT_RANK[openBid.denom]);
}

function isFourthSuitCall(
  auction: readonly Call[],
  dealer: 'N' | 'E' | 'S' | 'W',
  seat: 'N' | 'E' | 'S' | 'W',
  index: number,
): boolean {
  if (opponentActed(auction, dealer, seat)) return false;
  const suit = suitOfCall(auction[index]);
  if (suit === 'none') return false;
  const before = ourSuitsBefore(auction, dealer, seat, index);
  return before.size >= 3 && !before.has(suit);
}

function lastOurBid(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): { call: Call; index: number } | null {
  for (let i = auction.length - 1; i >= 0; i -= 1) {
    const call = auction[i]!;
    if (call === 'P' || call === 'X' || call === 'XX') continue;
    if (!isOurSeat(dealer, i, seat)) continue;
    return { call, index: i };
  }
  return null;
}

function ourSuitsBefore(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W', end: number): Set<Suit> {
  const suits = new Set<Suit>();
  for (let i = 0; i < end; i += 1) {
    if (!isOurSeat(dealer, i, seat)) continue;
    const suit = suitOfCall(auction[i]);
    if (suit !== 'none') suits.add(suit);
  }
  return suits;
}

/** 在知识为空时，仅凭叫牌进程推断将牌配合、逼叫与局况逼叫（D4/D31） */
export function inferAuctionSide(
  auction: readonly Call[],
  dealer: 'N' | 'E' | 'S' | 'W',
  seat: 'N' | 'E' | 'S' | 'W',
  opts?: { forcing1nt?: boolean },
): { agreedSuit: Suit | 'none'; gameForce: boolean; forcing: boolean } {
  const skip = keycardReplyIndexes(auction);
  const mySuits = new Set<Suit>();
  const partnerSuits = new Set<Suit>();
  let agreed: Suit | 'none' = 'none';
  let gameForce = false;
  let forcing = false;

  for (let i = 0; i < auction.length; i += 1) {
    if (!isOurSeat(dealer, i, seat) || skip.has(i)) continue;
    const call = auction[i]!;
    if (call === 'P' || call === 'X' || call === 'XX') continue;
    const bid = parseBid(call);
    if (!bid || bid.denom === 'NT') continue;
    const actor = nextSeat(dealer, i);
    if (actor === seat) mySuits.add(bid.denom);
    else partnerSuits.add(bid.denom);
    if (mySuits.has(bid.denom) && partnerSuits.has(bid.denom)) agreed = bid.denom;
  }

  let openIdx = -1;
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P') {
      openIdx = i;
      break;
    }
  }
  if (openIdx >= 0 && isOurSeat(dealer, openIdx, seat)) {
    if (auction[openIdx] === '2C') {
      gameForce = true;
      forcing = true;
    }
    const openBid = parseBid(auction[openIdx]!);
    // A 2NT rebid after 1M–1S is not a Jacoby response to 1S.
    if ((openBid?.denom === 'H' || openBid?.denom === 'S') && openBid.level === 1
        && auction[openIdx + 1] === 'P' && auction[openIdx + 2] === '2NT') {
      agreed = openBid.denom;
      gameForce = forcing = true;
    }
    if (openBid && openBid.level === 1 && openBid.denom !== 'NT') {
      // Only the immediate, uncontested response by an unpassed hand is a 2/1.
      const response = auction[openIdx + 2];
      const resp = response && parseBid(response);
      if (openIdx < 2 && auction[openIdx + 1] === 'P' && resp && resp.level === 2
          && resp.denom !== 'NT' && resp.denom !== openBid.denom) {
        gameForce = true;
        forcing = true;
      }
    }
  }

  const forcing1nt = opts?.forcing1nt !== false;
  if (forcing1nt && openIdx >= 0 && isOurSeat(dealer, openIdx, seat)) {
    const openBid = parseBid(auction[openIdx]!);
    if ((openBid?.denom === 'H' || openBid?.denom === 'S') && openBid.level === 1
        && auction[openIdx + 1] === 'P' && auction[openIdx + 2] === '1NT') {
      forcing = true;
    }
  }

  if (openIdx >= 0 && isOurSeat(dealer, openIdx, seat) && !opponentActed(auction, dealer, seat)) {
    const openBid = parseBid(auction[openIdx]!);
    const resp = auction[openIdx + 2] ? parseBid(auction[openIdx + 2]!) : null;
    const rebidIdx = openIdx + 4;
    const rebid = auction[rebidIdx] ? parseBid(auction[rebidIdx]!) : null;
    if (openBid && openBid.level === 1 && openBid.denom !== 'NT' && auction[openIdx + 1] === 'P'
        && resp && auction[openIdx + 3] === 'P' && rebid && rebid.level === 2 && rebid.denom !== 'NT'
        && rebid.denom !== openBid.denom && rebid.denom !== resp.denom
        && SUIT_RANK[rebid.denom] > SUIT_RANK[openBid.denom]) {
      forcing = true;
    }
  }

  const last = lastOurBid(auction, dealer, seat);
  if (last && !opponentActed(auction, dealer, seat)) {
    const lastSuit = suitOfCall(last.call);
    const before = ourSuitsBefore(auction, dealer, seat, last.index);
    if (lastSuit !== 'none' && before.size >= 3 && !before.has(lastSuit)) forcing = true;
  }

  if (!gameForce && forcing) {
    const lastIsOneRound = Boolean(last && nextSeat(dealer, last.index) !== seat && (
      (forcing1nt && last.call === '1NT')
      || isReverseCall(auction, dealer, seat, last.index)
      || isFourthSuitCall(auction, dealer, seat, last.index)
    ));
    if (!lastIsOneRound) forcing = false;
  }

  // A natural raise establishes a fit, not a forcing obligation.
  return { agreedSuit: agreed, gameForce, forcing };
}

export function passBlockedByForce(facts: { forcing_active?: boolean; game_force_active?: boolean; opponent_bid?: boolean; highest_bid?: Call }): boolean {
  if (facts.opponent_bid) return false;
  if (facts.highest_bid && bidIsGame(facts.highest_bid)) return false;
  return Boolean(facts.forcing_active || facts.game_force_active);
}

function computeRole(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): Role {
  const partner = nextSeat(seat, 2);
  const opp1 = nextSeat(seat, 1);
  const opp2 = nextSeat(seat, 3);
  const myBids = seatCalls(auction, dealer, seat).filter((c) => c.call !== 'P');
  if (myBids.length > 0) return 'rebidder';
  let first = -1;
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P') {
      first = i;
      break;
    }
  }
  if (first < 0) return 'opener';
  const partnerFirst = firstNonPassIndexBy(auction, dealer, partner);
  const oppFirst = Math.min(
    firstNonPassIndexBy(auction, dealer, opp1) < 0 ? Infinity : firstNonPassIndexBy(auction, dealer, opp1),
    firstNonPassIndexBy(auction, dealer, opp2) < 0 ? Infinity : firstNonPassIndexBy(auction, dealer, opp2),
  );
  if (partnerFirst >= 0) {
    if (partnerFirst < oppFirst) return 'responder';
    if (partnerFirst < first) return 'responder'; // partner 先开叫、对手后争叫
    return 'advancer';
  }
  if (oppFirst < Infinity) return 'overcaller';
  return 'opener';
}

export function computeCallFacts(ctx: FactContext): CallFacts {
  const { auction, dealer, seat } = ctx;
  const partner = nextSeat(seat, 2);
  const lho = nextSeat(seat, 1);
  const rho = nextSeat(seat, 3);
  const myCalls = seatCalls(auction, dealer, seat);
  const partnerCalls = seatCalls(auction, dealer, partner);
  const rhoCalls = seatCalls(auction, dealer, rho);
  const lhoCalls = seatCalls(auction, dealer, lho);

  const partnerBids = partnerCalls.filter((c) => c.call !== 'P');
  const myBids = myCalls.filter((c) => c.call !== 'P');
  const oppBids = auction.filter((c, i) => c !== 'P' && sideOf(nextSeat(dealer, i)) !== sideOf(seat));
  const partnerLast = partnerBids[partnerBids.length - 1]?.call;
  const partnerSuit = lastSuitBid(partnerBids.map((c) => c.call));
  const myLast = myBids[myBids.length - 1]?.call;
  const myFirst = myBids[0]?.call;
  const partnerFirst = partnerBids[0]?.call;

  const usedSuits = new Set<Suit>();
  for (const call of auction) {
    const bid = parseBid(call);
    if (bid && bid.denom !== 'NT') usedSuits.add(bid.denom);
  }
  const unbid: Suit[] = (['S', 'H', 'D', 'C'] as Suit[]).filter((s) => !usedSuits.has(s));

  const facts: CallFacts = {};
  const myRole = computeRole(auction, dealer, seat);
  const partnerRole = computeRole(auction, dealer, partner);
  facts.my_role = myRole;
  facts.partner_role = partnerRole;
  facts.passed_hand = myCalls.some((c) => c.call === 'P');
  facts.partner_passed = partnerCalls.some((c) => c.call === 'P');
  facts.partner_bid = partnerBids.length > 0;
  facts.opponent_bid = oppBids.length > 0;
  facts.my_calls = myBids.length;
  if (partnerLast) facts.partner_last_call = partnerLast;
  facts.partner_suit = partnerSuit;
  facts.partner_last_suit = partnerSuit;
  facts.unbid_suits = unbid;
  if (auction.length > 0) {
    const lastIdx = auction.length - 1;
    const last = auction[lastIdx]!;
    const lastSeat = nextSeat(dealer, lastIdx);
    facts.last_call = last;
    facts.last_call_by = lastSeat === partner ? 'partner' : 'opponent';
    facts.last_call_is_pass = last === 'P';
    facts.last_call_is_double = last === 'X' || last === 'XX';
  }
  const rhoLast = rhoCalls[rhoCalls.length - 1]?.call;
  if (rhoLast) facts.rho_last_call = rhoLast;
  const lhoLast = lhoCalls[lhoCalls.length - 1]?.call;
  if (lhoLast) facts.lho_last_call = lhoLast;

  const side = ctx.sideState;
  const inferred = inferAuctionSide(auction, dealer, seat, {
    forcing1nt: ctx.system.isConventionEnabled('forcing_1nt'),
  });
  facts.game_force_active = Boolean(side?.gameForce) || inferred.gameForce || side?.forcing === 'game';
  facts.forcing_active = facts.game_force_active
    || inferred.forcing
    || (side?.forcing === 'one_round' && inferred.forcing);
  facts.asking_pending = Boolean(side?.askingPending);
  if (side?.asking) facts.asking_convention = side.asking;
  facts.agreed_suit = side?.agreedSuit ? side.agreedSuit : inferred.agreedSuit;

  // ---- facts v2 ----
  if (myLast) facts.my_last_call = myLast;
  facts.my_suit = lastSuitBid(myBids.map((c) => c.call));
  if (myFirst) facts.my_first_call = myFirst;
  facts.my_first_suit = suitOfCall(myFirst);
  if (partnerFirst) facts.partner_first_call = partnerFirst;
  facts.partner_first_suit = suitOfCall(partnerFirst);

  let firstSeat: 'N' | 'E' | 'S' | 'W' | null = null;
  let firstCall: Call | null = null;
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P') {
      firstSeat = nextSeat(dealer, i);
      firstCall = auction[i]!;
      break;
    }
  }
  facts.opening_side = firstSeat === null ? 'none' : sideOf(firstSeat) === sideOf(seat) ? 'ours' : 'theirs';
  facts.partner_opened = firstSeat === partner;
  facts.i_opened = firstSeat === seat;
  facts.partner_opened_suit = firstSeat === partner ? suitOfCall(firstCall ?? undefined) : 'none';

  const oppLast = oppBids[oppBids.length - 1];
  if (oppLast) facts.opp_last_call = oppLast;
  facts.opp_suit = lastSuitBid(oppBids);
  facts.opp_first_suit = suitOfCall(oppBids[0]);
  let oppHigh = 0;
  for (const c of oppBids) {
    const bid = parseBid(c);
    if (bid && bid.level > oppHigh) oppHigh = bid.level;
  }
  facts.opp_high_level = oppHigh;

  let highestCall: Call | null = null;
  let highestBy: 'ours' | 'theirs' | 'none' = 'none';
  for (let i = auction.length - 1; i >= 0; i -= 1) {
    const c = auction[i]!;
    if (c === 'P' || c === 'X' || c === 'XX') continue;
    highestCall = c;
    const s = nextSeat(dealer, i);
    highestBy = sideOf(s) === sideOf(seat) ? 'ours' : 'theirs';
    break;
  }
  if (highestCall) {
    const bid = parseBid(highestCall);
    facts.highest_bid = highestCall;
    facts.highest_bid_level = bid?.level ?? 0;
    facts.highest_bid_suit = bid?.denom ?? 'none';
    facts.highest_bid_by = highestBy;
  } else {
    facts.highest_bid_level = 0;
    facts.highest_bid_suit = 'none';
    facts.highest_bid_by = 'none';
  }

  const ourSideCalls = myBids.length + partnerBids.length;
  const phase: Phase = ourSideCalls === 0 ? 'opening' : ourSideCalls === 1 ? 'response' : ourSideCalls === 2 ? 'rebid' : 'later';
  facts.phase = phase;
  return facts;
}

export interface WhenEvalOptions {
  isConventionEnabled?: (id: string) => boolean;
  config?: Record<string, ConfigValue>;
}

export interface WhenEvalResult {
  ok: boolean;
  reason?: string;
}

export function inList(value: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) return expected.includes(value);
  return value === expected;
}

const FACT_LABEL: Record<string, string> = {
  my_role: '你的角色',
  partner_role: '同伴的角色',
  my_last_call: '你上一口叫品',
  my_first_call: '你的第一口叫品',
  partner_last_call: '同伴上一口叫品',
  partner_first_call: '同伴的第一口叫品',
  last_call: '上一口叫品',
  opening_side: '开叫方',
  i_opened: '是否由你开叫',
  partner_opened: '是否由同伴开叫',
  highest_bid: '当前最高叫品',
  highest_bid_by: '最高叫品属于哪一方',
  my_calls: '你已经叫过的次数',
  phase: '当前叫牌阶段',
};

const ROLE_LABEL: Record<string, string> = {
  opener: '开叫人', responder: '应叫人', overcaller: '争叫人', advancer: '争叫方同伴', rebidder: '再叫人', unknown: '未定',
};

function prettyCall(value: string): string {
  return value.replace(/S/g, '♠').replace(/H/g, '♥').replace(/D/g, '♦').replace(/C/g, '♣');
}

function showFactValue(key: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '还没有';
  if (Array.isArray(value)) return value.map((item) => showFactValue(key, item)).join('、');
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (key === 'opening_side' || key === 'highest_bid_by') {
    if (value === 'ours') return '我方';
    if (value === 'theirs') return '对方';
    if (value === 'none') return '还没有';
  }
  if (key === 'my_role' || key === 'partner_role') return ROLE_LABEL[String(value)] ?? String(value);
  if (typeof value === 'string') return prettyCall(value);
  return String(value);
}

function describeFactMismatch(key: string, actual: unknown, expected: unknown): string {
  const label = FACT_LABEL[key] ?? '当前局面';
  return `${label}是${showFactValue(key, actual)}，这条规则要求${showFactValue(key, expected)}`;
}

/** 所有合法 when 键（用于静态校验 UNKNOWN_FACT_KEY） */
export const FACT_KEYS: readonly string[] = [
  'my_role', 'partner_role', 'passed_hand', 'partner_passed', 'partner_bid', 'opponent_bid',
  'my_calls', 'partner_last_call', 'partner_suit', 'last_call', 'last_call_by',
  'last_call_is_pass', 'last_call_is_double', 'rho_last_call', 'lho_last_call', 'unbid_suits',
  'forcing_active', 'game_force_active', 'asking_pending', 'asking_convention', 'agreed_suit',
  'convention_enabled', 'convention_disabled', 'config', 'all', 'any', 'not',
  'my_last_call', 'my_suit', 'my_first_call', 'my_first_suit', 'partner_first_call',
  'partner_first_suit', 'partner_last_suit', 'partner_opened', 'partner_opened_suit',
  'i_opened', 'opening_side', 'opp_last_call', 'opp_suit', 'opp_first_suit', 'opp_high_level',
  'highest_bid', 'highest_bid_level', 'highest_bid_suit', 'highest_bid_by', 'phase',
];

/** `when` 求值（只判叫牌事实；不参与软拟合）。失败返回首因 reason。 */
export function evaluateWhen(when: CallFacts | undefined, facts: CallFacts, opts?: WhenEvalOptions): WhenEvalResult {
  if (!when) return { ok: true };
  for (const [key, expected] of Object.entries(when)) {
    if (expected === undefined) continue;
    switch (key) {
      case 'my_role':
      case 'partner_role': {
        const actual = facts[key];
        if (!actual || !inList(actual, expected)) {
          return { ok: false, reason: describeFactMismatch(key, actual, expected) };
        }
        break;
      }
      case 'convention_enabled': {
        const ids = Array.isArray(expected) ? expected : [expected];
        for (const id of ids) {
          if (!opts?.isConventionEnabled?.(String(id))) return { ok: false, reason: `约定叫 ${String(id)} 未启用` };
        }
        break;
      }
      case 'convention_disabled': {
        const ids = Array.isArray(expected) ? expected : [expected];
        for (const id of ids) {
          if (opts?.isConventionEnabled?.(String(id))) return { ok: false, reason: `约定叫 ${String(id)} 已启用（要求关闭）` };
        }
        break;
      }
      case 'config': {
        const cfg = expected as Record<string, ConfigValue>;
        for (const [k, v] of Object.entries(cfg)) {
          if (!opts || opts.config?.[k] !== v) return { ok: false, reason: `体系配置不满足：${k}=${String(opts?.config?.[k])}（要求 ${String(v)}）` };
        }
        break;
      }
      case 'unbid_suits': {
        const wanted = expected as Suit[];
        const actual = facts.unbid_suits ?? [];
        if (!wanted.every((s) => actual.includes(s))) return { ok: false, reason: `未叫花色不满足（当前未叫：${actual.join('') || '无'}）` };
        break;
      }
      case 'all': {
        for (const sub of expected as CallFacts[]) {
          const r = evaluateWhen(sub, facts, opts);
          if (!r.ok) return r;
        }
        break;
      }
      case 'any': {
        const list = expected as CallFacts[];
        if (list.length === 0) return { ok: false, reason: 'any 为空' };
        let firstReason: string | undefined;
        let matched = false;
        for (const sub of list) {
          const r = evaluateWhen(sub, facts, opts);
          if (r.ok) {
            matched = true;
            break;
          }
          if (firstReason === undefined) firstReason = r.reason;
        }
        if (!matched) return { ok: false, reason: firstReason ?? 'any 未满足' };
        break;
      }
      case 'not': {
        const r = evaluateWhen(expected as CallFacts, facts, opts);
        if (r.ok) return { ok: false, reason: 'not 条件被满足（应不满足）' };
        break;
      }
      default: {
        const actual = (facts as unknown as Record<string, unknown>)[key];
        const ok = Array.isArray(expected)
          ? inList(actual, expected)
          : JSON.stringify(actual) === JSON.stringify(expected);
        if (!ok) {
          return { ok: false, reason: describeFactMismatch(key, actual, expected) };
        }
      }
    }
  }
  return { ok: true };
}
