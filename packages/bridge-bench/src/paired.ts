import { auctionState, createRng, deriveContract, impsForDiff, isLegalAuction, scoreContract, type Call, type Seat, type Vulnerability } from '@hayato/bridge-core';
import type { DdTable } from '@hayato/bridge-solver';

export function loss(calls: Call[], dealer: Seat, vulnerability: Vulnerability, table: DdTable) {
  if (!auctionState(calls, dealer).ended || !isLegalAuction(calls, dealer)) throw new Error('叫牌非法或未结束');
  if (!table.par || !Number.isFinite(table.par.nsScore)) throw new Error('缺少 PAR');
  const contract = deriveContract(calls, dealer);
  let score = 0;
  if (contract) {
    const tricks = table.tricks[contract.denom][contract.declarer];
    if (!Number.isInteger(tricks) || tricks < 0 || tricks > 13) throw new Error('无效的双明手墩数');
    score = scoreContract({ contract, vulnerability, tricks }).nsScore;
  }
  return Math.abs(impsForDiff(score - table.par.nsScore));
}

type Stats = { loss: number; nonPass: number; misbids: number; undiscussed: number; passFallbacks?: number };
type Pair = { ours: Stats; bb: Stats };
function summarize(pairs: Pair[], side: keyof Pair) {
  let sum = 0, nonPass = 0, misbids = 0, undiscussed = 0;
  for (const pair of pairs) {
    const stats = pair[side];
    sum += stats.loss;
    nonPass += stats.nonPass;
    misbids += stats.misbids;
    undiscussed += stats.undiscussed;
  }
  return { meanLoss: sum / pairs.length, nonPass, misbids, misbidRate: misbids / Math.max(1, nonPass), undiscussed };
}

export function comparePairs(pairs: Pair[]) {
  if (!pairs.length) throw new Error('缺少同牌对照');
  const ours = summarize(pairs, 'ours'), bb = summarize(pairs, 'bb');
  if (!ours.nonPass || !bb.nonPass) throw new Error('没有可比较的非 Pass 叫品');
  // Resample whole boards together, including their different non-pass denominators.
  const rng = createRng('d34-bootstrap');
  const losses: number[] = [], rates: number[] = [];
  for (let i = 0; i < 5000; i++) {
    const sample = pairs.map(() => pairs[Math.floor(rng.next() * pairs.length)]!);
    const a = summarize(sample, 'ours'), b = summarize(sample, 'bb');
    losses.push(a.meanLoss - b.meanLoss);
    rates.push(a.misbidRate - b.misbidRate);
  }
  const interval = (xs: number[]) => {
    xs.sort((a, b) => a - b);
    return [xs[125]!, xs[4874]!] as const;
  };
  const lossCI = interval(losses), misbidCI = interval(rates);
  const passFallbacks = pairs.reduce((sum, pair) => sum + (pair.ours.passFallbacks ?? 0), 0);
  const equalOrBetter = !passFallbacks && !ours.undiscussed && ours.meanLoss <= bb.meanLoss && ours.misbidRate <= bb.misbidRate;
  const superior = equalOrBetter && ours.meanLoss <= .9 * bb.meanLoss && ours.misbidRate <= .8 * bb.misbidRate
    && lossCI[1] < 0 && misbidCI[1] < 0;
  return { boards: pairs.length, ours, bb, passFallbacks, lossCI, misbidCI, equalOrBetter, superior };
}
