import type { Call, Contract, Denom, Seat } from './types';
import { nextSeat, sideOf } from './cards';

const DENOM_ORDER: Denom[] = ['C', 'D', 'H', 'S', 'NT'];
const DENOM_LABEL: Record<Denom, string> = { S: '♠', H: '♥', D: '♦', C: '♣', NT: 'NT' };

export const ALL_BIDS: readonly Call[] = (() => {
  const list: Call[] = [];
  for (let level = 1; level <= 7; level += 1) {
    for (const denom of DENOM_ORDER) list.push(`${level}${denom}` as Call);
  }
  return list;
})();
export const ALL_CALLS: readonly Call[] = [...ALL_BIDS, 'X', 'XX', 'P'];

export class IllegalCallError extends Error {
  code: 'ILLEGAL_CALL' | 'ILLEGAL_TURN' | 'AUCTION_ENDED';
  call?: string;
  seat?: Seat;
  constructor(code: IllegalCallError['code'], message: string, extra?: { call?: string; seat?: Seat }) {
    super(message);
    this.name = 'IllegalCallError';
    this.code = code;
    this.call = extra?.call;
    this.seat = extra?.seat;
  }
}

export interface BidValue {
  level: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  denom: Denom;
}

export function parseBid(call: string): BidValue | null {
  const m = /^([1-7])(NT|C|D|H|S)$/.exec(call);
  if (!m) return null;
  return { level: Number(m[1]) as BidValue['level'], denom: m[2] as Denom };
}

/** 叫品阶梯序值：1C=1 … 7NT=35；非叫品 null */
export function bidRank(call: string): number | null {
  const bid = parseBid(call);
  if (!bid) return null;
  return (bid.level - 1) * 5 + DENOM_ORDER.indexOf(bid.denom) + 1;
}

export function callLabel(call: Call | string): string {
  if (call === 'P') return 'P';
  if (call === 'X' || call === 'XX') return call;
  const bid = parseBid(call);
  if (!bid) return call;
  return `${bid.level}${DENOM_LABEL[bid.denom]}`;
}

/** 宽松解析标准叫品（接受 P/Pass、X/Dbl、1C/1♣/3NT/3N 等）；返回标准 Call 或 null */
export function parseCall(raw: string): Call | null {
  const token = raw.trim().toUpperCase().replace(/♠/g, 'S').replace(/♥/g, 'H').replace(/♦/g, 'D').replace(/♣/g, 'C');
  if (!token) return null;
  if (token === 'P' || token === 'PASS' || token === '—' || token === '-') return 'P';
  if (token === 'X' || token === 'DBL' || token === 'DOUBLE' || token === '×') return 'X';
  if (token === 'XX' || token === 'RDBL' || token === 'REDOUBLE') return 'XX';
  const m = /^([1-7])(NT|N|C|D|H|S)$/.exec(token);
  if (!m) return null;
  const denom = (m[2] === 'N' ? 'NT' : m[2]) as Denom;
  return `${m[1]}${denom}` as Call;
}

export interface AuctionState {
  turn: Seat;
  lastBid: Call | null;
  lastBidBy: Seat | null;
  doubled: 0 | 1 | 2;
  /** 最后一个非 Pass 叫品及其座位 */
  lastAction: { call: Call; seat: Seat } | null;
  consecutivePasses: number;
  hasBid: boolean;
  ended: boolean;
  /** 叫牌序列中有效部分长度（结束后追加的非法叫品不计） */
  activeLength: number;
}

export function auctionState(auction: readonly Call[], dealer: Seat): AuctionState {
  let lastBid: Call | null = null;
  let lastBidBy: Seat | null = null;
  let doubled: 0 | 1 | 2 = 0;
  let lastAction: { call: Call; seat: Seat } | null = null;
  let consecutivePasses = 0;
  let ended = false;
  let activeLength = auction.length;
  for (let i = 0; i < auction.length; i += 1) {
    const call = auction[i]!;
    const seat = nextSeat(dealer, i);
    if (call === 'P') {
      consecutivePasses += 1;
      if ((lastBid === null && consecutivePasses >= 4) || (lastBid !== null && consecutivePasses >= 3)) {
        ended = true;
        activeLength = i + 1;
        break;
      }
      continue;
    }
    consecutivePasses = 0;
    lastAction = { call, seat };
    if (call === 'X') doubled = 1;
    else if (call === 'XX') doubled = 2;
    else {
      lastBid = call;
      lastBidBy = seat;
      doubled = 0;
    }
  }
  return {
    turn: nextSeat(dealer, activeLength),
    lastBid,
    lastBidBy,
    doubled,
    lastAction,
    consecutivePasses,
    hasBid: lastBid !== null,
    ended,
    activeLength,
  };
}

export function nextCaller(auction: readonly Call[], dealer: Seat): Seat {
  return nextSeat(dealer, auction.length);
}

/**
 * 合法叫牌（按当前叫牌序列推导；`seat` 为当前应叫者，本函数不校验轮次）。
 * 已结束返回 []。
 */
