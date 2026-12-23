import {
  deriveContract,
  formatContract,
  formatContractTag,
  isAuctionComplete,
  normalizeVulnerability,
  parseContractTag,
  parseSeatToken,
  type ParsedContractTag,
} from './auction';
import {
  SEATS,
  SUITS,
  nextSeat,
  seatAtTurn,
  sortSuitRanks,
  emptyHands,
  dealCards,
} from './cards';
import { scoreContract, type ScoreBreakdown } from './scoring';
import { resolvePlayRecord, trickWinnerIndex } from './play-record';
import type { Board, Denom, Hands, PlayCard, Seat, Suit, Vulnerability } from './types';

/** 不区分大小写读取标签 */
export function getTag(board: Board, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const key of Object.keys(board.tags)) {
    if (key.toLowerCase() === lower) return board.tags[key];
  }
  return undefined;
}

/** 返回写入/删除标签后的新 Board（不修改原对象） */
export function withTag(board: Board, name: string, value: string | undefined | null): Board {
  const lower = name.toLowerCase();
  const tags: Record<string, string> = {};
  let existingKey: string | undefined;
  for (const key of Object.keys(board.tags)) {
    if (key.toLowerCase() === lower) existingKey = key;
    else tags[key] = board.tags[key]!;
  }
  if (value !== undefined && value !== null && value !== '') {
    const canonical = existingKey ?? canonicalName(name);
    tags[canonical] = value;
  }
  return { ...board, tags };
}

function canonicalName(name: string): string {
  const known: Record<string, string> = {
    event: 'Event', site: 'Site', date: 'Date', round: 'Round', table: 'Table', room: 'Room',
    board: 'Board', west: 'West', north: 'North', east: 'East', south: 'South',
    dealer: 'Dealer', vulnerable: 'Vulnerable', deal: 'Deal', scoring: 'Scoring',
    declarer: 'Declarer', contract: 'Contract', result: 'Result', score: 'Score',
  };
  return known[name.toLowerCase()] ?? name;
}

export function cloneBoard(board: Board): Board {
  return {
    tags: { ...board.tags },
    deal: {
      N: { S: [...board.deal.N.S], H: [...board.deal.N.H], D: [...board.deal.N.D], C: [...board.deal.N.C] },
      E: { S: [...board.deal.E.S], H: [...board.deal.E.H], D: [...board.deal.E.D], C: [...board.deal.E.C] },
      S: { S: [...board.deal.S.S], H: [...board.deal.S.H], D: [...board.deal.S.D], C: [...board.deal.S.C] },
      W: { S: [...board.deal.W.S], H: [...board.deal.W.H], D: [...board.deal.W.D], C: [...board.deal.W.C] },
    },
    hasDeal: board.hasDeal,
    auction: board.auction.map((c) => ({ ...c })),
    auctionStart: board.auctionStart,
    play: board.play.map((p) => ({ ...p })),
    playStart: board.playStart,
    notes: { ...board.notes },
    comments: [...board.comments],
  };
}

