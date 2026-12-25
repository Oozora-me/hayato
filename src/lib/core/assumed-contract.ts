import { nextSeat } from './cards';
import { withTag } from './board';
import { DENOM_LABEL } from './auction';
import type { Board, Denom, Seat } from './types';

/** 从双明手表点击格子得到的临时假设定约（仅用于本页出牌分析，不修改牌局数据） */
export interface AssumedContract {
  level: number;
  denom: Denom;
  declarer: Seat;
}

export interface DdContractPick {
  denom: Denom;
  declarer: Seat;
  /** 该格子的双明手墩数 */
  tricks: number;
}

/**
 * 由双明手格子推导一个「刚好做成」的定约：
 * 13 墩 → 7、12 墩 → 6、11 墩 → 5……（最低 1 阶）。
 * 例：NT × N × 13 → 7NT 庄家 N（首攻 E）。
 */
export function contractFromDdCell(pick: DdContractPick): AssumedContract {
  const tricks = Number.isFinite(pick.tricks) ? Math.trunc(pick.tricks) : 6;
  const level = Math.min(7, Math.max(1, tricks - 6));
  return { level, denom: pick.denom, declarer: pick.declarer };
}

/** 可读定约文本，如 7NT / 5♠ */
export function assumedContractLabel(contract: AssumedContract): string {
  return `${contract.level}${DENOM_LABEL[contract.denom]}`;
}

/**
 * 把假设定约套用到牌局副本：写入 Contract/Declarer 标签、清空 Result/Score/Play，
 * 并把出牌起点设为庄家左手，使分析模式可直接从首攻开始推演。
 */
export function applyAssumedContract(board: Board, assumed: AssumedContract | null): Board {
  if (!assumed) return board;
  let next = withTag(board, 'Contract', `${assumed.level}${assumed.denom}`);
  next = withTag(next, 'Declarer', assumed.declarer);
  next = withTag(next, 'Result', undefined);
  next = withTag(next, 'Score', undefined);
  next = withTag(next, 'Play', undefined);
  return {
    ...next,
    play: [],
    playStart: nextSeat(assumed.declarer),
  };
}
