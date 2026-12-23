import type { BoardSummaryFields } from '@/lib/core/meta';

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

/** 版本标签：如 "1 桌 · 开室"；没有牌桌信息时只显示 "开室" */
export function variantLabel(v: Pick<BoardSummaryFields, 'tableNo' | 'room'>): string {
  const parts: string[] = [];
  if (v.tableNo) {
    const n = Number(v.tableNo);
    parts.push(Number.isFinite(n) ? `${n} 桌` : `${v.tableNo} 桌`);
  }
  const room = roomLabel(v.room);
  if (room) parts.push(room);
  return parts.join(' · ');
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
