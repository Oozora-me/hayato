import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dealToPbn, SEATS, validateDeal, type Denom } from '@hayato/bridge-core';
import { createRegistry, handView, Shape } from '@hayato/bridge-constraints';
import { dealConstrained, type DealSpec, type SmartStackSpec } from '@hayato/bridge-deal';
import { runDeals } from '@hayato/bridge-deal/batch';
import { prepareSmartStack } from '../packages/bridge-deal/src/smartstack';
import { createNodeSolver } from '@hayato/bridge-solver';
import { compareBuckets } from '../packages/bridge-bench/src/redeal';

const reference = (python: string, request: object) => JSON.parse(execFileSync(python, ['scripts/redeal-reference.py'], {
  env: { ...process.env, PYTHONPATH: process.env.REDEAL_ROOT ?? '.cache/redeal', PYTHONHASHSEED: '0' },
  input: JSON.stringify(request), encoding: 'utf8', timeout: 240000,
}));
const n = 5000;
const groups: SmartStackSpec[] = [
  { seat: 'S', shape: 'balanced', evaluator: 'hcp', min: 15, max: 17 },
  { seat: 'S', shape: '7xxx', evaluator: 'hcp', min: 20, max: 22 },
  { seat: 'S', shape: '(54)xx', evaluator: 'controls', min: 5, max: 6 },
];
const refs = reference(process.env.PYTHON ?? 'python3', { groups: groups.map(g => g.shape), n });
const registry = createRegistry();
const base: DealSpec = { seed: 'd36', dealer: 'N', vulnerability: 'None', maxAttempts: 1 };
const samples = groups.map((group, i) => {
  const ref = refs[i];
  const fixedCards = i === 2 ? { SA: 'N' as const } : {};
  const valid = Shape.from(group.shape);
  const points = Array(i === 2 ? 2 : 3).fill(0);
  const lengths = Array([3, 4, 2][i]!).fill(0);
  const start = performance.now();
  for (let j = 0; j < n; j++) {
    const { deal } = dealConstrained({ ...base, seed: `d36-${i}-${j}`, fixedCards, smartStack: group });
    const hand = handView(deal.S);
    const value = i === 2 ? registry.get('controls')!.evaluate(hand) : hand.hcp();
    if (validateDeal(deal).length || !valid.contains(hand.lengths()) || value < group.min! || value > group.max!
        || (i === 2 && !deal.N.S.includes('A'))) throw new Error('发牌不满足约束');
    points[value - group.min!]++;
    const shape = hand.shapeSorted();
    lengths[i === 2 ? hand.length('S') - 4 : i === 1 ? Math.min(hand.length('H'), 3) :
      shape[0] === 5 ? 2 : shape[1] === 4 ? 1 : 0]++;
  }
  const ms = Math.round(performance.now() - start);
  const { total } = prepareSmartStack(group, fixedCards);
  const scores = compareBuckets(points, ref.points), shapes = compareBuckets(lengths, ref.lengths);
  return { group, n, total, referenceTotal: ref.total, ms, referenceMs: ref.ms, scores, shapes,
    pass: ref.total === total && scores.pass && shapes.pass };
});
const solver = await createNodeSolver();
const boards: string[] = [], tables: number[][][] = [];
const strains: Denom[] = ['S', 'H', 'D', 'C', 'NT'];
const { results } = await runDeals({ ...base, maxAttempts: 500 }, {
  count: 6, dd: { seat: 'S', denom: 'S', min: 10 },
  solve: async deal => {
    const { tricks } = await solver.ddTable(deal, base.dealer, base.vulnerability);
    boards.push(dealToPbn(deal, 'N'));
    tables.push(strains.map(s => SEATS.map(p => tricks[s][p])));
    return tricks;
  },
});
const other: number[][][] = reference(process.env.ENDPLAY_PYTHON ?? '.cache/d36-python/bin/python', { boards });
const accepted = boards.filter((_, i) => other[i]![0]![2]! >= 10);
const dd = { candidates: boards.length, accepted: results.length, cells: boards.length * 20,
  pass: JSON.stringify(tables) === JSON.stringify(other) && JSON.stringify(accepted) === JSON.stringify(results.map(r => dealToPbn(r.deal, 'N'))) };
const report = { samples, dd, pass: dd.pass && samples.every(s => s.pass) };
console.log(JSON.stringify(report));
const out = process.argv.indexOf('--out');
if (out >= 0) writeFileSync(process.argv[out + 1]!, JSON.stringify(report, null, 2) + '\n');
if (!report.pass) process.exitCode = 1;
