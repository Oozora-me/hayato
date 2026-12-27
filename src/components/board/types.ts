import type { BoardSummaryFields } from '@/lib/core/meta';
import type { BoardTagOption } from '@/lib/core/tags';

export type { BoardTagOption };

export interface WorkbenchVariant extends BoardSummaryFields {
  id: string;
  pbn: string;
}

export interface WorkbenchGroup {
  boardNo: number;
  variants: WorkbenchVariant[];
}

export interface WorkbenchContext {
  mode: 'server' | 'local';
  collectionTitle: string;
  collectionSubtitle?: string;
  collectionSlug?: string;
  roundTitle?: string;
  roundSubtitle?: string;
  stageTitle?: string;
  tableNo?: string;
  roundId?: number | null;
  collectionId?: number;
  backHref: string;
  backLabel: string;
  /** 同一轮次内可切换的牌桌号（服务端模式） */
  tableOptions?: string[];
  /** 牌桌号 -> 当前牌号在该桌的牌局 id（服务端预取，供切桌不经过服务端重定向、直接客户端跳转） */
  tableTargets?: Record<string, string>;
}

/** 把同一桌的记录按牌号分组（开室/闭室归为同一副牌的不同版本） */
export function variantsToGroups(variants: WorkbenchVariant[]): WorkbenchGroup[] {
  const map = new Map<string, WorkbenchVariant[]>();
  for (const v of variants) {
    const key = v.boardNo > 0 ? `n:${v.boardNo}` : `id:${v.id}`;
    const list = map.get(key) ?? [];
    list.push(v);
    map.set(key, list);
  }
  const roomOrder = (room: string) => {
    const r = room.trim().toLowerCase();
    if (r === 'open') return 0;
    if (r === 'closed') return 1;
    return 2;
  };
  const groups: WorkbenchGroup[] = [...map.values()].map((list) => {
    list.sort((a, b) => roomOrder(a.room) - roomOrder(b.room) || a.id.localeCompare(b.id, 'en', { numeric: true }));
    return { boardNo: list[0]!.boardNo, variants: list };
  });
  groups.sort((a, b) => {
    if (a.boardNo === 0 && b.boardNo !== 0) return 1;
    if (b.boardNo === 0 && a.boardNo !== 0) return -1;
    return a.boardNo - b.boardNo;
  });
  return groups;
}

export function roomLabel(room: string): string {
  const r = room.trim().toLowerCase();
  if (r === 'open') return '开室';
  if (r === 'closed') return '闭室';
  return room.trim();
}

/**
 * 版本标签：所在牌桌已由页面的「第 N 桌」下拉框表达，这里只显示 "开室" / "闭室"，
 * 避免胶囊里重复出现 "1 桌 · 开室"；没有房间信息时才退回显示桌号。
 */
export function variantLabel(v: Pick<BoardSummaryFields, 'tableNo' | 'room'>): string {
  const room = roomLabel(v.room);
  if (room) return room;
  if (v.tableNo) {
    const n = Number(v.tableNo);
    return Number.isFinite(n) ? `${n} 桌` : `${v.tableNo} 桌`;
  }
  return '';
}

export function groupTitle(boardNo: number): string {
  return boardNo > 0 ? `第 ${boardNo} 副` : '未编号牌局';
}

/** 轮次标题已包含阶段名时（如「循环赛 · 第 1 轮」），不再重复展示阶段名 */
export function displayStageTitle(stageTitle: string | undefined | null, roundTitle?: string | null): string {
  const s = (stageTitle ?? '').trim();
  if (!s) return '';
  const r = (roundTitle ?? '').trim();
  if (r && (r === s || r.startsWith(`${s} `) || r.startsWith(`${s}·`) || r.startsWith(`${s}/`))) return '';
  return s;
}
