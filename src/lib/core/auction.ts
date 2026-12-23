import { SEATS, nextSeat, sideOf } from './cards';
import type { AuctionCall, Denom, Seat, Side, Vulnerability } from './types';

export interface ParsedCallToken {
  call: string;
  suffix?: string;
  noteRef?: number;
  nags?: number[];
  irregular?: string;
}

const SEAT_FROM_TOKEN: Record<string, Seat> = {
  N: 'N', E: 'E', S: 'S', W: 'W', '1': 'N', '2': 'E', '3': 'S', '4': 'W',
};

/** 把方位 token 解析为 Seat（支持 N/E/S/W 与 1/2/3/4） */
export function parseSeatToken(raw: string | undefined): Seat | null {
  if (!raw) return null;
  return SEAT_FROM_TOKEN[raw.trim().toUpperCase()] ?? null;
}

/** 规范叫品顺序（叫牌卡上的顺序：♣ ♦ ♥ ♠ NT） */
export const DENOM_ORDER: Denom[] = ['C', 'D', 'H', 'S', 'NT'];
export const DENOM_LABEL: Record<Denom, string> = { S: '♠', H: '♥', D: '♦', C: '♣', NT: 'NT' };
export const DENOM_TEXT: Record<Denom, string> = { S: '黑桃', H: '红心', D: '方块', C: '梅花', NT: '无将' };

/** 全部 35 个叫品，按叫牌卡网格顺序（行：1..7，列：♣ ♦ ♥ ♠ NT） */
export const ALL_BIDS: string[] = (() => {
  const list: string[] = [];
  for (let level = 1; level <= 7; level += 1) {
    for (const denom of DENOM_ORDER) list.push(`${level}${denom}`);
  }
  return list;
})();

export interface ContractBid {
  level: number;
  denom: Denom;
  doubled: 0 | 1 | 2;
}

export function isBidCall(call: string): boolean {
  return /^[1-7](NT|C|D|H|S)$/.test(call);
}

export function parseBidCall(call: string): ContractBid | null {
  const m = /^([1-7])(NT|C|D|H|S)$/.exec(call);
  if (!m) return null;
  return { level: Number(m[1]), denom: m[2] as Denom, doubled: 0 };
}

/** 叫品在叫牌阶梯中的序值（越大越靠后） */
export function bidRank(call: string): number | null {
  const bid = parseBidCall(call);
  if (!bid) return null;
  return (bid.level - 1) * 5 + DENOM_ORDER.indexOf(bid.denom);
}

function normalizeSuitChar(ch: string): Denom | null {
  const key = ch.toUpperCase();
  if (key === 'NT' || key === 'N') return 'NT';
  switch (key) {
    case 'S': case '♠': return 'S';
    case 'H': case '♥': return 'H';
    case 'D': case '♦': return 'D';
    case 'C': case '♣': return 'C';
    default: return null;
  }
}

/**
 * 解析单个叫牌 token（不含单独的 =n= / $n 注释 token）。
 * 支持 Pass/P、X/Dbl、XX/Rdbl、AP、1C..7NT（含花色符号）、后缀 ! ? !! ?? !? ?!、$n、=n=、^I/^S。
 */
