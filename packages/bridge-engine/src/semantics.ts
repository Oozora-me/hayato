import { parseBid, type Call, type Rank, type Suit } from '@hayato/bridge-core';
import type { CallFacts, EstablishSpec } from '@hayato/bridge-system';

/**
 * 通用语义推断层（M2 补充）：当规则森林没有明确定义某个叫品时，不直接判“未讨论”，
 * 而是按叫牌事实（facts）推断它在通用桥牌语义下最可能的含义。
 * 注意：推断只用于解释与知识更新（如 4NT 建立关键张问叫），不替代精确规则的优先级；
 * 精确规则命中时永远以规则为准。
 */
export interface CallSemantics {
  category: string;
  text: string;
  establishes?: EstablishSpec;
}

export interface SemanticsContext {
  call: Call;
  facts: CallFacts;
  rkcbEnabled?: boolean;
}

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣', NT: 'NT' };

export function inferCallSemantics(ctx: SemanticsContext): CallSemantics {
  const { call, facts } = ctx;
  const rkcbEnabled = ctx.rkcbEnabled ?? false;
  if (call === 'P') {
    if ((facts.forcing_active || facts.game_force_active) && !facts.opponent_bid) {
      return { category: 'pass', text: 'Pass：逼叫尚未结束，未到局且未被争叫时不能 Pass' };
    }
    return { category: 'pass', text: 'Pass：等待/止叫（无更合适叫品）' };
  }
  if (call === 'X') {
    return {
      category: 'double',
      text: facts.opponent_bid
        ? '加倍：对方叫牌后的技术性/惩罚性加倍（通用语义：按位置与牌型判定）'
        : '加倍：惩罚性加倍',
    };
  }
  if (call === 'XX') {
    return { category: 'redouble', text: '再加倍：对方加倍后的示强/求罚（通用语义）' };
  }
  const bid = parseBid(call);
  if (!bid) return { category: 'unknown', text: '无法解析的叫品' };
  const agreed = facts.agreed_suit && facts.agreed_suit !== 'none' ? facts.agreed_suit : 'none';
  const partnerSuit = facts.partner_suit && facts.partner_suit !== 'none' ? facts.partner_suit : 'none';
  const fitSuit = agreed !== 'none' ? agreed : partnerSuit;

  if (bid.denom === 'NT' && bid.level === 4) {
    // 4NT：已配合（高花或已约定将牌）→ 关键张/Blackwood 问叫；否则 → 定量邀请
    if (fitSuit !== 'none') {
      const conv = rkcbEnabled ? 'rkcb' : 'blackwood';
      return {
        category: 'keycard_ask',
        text: rkcbEnabled
          ? `4NT 关键张问叫（RKCB 1430，将牌 ${SUIT_SYMBOL[fitSuit] ?? fitSuit}）`
          : `4NT Blackwood 问 A（将牌 ${SUIT_SYMBOL[fitSuit] ?? fitSuit}；RKCB 开关关闭时按 Blackwood 约定）`,
        establishes: { asking: conv, agreedSuit: fitSuit as Suit, forcing: 'game', gameForce: true },
      };
    }
    return {
      category: 'quantitative_4nt',
      text: '4NT 定量邀请：无配合时的自然无将邀请（邀请 6NT）',
      establishes: { forcing: 'none' },
    };
  }
  if (bid.denom === 'NT' && bid.level === 5) {
    return { category: 'nt_5', text: '5NT：无将邀请小满贯/大满贯（通用语义）' };
  }
  if (facts.opp_suit && facts.opp_suit !== 'none' && bid.denom === facts.opp_suit) {
    return { category: 'cue', text: `扣叫对手 ${SUIT_SYMBOL[bid.denom]} 套：显示控制/配合（通用语义）` };
  }
  if (partnerSuit !== 'none' && bid.denom === partnerSuit) {
    return { category: 'raise_or_return', text: `回到同伴 ${SUIT_SYMBOL[bid.denom]} 套：支持/示弱（通用语义）` };
  }
  if (facts.unbid_suits && (facts.unbid_suits as Suit[]).includes(bid.denom as Suit)) {
    return { category: 'natural_new_suit', text: `自然叫新花色 ${SUIT_SYMBOL[bid.denom]}（未叫套，通用语义）` };
  }
  if (bid.denom === 'NT') {
    return { category: 'natural_nt', text: `${bid.level}NT：自然无将叫品（通用语义）` };
  }
  return {
    category: 'natural_suit',
    text: `自然叫 ${SUIT_SYMBOL[bid.denom] ?? bid.denom}${bid.level} 阶套（通用语义推断）`,
  };
}

/** 语义应答：同伴 4NT 问关键张/问 A 时，根据手牌直接计算答叫（无规则状态时的安全网） */
export function semanticKeycardReply(
  hand: Partial<Record<Suit, readonly Rank[]>>,
  facts: CallFacts,
): { call: Call; text: string; convention: string } | null {
  if (!facts.asking_pending) return null;
  const convention = facts.asking_convention ?? 'blackwood';
  const trump = facts.agreed_suit && facts.agreed_suit !== 'none' ? (facts.agreed_suit as Suit) : null;
  const aces = (['S', 'H', 'D', 'C'] as Suit[]).filter((s) => hand[s]?.includes('A')).length;
  if (convention === 'rkcb' && trump) {
    const keycards = aces + (hand[trump]?.includes('K') ? 1 : 0);
    const hasQ = hand[trump]?.includes('Q') ?? false;
    if (keycards === 1 || keycards === 4) return { call: '5C', text: `5♣：RKCB 答叫（${keycards} 个关键张）`, convention };
    if (keycards === 0 || keycards === 3) return { call: '5D', text: `5♦：RKCB 答叫（${keycards} 个关键张）`, convention };
    if (keycards === 2 && !hasQ) return { call: '5H', text: '5♥：RKCB 答叫（2 个关键张，无将牌 Q）', convention };
    return { call: '5S', text: '5♠：RKCB 答叫（2 个关键张，有将牌 Q）', convention };
  }
  // Blackwood 问 A
  const map: Record<number, Call> = { 0: '5C', 4: '5C', 1: '5D', 2: '5H', 3: '5S' };
  const call = map[aces] ?? '5C';
  return { call, text: `${call === '5C' ? '5♣' : call === '5D' ? '5♦' : call === '5H' ? '5♥' : '5♠'}：Blackwood 答叫（${aces} 个 A）`, convention: 'blackwood' };
}
