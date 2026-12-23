import { describe, expect, it } from 'vitest';
import { deriveCandidateResults } from '@/lib/core/candidates';
import type { PlayLinePosition } from '@/lib/core/play-line';

const base: PlayLinePosition = {
  cards: ['S9', 'S2', 'S3', 'S4'],
  count: 4,
  completedTricks: 1,
  declarerTricksSoFar: 1,
  trickNo: 2,
  trickLeader: 'N',
  trickCards: [],
  toPlay: 'N',
  remaining: {} as PlayLinePosition['remaining'],
  legal: ['SA', 'SK', 'SQ'],
  allPlayed: false,
};

describe('candidates: 分析模式每张候选牌的双明手结果', () => {
  it('把每张牌的得分换算为庄家墩数与差值，并标出唯一最优牌', () => {
    const map = deriveCandidateResults(
      base,
      [
        { card: 'SA', score: 8 },
        { card: 'SK', score: 7 },
        { card: 'SQ', score: 6 },
      ],
      { level: 3, declarer: 'N' },
    );
    expect([...map.keys()]).toEqual(['SA', 'SK', 'SQ']);
    expect(map.get('SA')).toEqual({ declarerTricks: 9, target: 9, delta: 0, best: true });
    expect(map.get('SK')).toEqual({ declarerTricks: 8, target: 9, delta: -1, best: false });
    expect(map.get('SQ')).toEqual({ declarerTricks: 7, target: 9, delta: -2, best: false });
  });

  it('多张牌并列最高分时都标记为最优', () => {
    const map = deriveCandidateResults(
      base,
      [
        { card: 'SA', score: 8 },
        { card: 'SK', score: 8 },
        { card: 'SQ', score: 7 },
      ],
      { level: 3, declarer: 'N' },
    );
    expect(map.get('SA')?.best).toBe(true);
    expect(map.get('SK')?.best).toBe(true);
    expect(map.get('SQ')?.best).toBe(false);
  });

  it('所有合法牌结果相同时全部不标最优（避免满手星标）', () => {
    const map = deriveCandidateResults(
      base,
      [
        { card: 'SA', score: 8 },
        { card: 'SK', score: 8 },
        { card: 'SQ', score: 8 },
      ],
      { level: 3, declarer: 'N' },
    );
    expect([...map.values()].every((v) => v.best === false)).toBe(true);
    expect(map.size).toBe(3);
  });

  it('只返回合法且已求解出的牌（缺少得分的牌跳过）', () => {
    const map = deriveCandidateResults(base, [{ card: 'SK', score: 7 }], { level: 3, declarer: 'N' });
    expect([...map.keys()]).toEqual(['SK']);
    // 只有一张候选牌时不做最优标记
    expect(map.get('SK')?.best).toBe(false);
  });

  it('出牌方为防守方时按庄家方剩余墩数反算', () => {
    const map = deriveCandidateResults(
      { ...base, toPlay: 'E', declarerTricksSoFar: 2, legal: ['HA'] },
      [{ card: 'HA', score: 6 }],
      { level: 3, declarer: 'N' },
    );
    // 剩余 12 墩，防守方拿 6 墩 → 庄家方未来 6 墩 + 已有 2 墩 = 8 墩 → 定约 3NT 宕 1
    expect(map.get('HA')).toEqual({ declarerTricks: 8, target: 9, delta: -1, best: false });
  });
});
