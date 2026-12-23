import { describe, expect, it } from 'vitest';
import { resolveAnalysisMode, type AnalysisModeInput } from '@/lib/core/analysis-mode';
import { parsePbn } from '@/lib/core/pbn';

const DEAL = 'N:QJ853.A4.93.AQJ8 9.Q8532.72.T9763 KT72.JT96.AKJ86.- A64.K7.QT54.K542';

function boardWith(options: { auction?: boolean; play?: boolean } = {}) {
  const parts = ['[Board "1"]', `[Deal "${DEAL}"]`, '[Dealer "W"]'];
  if (options.auction) {
    parts.push('[Declarer "N"]', '[Contract "4S"]', '[Auction "N"]', '1S Pass 4S Pass', 'Pass Pass Pass');
  }
  if (options.play) parts.push('[Play "E"]', 'S9 S2 SA S5');
  parts.push('*');
  return parsePbn(parts.join('\n')).boards[0]!;
}

const base: Omit<AnalysisModeInput, 'board'> = {
  editing: false,
  presenting: false,
  viewMode: 'analysis',
  allPlayed: false,
  legalCount: 13,
};

describe('analysis-mode: 分析模式可用性判定', () => {
  it('有叫牌定约与出牌记录的常规牌局：可推演并显示双明手结果', () => {
    const state = resolveAnalysisMode({ ...base, board: boardWith({ auction: true, play: true }) });
    expect(state).toEqual({ active: true, showResults: true, missingContract: false });
  });

  it('没有出牌记录（total=0）但有定约：分析模式仍可出牌推演并显示结果', () => {
    // 线上 8468 一类牌局：只有发牌与叫牌，没有 [Play] 记录
    const state = resolveAnalysisMode({ ...base, board: boardWith({ auction: true }) });
    expect(state).toEqual({ active: true, showResults: true, missingContract: false });
  });

  it('既没有出牌记录也没有叫牌定约（仅有发牌）：仍可自由推演出牌，但不显示结果并提示补录定约', () => {
    // 线上 8468 修复时的实际数据：只有 [Deal]，无叫牌也无出牌
    const state = resolveAnalysisMode({ ...base, board: boardWith() });
    expect(state).toEqual({ active: true, showResults: false, missingContract: true });
  });

  it('实战模式不启用分析推演', () => {
    const state = resolveAnalysisMode({ ...base, viewMode: 'play', board: boardWith({ auction: true }) });
    expect(state).toEqual({ active: false, showResults: false, missingContract: false });
  });

  it('编辑 / 投屏中不启用工作台分析模式', () => {
    const board = boardWith({ auction: true });
    expect(resolveAnalysisMode({ ...base, editing: true, board }).active).toBe(false);
    expect(resolveAnalysisMode({ ...base, presenting: true, board }).active).toBe(false);
  });

  it('没有发牌、已出完或没有合法牌时不可推演', () => {
    const board = boardWith({ auction: true });
    expect(resolveAnalysisMode({ ...base, board: boardWith(), legalCount: 0 }).active).toBe(false);
    expect(resolveAnalysisMode({ ...base, board, allPlayed: true }).active).toBe(false);
    expect(resolveAnalysisMode({ ...base, board, legalCount: 0 }).active).toBe(false);
    const noDeal = boardWith();
    noDeal.hasDeal = false;
    expect(resolveAnalysisMode({ ...base, board: noDeal }).active).toBe(false);
  });
});
