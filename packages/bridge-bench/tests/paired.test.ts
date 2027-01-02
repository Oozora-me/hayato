import { expect, it } from 'vitest';
import { comparePairs, loss } from '../src/paired';

it('D34 同一副牌的 Pass out 仍需对 PAR 计损；非法、未结束、缺 PAR 不准计零', () => {
  expect(loss(['P', 'P', 'P', 'P'], 'N', 'None', { tricks: {} as never, par: { nsScore: 420, contracts: [] } })).toBe(9);
  expect(() => loss(['P'], 'N', 'None', { tricks: {} as never })).toThrow();
  expect(() => loss(['P', 'P', 'P', 'P'], 'N', 'None', { tricks: {} as never })).toThrow();
});

it('D34 逐副配对，不漏掉无结果，不用相同的均值冒充显著更优', () => {
  const good = { loss: 2, nonPass: 5, misbids: 0, undiscussed: 0 };
  const bad = { ...good, loss: 6, misbids: 1, undiscussed: 1 };
  expect(() => comparePairs([])).toThrow();
  expect(comparePairs([{ ours: good, bb: good }])).toMatchObject({ equalOrBetter: true, superior: false });
  expect(comparePairs([{ ours: { ...good, passFallbacks: 1 }, bb: good }]).equalOrBetter).toBe(false);
  expect(comparePairs([{ ours: bad, bb: good }]).equalOrBetter).toBe(false);
  expect(comparePairs(Array(50).fill({ ours: good, bb: bad })).superior).toBe(true);
});