export function parseCallToken(raw: string): ParsedCallToken | null {
  let token = raw.trim();
  if (!token) return null;

  let irregular: string | undefined;
  const irr = /^\^([A-Za-z]+)/.exec(token);
  if (irr) {
    irregular = `^${irr[1]!.toUpperCase()}`;
    token = token.slice(irr[0].length);
  }

  let suffix: string | undefined;
  let noteRef: number | undefined;
  const nags: number[] = [];

  // 循环剥离尾部注释：^X、$n、=n=、!?
  let changed = true;
  while (changed) {
    changed = false;
    const suffixIrr = /\^([A-Za-z]+)\s*$/.exec(token);
    if (suffixIrr) {
      irregular = irregular ?? `^${suffixIrr[1]!.toUpperCase()}`;
      token = token.slice(0, suffixIrr.index);
      changed = true;
      continue;
    }
    const nag = /\s*\$(\d+)\s*$/.exec(token);
    if (nag) {
      nags.unshift(Number(nag[1]));
      token = token.slice(0, nag.index);
      changed = true;
      continue;
    }
    const note = /\s*=(\d+)=\s*$/.exec(token);
    if (note) {
      noteRef = Number(note[1]);
      token = token.slice(0, note.index);
      changed = true;
      continue;
    }
    const suf = /\s*(!!|\?\?|!\?|\?!|!|\?)\s*$/.exec(token);
    if (suf) {
      suffix = suf[1];
      token = token.slice(0, suf.index);
      changed = true;
    }
  }
  token = token.trim();
  if (!token) return null;

  const upper = token.toUpperCase();
  let call: string | null = null;
  if (upper === 'P' || upper === 'PASS' || token === '—' || token === '-') call = 'Pass';
  else if (upper === 'X' || upper === 'DBL' || upper === 'DOUBLE' || token === '×') call = 'X';
  else if (upper === 'XX' || upper === 'RDBL' || upper === 'REDOUBLE') call = 'XX';
  else if (upper === 'AP') call = 'AP';
  else {
    const m = /^([1-7])\s*(NT|N|S|H|D|C|[♠♥♦♣])$/i.exec(token);
    if (m) {
      const denom = normalizeSuitChar(m[2]!);
      if (denom) call = `${m[1]}${denom}`;
    }
  }
  if (!call) return null;

  const result: ParsedCallToken = { call };
  if (suffix) result.suffix = suffix;
  if (noteRef !== undefined) result.noteRef = noteRef;
  if (nags.length) result.nags = nags;
  if (irregular) result.irregular = irregular;
  return result;
}

/** 把规范叫品转成可读文本（Pass / 加倍 / 再加倍 / 1♠ / 3NT） */
export function callLabel(call: string): string {
  if (call === 'Pass') return 'Pass';
  if (call === 'X') return 'X';
  if (call === 'XX') return 'XX';
  if (call === 'AP') return 'AP';
  const bid = parseBidCall(call);
  if (!bid) return call;
  return `${bid.level}${DENOM_LABEL[bid.denom]}`;
}

/** 带后缀/注释标记的 token 文本（用于导出 PBN） */
export function callToToken(call: AuctionCall, noteNo?: number): string {
  let token = call.call;
  if (call.suffix) token += call.suffix;
  if (noteNo !== undefined) token += ` =${noteNo}=`;
  for (const nag of call.nags ?? []) token += ` $${nag}`;
  return token;
}

export function suffixToNag(suffix: string | undefined, table: Record<string, number>): number[] {
  if (!suffix) return [];
  const n = table[suffix];
  return n === undefined ? [] : [n];
}

export const CALL_NAG_BY_SUFFIX: Record<string, number> = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
export const PLAY_NAG_BY_SUFFIX: Record<string, number> = { '!': 7, '?': 8, '!!': 9, '??': 10, '!?': 11, '?!': 12 };

/**
 * 根据叫牌序列推导最终合约、庄家与加倍状态。
 * 庄家规则：最终定约方中，最先叫出该定约花色（将牌/无将）的牌手。
 * 返回 null 表示全部 Pass（Passed Out）。
 */
export function deriveContract(
  calls: AuctionCall[],
  startSeat: Seat,
): (ContractBid & { declarer: Seat; declarerSide: Side }) | null {
  let lastBid: { bid: ContractBid; seat: Seat; index: number } | null = null;
  let doubled: 0 | 1 | 2 = 0;

  for (let i = 0; i < calls.length; i += 1) {
    const call = calls[i]!.call;
    if (call === 'AP') break;
    const bid = parseBidCall(call);
    if (bid) {
      lastBid = { bid, seat: nextSeat(startSeat, i), index: i };
      doubled = 0;
    } else if (call === 'X') {
      if (lastBid && doubled === 0) doubled = 1;
    } else if (call === 'XX') {
      if (lastBid && doubled === 1) doubled = 2;
    }
  }

  if (!lastBid) return null;

  const finalDenom = lastBid.bid.denom;
  const declarerSide = sideOf(lastBid.seat);
  let declarer: Seat | null = null;
  for (let i = 0; i < calls.length; i += 1) {
    const call = calls[i]!.call;
    const seat = nextSeat(startSeat, i);
    if (sideOf(seat) !== declarerSide) continue;
    const bid = parseBidCall(call);
    if (bid && bid.denom === finalDenom) {
      declarer = seat;
      break;
    }
  }

  return {
    level: lastBid.bid.level,
    denom: finalDenom,
    doubled,
    declarer: declarer ?? lastBid.seat,
    declarerSide,
  };
}

