import { describe, expect, it } from 'vitest';
import { parsePbn } from '@/lib/core/pbn';
import { buildPlayLine, formatDelta, outcomeFromScore, resolvePlay, type PlayLinePosition } from '@/lib/core/play-line';

const DEAL = 'N:QJ853.A4.93.AQJ8 9.Q8532.72.T9763 KT72.JT96.AKJ86.- A64.K7.QT54.K542';

function boardWithPlay(playTag: 'N' | 'E' | 'S' | 'W', playLines: string[]) {
  const text = `[Event "Test"]
[Board "1"]
[Deal "${DEAL}"]
[Declarer "N"]
[Contract "4S"]
[Auction "N"]
1S Pass 4S Pass
Pass Pass
[Play "${playTag}"]
${playLines.join('\n')}
*`;
  return parsePbn(text).boards[0]!;
}

describe('play-record: 出牌记录解析', () => {
  it('固定方位列（LoveBridge/USBC 风格）按 playStart 列顺序 + 赢家领出解析', () => {
    // [Play "E"]：固定列顺序 E S W N；第 2 墩起由上一墩赢家领出
    const b = boardWithPlay('E', [
      'D7 DJ DQ D3', // E D7, S DJ, W DQ, N D3 → W 赢
      'D2 D6 D5 D9', // 固定列仍 E S W N：E D2, S D6, W D5, N D9 → N 赢
      'S9 SK SA S3', // E S9, S SK, W SA, N S3 → W 赢
      'H2 H6 H7 HA', // E H2, S H6, W H7, N HA → N 赢
    ]);
    const r = resolvePlay(b);
    expect(r.convention).toBe('columns');
    expect(r.cards.slice(0, 4)).toEqual(['D7', 'DJ', 'DQ', 'D3']);
    expect(r.cards.length).toBe(16);
    expect(r.tricks.map((t) => t.winner)).toEqual(['W', 'N', 'W', 'N']);
    expect(r.tricks[1]!.leader).toBe('W');
    // 第 2 墩按出牌顺序（W 领出）：W D5 → N D9 → E D2 → S D6
    expect(r.tricks[1]!.steps.map((s) => `${s.seat}:${s.card}`)).toEqual(['W:D5', 'N:D9', 'E:D2', 'S:D6']);
  });

  it('固定方位列 + 占位符：未完成墩只包含已出的牌', () => {
    const b = boardWithPlay('E', [
      'D7 DJ DQ D3',
      'D2 D6 D5 D9',
      'S9 SK SA S3',
      'H2 H6 H7 HA',
      '- - - S5', // 第 5 墩 N 领出 S5，其余列还是占位符
    ]);
    const r = resolvePlay(b);
    expect(r.convention).toBe('columns');
    expect(r.cards.length).toBe(17);
    expect(r.cards[16]).toBe('S5');
    const last = r.tricks[4]!;
    expect(last.leader).toBe('N');
    expect(last.complete).toBe(false);
    expect(last.steps).toHaveLength(1);
    expect(last.steps[0]).toMatchObject({ seat: 'N', card: 'S5', tokenIndex: 19 });
    const pos = buildPlayLine(b, r.cards);
    expect(pos.count).toBe(17);
    expect(pos.toPlay).toBe('E');
    expect(pos.trickCards.map((c) => c.card)).toEqual(['S5']);
  });

  it('按出牌顺序（首攻者起顺时针）的记录也能识别', () => {
    // 两墩都按出牌顺序书写：第 1 墩 N 领出，W 赢；第 2 墩 W 领出
    const b = boardWithPlay('N', ['S5 S9 SK SA', 'H7 HA H2 H6']);
    const r = resolvePlay(b);
    expect(r.convention).toBe('order');
    expect(r.cards).toEqual(['S5', 'S9', 'SK', 'SA', 'H7', 'HA', 'H2', 'H6']);
    expect(r.tricks.map((t) => t.winner)).toEqual(['W', 'N']);
    expect(r.tricks[1]!.steps.map((s) => `${s.seat}:${s.card}`)).toEqual(['W:H7', 'N:HA', 'E:H2', 'S:H6']);
  });
});

describe('play-line: 候选牌结果换算', () => {
  const base = {
    cards: [],
    count: 16,
    completedTricks: 4,
    declarerTricksSoFar: 1,
    trickNo: 5,
    trickLeader: 'N' as const,
    trickCards: [],
    toPlay: 'N' as const,
    remaining: {} as PlayLinePosition['remaining'],
    legal: [],
    allPlayed: false,
  };

  it('出牌方是庄家方时，剩余墩数直接计入庄家', () => {
    const o = outcomeFromScore(base, 5, { level: 3, declarer: 'N' });
    // 剩余 9 墩中庄家方拿 5 墩，加上已完成 1 墩 = 6 墩；3NT 需要 9 墩 → 宕 3
    expect(o.declarerTricks).toBe(6);
    expect(o.target).toBe(9);
    expect(o.delta).toBe(-3);
    expect(formatDelta(o.delta)).toBe('-3');
  });

  it('出牌方是防守方时，庄家墩数 = 已赢墩 + 剩余墩 − 防守方赢墩', () => {
    const o = outcomeFromScore({ ...base, toPlay: 'E' }, 6, { level: 3, declarer: 'N' });
    // 剩余 9 墩里防守方（EW）拿 6 墩，庄家方未来 3 墩 + 已有 1 墩 = 4 墩 → 宕 5
    expect(o.declarerTricks).toBe(4);
    expect(o.delta).toBe(-5);
  });

  it('刚好做成与超墩的格式化', () => {
    const even = outcomeFromScore(base, 8, { level: 3, declarer: 'N' });
    expect(even.declarerTricks).toBe(9);
    expect(formatDelta(even.delta)).toBe('=');
    const up = outcomeFromScore(base, 9, { level: 3, declarer: 'N' });
    expect(up.delta).toBe(1);
    expect(formatDelta(up.delta)).toBe('+1');
  });
});
