import { summarizeBoard } from '@/lib/core/meta';
import type { Board, Seat, Vulnerability } from '@/lib/core/types';
import type { TagRow } from './tags';

/** boards 表的一行（精简字段，不含 pbn 大文本） */
export interface BoardSummary {
  id: number;
  collectionId: number;
  roundId: number | null;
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
  /** 手动/AI 牌例标签（仅列表查询按需附加，不是 PBN 原始标签） */
  boardTags?: TagRow[];
}

export interface BoardRecord extends BoardSummary {
  pbn: string;
  tags: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface BoardGroup {
  boardNo: number;
  variants: BoardSummary[];
}

export interface BoardMetaColumns {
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
  hasPlay: number;
  tagsJson: string;
}

/** 从已解析的 Board 中提取用于检索/展示的冗余列 */
export function extractBoardMeta(board: Board): BoardMetaColumns {
  const s = summarizeBoard(board);
  return {
    boardNo: s.boardNo,
    room: s.room,
    tableNo: s.tableNo,
    contract: s.contract,
    declarer: s.declarer,
    result: s.result,
    nsScore: s.nsScore,
    scoring: s.scoring,
    dealer: s.dealer,
    vulnerable: s.vulnerable,
    nsNames: s.nsNames,
    ewNames: s.ewNames,
    hasPlay: s.hasPlay ? 1 : 0,
    tagsJson: JSON.stringify(board.tags),
  };
}

export interface RawBoardRow {
  id: number;
  collection_id: number;
  round_id: number | null;
  board_no: number;
  room: string;
  table_no: string;
  contract: string;
  declarer: string;
  result: number | null;
  ns_score: number | null;
  scoring: string;
  dealer: string;
  vulnerable: string;
  ns_names: string;
  ew_names: string;
  has_play: number;
  pbn: string;
  tags_json: string;
  created_at: string;
  updated_at: string;
}

export function mapBoardSummary(row: Omit<RawBoardRow, 'pbn' | 'tags_json' | 'created_at' | 'updated_at'> | RawBoardRow): BoardSummary {
  return {
    id: row.id,
    collectionId: row.collection_id,
    roundId: row.round_id,
    boardNo: row.board_no,
    room: row.room ?? '',
    tableNo: row.table_no ?? '',
    contract: row.contract ?? '',
    declarer: row.declarer ?? '',
    result: row.result,
    nsScore: row.ns_score,
    scoring: row.scoring ?? '',
    dealer: (row.dealer as Seat) ?? 'N',
    vulnerable: (row.vulnerable as Vulnerability) ?? 'None',
    nsNames: row.ns_names ?? '',
    ewNames: row.ew_names ?? '',
    hasPlay: Boolean(row.has_play),
  };
}

export function mapBoardRecord(row: RawBoardRow): BoardRecord {
  let tags: Record<string, string> = {};
  try {
    tags = JSON.parse(row.tags_json || '{}') as Record<string, string>;
  } catch {
    tags = {};
  }
  return {
    ...mapBoardSummary(row),
    pbn: row.pbn,
    tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

