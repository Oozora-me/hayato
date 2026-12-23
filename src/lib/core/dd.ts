import { SEATS, SUITS, dealToPbn, seatAtTurn, sortSuitRanks } from './cards';
import type { Board, DdResult, Denom, Hands, Seat, Vulnerability } from './types';

/** DDS 计分表索引：strain 0=S 1=H 2=D 3=C 4=NT；declarer 0=N 1=E 2=S 3=W */
export const DD_STRAIN_INDEX: Record<Denom, number> = { S: 0, H: 1, D: 2, C: 3, NT: 4 };

/** 展示顺序：无将在前，其后 ♠ ♥ ♦ ♣ */
export const DD_ROWS: Denom[] = ['NT', 'S', 'H', 'D', 'C'];
export const DD_SEATS: Seat[] = ['N', 'E', 'S', 'W'];

export function seatIndex(seat: Seat): number {
  return SEATS.indexOf(seat);
}

export function ddsVulnerability(vul: Vulnerability): number {
  // DDS 枚举：0=None 1=Both 2=NS 3=EW
  switch (vul) {
    case 'None': return 0;
    case 'All': return 1;
    case 'NS': return 2;
    case 'EW': return 3;
  }
}

/** 生成 DDS 需要的 Deal 字符串（N 起手、每家 13 张、T 表示 10） */
export function dealForDds(hands: Hands): string {
  const sorted: Hands = {
    N: { S: [], H: [], D: [], C: [] },
    E: { S: [], H: [], D: [], C: [] },
    S: { S: [], H: [], D: [], C: [] },
    W: { S: [], H: [], D: [], C: [] },
  };
  for (const seat of SEATS) {
    for (const suit of SUITS) sorted[seat][suit] = sortSuitRanks(hands[seat][suit]);
  }
  return dealToPbn(sorted, 'N');
}

/** 双明手缓存键：牌型 + 发牌人 + 局况 唯一决定结果 */
export function ddCacheKey(dealPbn: string, dealer: Seat, vul: Vulnerability): string {
  return `${dealPbn}|${dealer}|${vul}`;
}

export function ddKeyForBoard(board: Board): string | null {
  if (!board.hasDeal) return null;
  const dealPbn = dealForDds(board.deal);
  const dealer = (board.tags.Dealer as Seat) ?? 'N';
  const vul = (board.tags.Vulnerable as Vulnerability) ?? 'None';
  return ddCacheKey(dealPbn, dealer, vul);
}

/** 查询某定约、某庄家的双明手墩数 */
export function ddTricks(table: number[][], denom: Denom, seat: Seat): number {
  return table[DD_STRAIN_INDEX[denom]]?.[seatIndex(seat)] ?? 0;
}

/** 某行（定约）的最大墩数及取得该墩数的庄家 */
export function ddRowBest(table: number[][], denom: Denom): { max: number; seats: Seat[] } {
  const row = table[DD_STRAIN_INDEX[denom]] ?? [0, 0, 0, 0];
  const max = Math.max(...row);
  return { max, seats: DD_SEATS.filter((_, i) => row[i] === max) };
}

/** 解析 DealerPar 合约串，如 "3S-EW"、"2S-EW+1"、"6NT-NS"、"Pass" */
export function formatParContract(raw: string): string {
  const text = raw.trim();
  if (/^pass/i.test(text)) return 'Pass';
  const m = /^([1-7])(NT|N|S|H|D|C)(X{0,2})-(NS|EW)([+-]\d+)?$/i.exec(text);
  if (!m) return text;
  const level = m[1]!;
  const denomRaw = m[2]!.toUpperCase();
  const denom = denomRaw === 'N' ? 'NT' : denomRaw;
  const label: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣', NT: 'NT' };
  const dbl = m[3] ? m[3].toUpperCase() : '';
  const side = m[4]!.toUpperCase();
  const mod = m[5] ?? '';
  return `${level}${label[denom] ?? denom}${dbl} ${side}${mod}`;
}

/** 把 NS 视角的 Par 分数格式化为 "NS +420" 或 "EW +100" */
export function formatParScore(scoreNS: number): string {
  if (scoreNS === 0) return '0';
  return scoreNS > 0 ? `NS +${scoreNS}` : `EW +${-scoreNS}`;
}

/** 根据定约所需墩数与双明手墩数，给出可成约描述 */
export function contractOutcome(level: number, denom: Denom, declarer: Seat, table: number[][]): { tricks: number; target: number; delta: number; made: boolean } {
  const tricks = ddTricks(table, denom, declarer);
  const target = level + 6;
  return { tricks, target, delta: tricks - target, made: tricks >= target };
}

/** 按顺时针顺序列出从某家开始的四家（用于"谁在哪个方位"的提示） */
export function seatClockwise(start: Seat): Seat[] {
  return [0, 1, 2, 3].map((i) => seatAtTurn(start, i));
}

export type { DdResult };