export interface ParsedContractTag {
  level: number;
  denom: Denom;
  doubled: 0 | 1 | 2;
}

/** 解析合约标签，如 "4S"、"3NTX"、"6HXX"、"Pass"（返回 null） */
export function parseContractTag(raw: string | undefined | null): ParsedContractTag | null {
  if (!raw) return null;
  const text = raw.trim().toUpperCase().replace(/♠/g, 'S').replace(/♥/g, 'H').replace(/♦/g, 'D').replace(/♣/g, 'C');
  if (!text || text === 'PASS' || text === 'AP' || text === 'P') return null;
  const m = /^([1-7])\s*(NT|N|S|H|D|C)\s*(XX|X)?$/.exec(text);
  if (!m) return null;
  const denom = (m[2] === 'N' ? 'NT' : m[2]) as Denom;
  const doubled: 0 | 1 | 2 = m[3] === 'XX' ? 2 : m[3] === 'X' ? 1 : 0;
  return { level: Number(m[1]), denom, doubled };
}

/** 合约的规范 PBN 文本（如 4SX、3NT） */
export function formatContractTag(contract: ParsedContractTag | null): string {
  if (!contract) return 'Pass';
  return `${contract.level}${contract.denom}${contract.doubled === 2 ? 'XX' : contract.doubled === 1 ? 'X' : ''}`;
}

/** 可读合约文本，如 4♠X、3NT */
export function formatContract(contract: ParsedContractTag | null): string {
  if (!contract) return 'Pass';
  return `${contract.level}${DENOM_LABEL[contract.denom]}${contract.doubled === 2 ? 'XX' : contract.doubled === 1 ? 'X' : ''}`;
}

/** 叫牌是否已结束（三家连续 Pass，或开局四家 Pass，或遇到 AP） */
export function isAuctionComplete(calls: AuctionCall[]): boolean {
  if (calls.length === 0) return false;
  if (calls[calls.length - 1]!.call === 'AP') return true;
  let passes = 0;
  let hasBid = false;
  let hasDouble = false;
  for (const c of calls) {
    if (isBidCall(c.call)) {
      hasBid = true;
      passes = 0;
      hasDouble = false;
    } else if (c.call === 'X' || c.call === 'XX') {
      passes = 0;
      hasDouble = true;
    } else if (c.call === 'Pass') {
      passes += 1;
      if (!hasBid && passes >= 4) return true;
      if (hasBid && passes >= 3) return true;
    }
  }
  void hasDouble;
  return false;
}

/** 标准 16 副牌循环：根据牌号推导发牌人 */
export function dealerForBoardNo(boardNo: number): Seat {
  const idx = (((Math.max(1, Math.floor(boardNo)) - 1) % 16) + 16) % 16;
  return SEATS[idx % 4]!;
}

/** 标准 16 副牌循环：根据牌号推导局况 */
export function vulnerabilityForBoardNo(boardNo: number): Vulnerability {
  const idx = (((Math.max(1, Math.floor(boardNo)) - 1) % 16) + 16) % 16 + 1; // 1..16
  switch (idx) {
    case 1: case 8: case 11: case 14: return 'None';
    case 2: case 5: case 12: case 15: return 'NS';
    case 3: case 6: case 9: case 16: return 'EW';
    default: return 'All';
  }
}

/** 归一化局况标签（None / NS / EW / All），无法识别时返回 null */
export function normalizeVulnerability(raw: string | undefined | null): Vulnerability | null {
  if (!raw) return null;
  const key = raw.trim().toUpperCase().replace(/[\s_-]/g, '');
  switch (key) {
    case 'NONE': case 'NIL': case 'LOVE': case 'NEITHER': case 'NV': case '0': return 'None';
    case 'NS': case 'N/S': case 'N-S': case 'NANDS': return 'NS';
    case 'EW': case 'E/W': case 'E-W': case 'EANDW': return 'EW';
    case 'ALL': case 'BOTH': case 'B': case '1': return 'All';
    default: return null;
  }
}

export const VULNERABILITY_TEXT: Record<Vulnerability, string> = {
  None: '双无',
  NS: '南北有局',
  EW: '东西有局',
  All: '双有',
};