export function boardNumberOf(board: Board): number {
  const raw = getTag(board, 'board') ?? '';
  const n = Number.parseInt(raw.replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function dealerOf(board: Board): Seat {
  return parseSeatToken(getTag(board, 'dealer')) ?? 'N';
}

export function vulnerabilityOf(board: Board): Vulnerability {
  return normalizeVulnerability(getTag(board, 'vulnerable')) ?? 'None';
}

export function scoringOf(board: Board): string {
  return getTag(board, 'scoring') ?? '';
}

export function roomOf(board: Board): string {
  return getTag(board, 'room') ?? '';
}

export interface BoardPlayers {
  N: string;
  E: string;
  S: string;
  W: string;
}

export function playersOf(board: Board): BoardPlayers {
  return {
    N: getTag(board, 'north') ?? '',
    E: getTag(board, 'east') ?? '',
    S: getTag(board, 'south') ?? '',
    W: getTag(board, 'west') ?? '',
  };
}

/** 一行展示的对阵描述：NS 组合 vs EW 组合 */
export function matchupLabel(board: Board): string {
  const p = playersOf(board);
  const ns = [p.N, p.S].filter(Boolean).join(' / ');
  const ew = [p.E, p.W].filter(Boolean).join(' / ');
  if (ns && ew) return `NS ${ns} · EW ${ew}`;
  return ns || ew || '';
}

export interface ResolvedContract {
  contract: ParsedContractTag | null;
  declarer: Seat | null;
  /** 最终为 Passed Out（四家 Pass） */
  passedOut: boolean;
  /** 合约来自标签还是从叫牌推导 */
  source: 'tag' | 'auction' | 'none';
}

/**
 * 解析一副牌的实际定约：
 * 优先使用 Contract / Declarer 标签；缺少时由叫牌序列推导。
 */
export function resolveContract(board: Board): ResolvedContract {
  const rawContract = (getTag(board, 'contract') ?? '').trim();
  const tagContract = parseContractTag(rawContract);
  const tagDeclarer = parseSeatToken(getTag(board, 'declarer'));
  const derived = deriveContract(board.auction, board.auctionStart);

  if (tagContract) {
    let declarer = tagDeclarer;
    if (!declarer && derived && derived.denom === tagContract.denom) declarer = derived.declarer;
    return { contract: tagContract, declarer, passedOut: false, source: 'tag' };
  }

  if (rawContract && /^(pass|ap|p)$/i.test(rawContract)) {
    return { contract: null, declarer: null, passedOut: true, source: 'tag' };
  }

  if (derived) {
    return {
      contract: { level: derived.level, denom: derived.denom, doubled: derived.doubled },
      declarer: tagDeclarer ?? derived.declarer,
      passedOut: false,
      source: 'auction',
    };
  }

  if (board.auction.length > 0 && isAuctionComplete(board.auction)) {
    return { contract: null, declarer: null, passedOut: true, source: 'auction' };
  }

  return { contract: null, declarer: null, passedOut: false, source: 'none' };
}

/** 可读定约文本：如 "4♠X"、"3NT"、"Pass"、"—" */
export function contractLabelOf(board: Board): string {
  const resolved = resolveContract(board);
  if (resolved.contract) return formatContract(resolved.contract);
  if (resolved.passedOut) return 'Pass';
  return '—';
}

/** 默认出牌起始方位：无 Play 标签时按庄家左手 */
export function defaultPlayStart(board: Board): Seat {
  const resolved = resolveContract(board);
  const declarer = resolved.declarer ?? resolveContract(board).declarer;
  if (declarer) return nextSeat(declarer);
  return nextSeat(dealerOf(board));
}

export interface PlayTrick {
  /** 该墩首攻方位 */
  leader: Seat;
  cards: { seat: Seat; card: string | null; index: number }[];
  /** 出完 4 张后的赢家 */
  winner: Seat | null;
}

/** 按出牌顺序把 Play 列表分成一墩一墩 */
export function groupPlayIntoTricks(play: PlayCard[], playStart: Seat): PlayTrick[] {
  const tricks: PlayTrick[] = [];
  for (let i = 0; i < play.length; i += 4) {
    const leader = seatAtTurn(playStart, i);
    const slice = play.slice(i, i + 4).map((p, j) => ({
      seat: seatAtTurn(playStart, i + j),
      card: p.card,
      index: i + j,
    }));
    tricks.push({ leader, cards: slice, winner: null });
  }
  return tricks;
}

export { trickWinnerIndex };

/**
 * 根据出牌记录推算庄家方已赢得的墩数。
 * 出牌记录可能按固定方位列（带 `-` 占位）或按出牌顺序书写，由 resolvePlayRecord 自动识别。
 */
export function tricksFromPlay(board: Board, play: PlayCard[] = board.play): { declarerSideTricks: number; completedTricks: number } {
  const resolved = resolveContract(board);
  const trump: Denom | null = resolved.contract?.denom ?? null;
  const declarer = resolved.declarer;
  if (!declarer) return { declarerSideTricks: 0, completedTricks: 0 };
  const declarerSideIsNS = declarer === 'N' || declarer === 'S';
  const parsed = resolvePlayRecord(play === board.play ? board : { ...board, play }, trump);

  let completed = 0;
  let declarerTricks = 0;
  for (const trick of parsed.tricks) {
    if (!trick.complete || !trick.winner) break;
    completed += 1;
    const winnerIsNS = trick.winner === 'N' || trick.winner === 'S';
    if (winnerIsNS === declarerSideIsNS) declarerTricks += 1;
  }
  return { declarerSideTricks: declarerTricks, completedTricks: completed };
}

/** 实际结果（庄家赢墩数）：优先 Result 标签，否则由完整出牌推算，否则 null */
export function resolveResult(board: Board): { tricks: number | null; source: 'tag' | 'play' | 'none' } {
  const raw = getTag(board, 'result');
  if (raw !== undefined && raw.trim() !== '') {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n)) return { tricks: n, source: 'tag' };
  }
  const fromPlay = tricksFromPlay(board);
  if (fromPlay.completedTricks === 13) return { tricks: fromPlay.declarerSideTricks, source: 'play' };
  return { tricks: null, source: 'none' };
}

export interface ResolvedScore extends ScoreBreakdown {
  tricks: number;
  declarer: Seat;
}

/** 计算 NS 视角分数；无法确定定约或结果时返回 null */
export function resolveScore(board: Board): ResolvedScore | null {
  const resolved = resolveContract(board);
  if (!resolved.contract || !resolved.declarer) return null;
  const result = resolveResult(board);
  if (result.tricks === null) return null;
  const breakdown = scoreContract({
    level: resolved.contract.level,
    denom: resolved.contract.denom,
    doubled: resolved.contract.doubled,
    declarerSide: resolved.declarer === 'N' || resolved.declarer === 'S' ? 'NS' : 'EW',
    vulnerable: vulnerabilityOf(board),
    tricks: result.tricks,
  });
  return { ...breakdown, tricks: result.tricks, declarer: resolved.declarer };
}

/** 结果文本：如 "10"（赢 10 墩）、"="、"10 / +1" */
export function resultLabelOf(board: Board): string {
  const resolved = resolveContract(board);
  const result = resolveResult(board);
  if (!resolved.contract) return resolved.passedOut ? 'Pass' : '—';
  if (result.tricks === null) return '—';
  return String(result.tricks);
}

/** 归一化牌型：保证每家每花色按降序且无重复 */
export function normalizeHands(hands: Hands): Hands {
  const out = emptyHands();
  for (const seat of SEATS) {
    for (const suit of SUITS) {
      out[seat][suit] = sortSuitRanks([...new Set(hands[seat][suit])]);
    }
  }
  return out;
}

/** 判断牌型是否发生变化（用于 DD 缓存失效） */
export function dealSignature(board: Pick<Board, 'deal' | 'hasDeal' | 'tags'>): string {
  if (!board.hasDeal) return 'nodeal';
  const cards = dealCards(board.deal);
  return cards.length === 52 ? cards.join('') : `partial:${cards.join('')}`;
}

/** 合约标签文本（写入 PBN 用）：如 4SX、3NT、Pass */
export function contractTagOf(board: Board): string {
  const resolved = resolveContract(board);
  if (resolved.contract) return formatContractTag(resolved.contract);
  if (resolved.passedOut) return 'Pass';
  return '';
}

export type { Board };