export function legalCalls(auction: readonly Call[], seat: Seat): Call[] {
  if (isAuctionEnded(auction)) return [];
  const len = auction.length;
  let lastBidRank = 0;
  let lastActionIdx = -1;
  let lastActionCall: Call | null = null;
  let doubled: 0 | 1 | 2 = 0;
  for (let i = 0; i < len; i += 1) {
    const c = auction[i]!;
    if (c === 'P') continue;
    lastActionIdx = i;
    lastActionCall = c;
    if (c === 'X') doubled = 1;
    else if (c === 'XX') doubled = 2;
    else {
      lastBidRank = bidRank(c)!;
      doubled = 0;
    }
  }
  const out: Call[] = ['P'];
  for (const bid of ALL_BIDS) if (bidRank(bid)! > lastBidRank) out.push(bid);
  if (lastActionIdx >= 0) {
    // 与当前应叫者相对座位：偏移奇数 = 对方
    const actorIsOpponent = (len - lastActionIdx) % 2 === 1;
    void seat;
    if (actorIsOpponent && doubled === 0 && lastActionCall !== 'X' && lastActionCall !== 'XX') out.push('X');
    if (actorIsOpponent && doubled === 1 && lastActionCall === 'X') out.push('XX');
  }
  return out;
}

/** 带轮次校验的合法叫牌：seat 必须等于当前应叫者，否则抛 ILLEGAL_TURN；已结束返回 [] */
export function legalCallsFor(auction: readonly Call[], dealer: Seat, seat: Seat): Call[] {
  const state = auctionState(auction, dealer);
  if (state.ended) return [];
  if (state.turn !== seat) throw new IllegalCallError('ILLEGAL_TURN', `当前轮到 ${state.turn}，不是 ${seat}`, { seat });
  return legalCalls(auction, seat);
}

export function isLegalAuction(auction: readonly Call[], dealer: Seat): boolean {
  const prefix: Call[] = [];
  for (let i = 0; i < auction.length; i += 1) {
    const call = auction[i]!;
    const seat = nextSeat(dealer, i);
    const legal = legalCalls(prefix, seat);
    if (!legal.includes(call)) return false;
    prefix.push(call);
  }
  return true;
}

export function isAuctionEnded(auction: readonly Call[]): boolean {
  let hasBid = false;
  let passes = 0;
  for (const c of auction) {
    if (c === 'P') {
      passes += 1;
      if ((!hasBid && passes >= 4) || (hasBid && passes >= 3)) return true;
    } else {
      hasBid = true;
      passes = 0;
    }
  }
  return false;
}

/** 推导当前/最终定约；全 Pass 或无叫品返回 null */
export function deriveContract(auction: readonly Call[], dealer: Seat): Contract | null {
  const state = auctionState(auction, dealer);
  const end = state.activeLength;
  let lastBidIdx = -1;
  for (let i = 0; i < end; i += 1) {
    const c = auction[i]!;
    if (c !== 'P' && c !== 'X' && c !== 'XX') lastBidIdx = i;
  }
  if (lastBidIdx < 0) return null;
  const bid = parseBid(auction[lastBidIdx]!);
  if (!bid) return null;
  const declarerSide = sideOf(nextSeat(dealer, lastBidIdx));
  let doubled: 0 | 1 | 2 = 0;
  for (let i = lastBidIdx + 1; i < end; i += 1) {
    const c = auction[i]!;
    if (c === 'X') doubled = 1;
    else if (c === 'XX') doubled = 2;
  }
  let declarer: Seat | null = null;
  for (let i = 0; i < end; i += 1) {
    const b = parseBid(auction[i]!);
    if (b && b.denom === bid.denom && sideOf(nextSeat(dealer, i)) === declarerSide) {
      declarer = nextSeat(dealer, i);
      break;
    }
  }
  return { level: bid.level, denom: bid.denom, doubled, declarer: declarer ?? nextSeat(dealer, lastBidIdx) };
}

export function contractSide(contract: Contract): 'NS' | 'EW' {
  return sideOf(contract.declarer);
}

export function contractLabel(contract: Contract): string {
  return `${contract.level}${DENOM_LABEL[contract.denom]}${contract.doubled === 1 ? 'X' : contract.doubled === 2 ? 'XX' : ''}`;
}

export function parseContract(label: string, declarer: Seat): Contract | null {
  const m = /^([1-7])\s*(NT|N|S|H|D|C|[♠♥♦♣])\s*(XX|X|RDBL|DBL|REDBL)?$/i.exec(label.trim());
  if (!m) return null;
  const raw = m[2]!.toUpperCase();
  const denomMap: Record<string, Denom> = { S: 'S', H: 'H', D: 'D', C: 'C', NT: 'NT', N: 'NT', '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
  const denom = denomMap[raw];
  if (!denom) return null;
  const dblRaw = (m[3] ?? '').toUpperCase();
  const doubled: 0 | 1 | 2 = dblRaw === '' ? 0 : dblRaw === 'X' || dblRaw === 'DBL' ? 1 : 2;
  return { level: Number(m[1]) as Contract['level'], denom, doubled, declarer };
}
