import { expect, it } from 'vitest';
import { handHcp } from '@hayato/bridge-core';
import { runDeals } from '../src/batch';
import { dealConstrained, validateDealSpec } from '../src';

const spec = { dealer: 'N', vulnerability: 'None', seed: 'batch', maxAttempts: 100 } as const;
it('D28/D36: saved Web specs retain script and DD; synchronous generation cannot silently bypass either', async () => {
  const dd = { seat: 'S', denom: 'NT', min: 9 } as const;
  const advanced = { dd, script: '({accept:d=>d.dd.NT.S === 9 && d.S.hcp >= 10})' };
  const saved = validateDealSpec(JSON.parse(JSON.stringify({ ...spec, advanced })));
  expect(saved.advanced).toEqual(advanced);
  expect(() => dealConstrained(saved)).toThrow(/runDeals/);
  await expect(runDeals(saved)).rejects.toThrow(/求解/);
  const solve = async () => ({ NT: { S: 9 } });
  expect(await runDeals(saved, { solve })).toEqual(await runDeals(spec, { solve, ...advanced }));
  expect(() => validateDealSpec({ ...spec, advanced: { dd: { ...dd, seat: 'Z' } } })).toThrow();
  expect(() => validateDealSpec({ ...spec, advanced: { script: true } })).toThrow();
});
it('D28/D36: script deal exposes Redeal-style suit quality, controls and double-dummy score', async () => {
  const script = `({accept:d=>d.S.suitQuality >= 0 && d.S.controls >= 0 && d.S.hcp >= 0 && d.S.stoppers.S >= 0 && d.S.suitHcp.H >= 0 && d.S.keycards.S >= 0 && d.S.balanced >= 0 && d.dd.S.S === 10 && d.ddScore.S['4S'] === 420 && d.ddScoreNv.S['4S'] === 420})`;
  const solve = async () => ({ S: { S: 10 }, H: { S: 8 }, D: { S: 7 }, C: { S: 6 }, NT: { S: 9 } });
  const out = await runDeals(spec, { count: 1, script, dd: { seat: 'S', denom: 'S', min: 0 }, solve });
  expect(out.results).toHaveLength(1);
});
it('D28/D36: script deal exposes suit-level top3 and controls like Redeal Evaluator on one suit', async () => {
  const script = `({accept:d=>d.S.top3BySuit.S >= 0 && d.S.controlsBySuit.H >= 0 && d.S.hcpBySuit.D >= 0})`;
  const out = await runDeals(spec, { count: 1, script });
  expect(out.results).toHaveLength(1);
});
it('D28/D36: script deal exposes Redeal Holding qp, losers, newltc and pt by suit', async () => {
  const script = `({accept:d=>d.S.qpBySuit.S >= 0 && d.S.losersBySuit.H >= 0 && d.S.newltcBySuit.D >= 0 && d.S.ptBySuit.C >= 0})`;
  const out = await runDeals(spec, { count: 1, script });
  expect(out.results).toHaveLength(1);
});
it('D28/D36: script deal exposes Redeal losers, playing tricks, freakness and par', async () => {
  const script = `({accept:d=>d.S.losers >= 0 && d.S.newltc >= 0 && d.S.qp >= 0 && d.S.pt >= 0 && d.S.freakness >= 0 && d.S.l1 >= 1 && d.par.nsScore === 420 && d.par.contracts.includes('4S-NS')})`;
  const solve = async () => ({
    tricks: { S: { S: 10 } },
    par: { nsScore: 420, contracts: ['4S-NS'] },
  });
  const out = await runDeals(spec, { count: 1, script, dd: { seat: 'S', denom: 'S', min: 0 }, solve });
  expect(out.results).toHaveLength(1);
});
it('D28/D36: script deal exposes Redeal dd_all_tricks as declarer tricks by opening lead', async () => {
  const script = `({accept:d=>d.ddAllTricks.S.W.SA === 9 && d.ddAllTricks.NT.E.HK === 8})`;
  const solve = async () => ({
    tricks: { S: { S: 10 }, NT: { S: 9 } },
    allTricks: { S: { W: { SA: 9, S2: 10 } }, NT: { E: { HK: 8 } } },
  });
  const out = await runDeals(spec, { count: 1, script, dd: { seat: 'S', denom: 'S', min: 0 }, solve });
  expect(out.results).toHaveLength(1);
  await expect(runDeals(spec, {
    count: 1, script, dd: { seat: 'S', denom: 'S', min: 0 },
    solve: async () => ({ S: { S: 10 } }),
  })).rejects.toThrow(/ddAllTricks|首攻/);
});
it('D28/D36: script hooks keep batch state, run deterministically and have no host APIs', async () => {
  const script = `({
    initial(){ this.sum = 0 },
    accept(d){ return typeof process === 'undefined' && typeof fetch === 'undefined' && d.S.hcp >= 10 && Math.random() < .8 },
    do(d){ this.sum += d.S.hcp },
    final(n){ return this.sum / n }
  })`;
  const a = await runDeals(spec, { count: 4, script });
  expect(a).toEqual(await runDeals(spec, { count: 4, script }));
  expect(a.results.every(r => handHcp(r.deal.S) >= 10)).toBe(true);
  expect(a.summary).toBe(a.results.reduce((sum, r) => sum + handHcp(r.deal.S), 0) / 4);
});
it('D28/D36: interrupt infinite scripts and reject asynchronous or missing results', async () => {
  for (const script of ['({accept(){while(true){}}})', '({accept:async()=>false})', '({})']) {
    await expect(runDeals(spec, { script })).rejects.toThrow();
  }
});
it('D28/D36: DD postfilter requires solver and respects total trial budget', async () => {
  const dd = { seat: 'S', denom: 'S', min: 10 } as const;
  await expect(runDeals(spec, { dd })).rejects.toThrow(/求解/);
  let n = 0;
  const solve = async () => ({ S: { S: ++n === 2 ? 10 : 9 } });
  const result = await runDeals(spec, { dd, solve });
  expect(result.results[0]?.attempts).toBe(2);
  await expect(runDeals({ ...spec, maxAttempts: 2 }, { dd, solve })).rejects.toMatchObject({ attempts: 2 });
});
