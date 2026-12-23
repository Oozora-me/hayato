import { formatContractTag } from './auction';
import {
  boardNumberOf,
  dealerOf,
  getTag,
  playersOf,
  resolveContract,
  resolveResult,
  resolveScore,
  roomOf,
  scoringOf,
  vulnerabilityOf,
} from './board';
import { parsePbn } from './pbn';
import type { Board, Seat, Vulnerability } from './types';

/** 从已解析的 Board 中提取用于检索 / 展示的摘要字段（前后端共用） */
export interface BoardSummaryFields {
  boardNo: number;
  room: string;
  tableNo: string;
  contract: string;
  declarer: string;
  result: number | null;
  nsScore: number | null;
  scoring: string;
  dealer: Seat;
  vulnerable: Vulnerability;
  nsNames: string;
  ewNames: string;
  hasPlay: boolean;
}

export function summarizeBoard(board: Board): BoardSummaryFields {
  const resolved = resolveContract(board);
  const result = resolveResult(board);
  const score = resolveScore(board);
  const players = playersOf(board);
  return {
    boardNo: boardNumberOf(board),
    room: roomOf(board),
    tableNo: getTag(board, 'table') ?? '',
    contract: resolved.contract ? formatContractTag(resolved.contract) : resolved.passedOut ? 'Pass' : '',
    declarer: resolved.declarer ?? '',
    result: result.tricks,
    nsScore: score ? score.nsScore : null,
    scoring: scoringOf(board),
    dealer: dealerOf(board),
    vulnerable: vulnerabilityOf(board),
    nsNames: [players.N, players.S].filter(Boolean).join(' / '),
    ewNames: [players.E, players.W].filter(Boolean).join(' / '),
    hasPlay: board.play.some((p) => p.card !== null),
  };
}

/** 从单副牌 PBN 文本提取摘要（解析失败返回 null） */
export function summarizePbn(pbn: string): BoardSummaryFields | null {
  const { boards } = parsePbn(pbn);
  const board = boards[0];
  return board ? summarizeBoard(board) : null;
}
