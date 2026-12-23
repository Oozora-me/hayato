import { resolveContract } from './board';
import type { Board } from './types';

export type AnalysisViewMode = 'analysis' | 'play';

export interface AnalysisModeInput {
  editing: boolean;
  presenting: boolean;
  viewMode: AnalysisViewMode;
  board: Board;
  /** 当前局面是否 52 张已出完 */
  allPlayed: boolean;
  /** 当前出牌者合法牌数量 */
  legalCount: number;
}

export interface AnalysisModeState {
  /**
   * 分析模式可点击当前出牌者手牌推演：
   * 只要有完整发牌即可，不依赖是否已录入出牌记录或叫牌定约。
   */
  active: boolean;
  /** 在合法牌上标注双明手结果（需要已录入有效定约） */
  showResults: boolean;
  /** 尚未录入叫牌定约：可出牌推演，但无法给出超宕结果 */
  missingContract: boolean;
}

/**
 * 分析模式是否可用：与「已有出牌记录张数」解耦。
 * 没有出牌记录（甚至还没叫牌定约）的牌局，也可以从 playStart 起手自由推演。
 */
export function resolveAnalysisMode(input: AnalysisModeInput): AnalysisModeState {
  const { editing, presenting, viewMode, board, allPlayed, legalCount } = input;
  const resolved = resolveContract(board);
  const hasContract = Boolean(resolved.contract && resolved.declarer);
  const active = !editing && !presenting && viewMode === 'analysis' && board.hasDeal && !allPlayed && legalCount > 0;
  return {
    active,
    showResults: active && hasContract,
    missingContract: active && !hasContract,
  };
}
