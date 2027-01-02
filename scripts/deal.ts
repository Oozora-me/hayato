import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { SEATS, SUITS, dealToPbn, handHcp } from '@hayato/bridge-core';
import type { DealSpec } from '@hayato/bridge-deal';
import { runDeals, type DDFilter } from '@hayato/bridge-deal/batch';
import { createNodeSolver } from '@hayato/bridge-solver';

const string = { type: 'string' } as const;
const { values: v } = parseArgs({ options: {
  N: string, E: string, S: string, W: string, n: string, seed: string, format: string,
  spec: string, accept: string, script: string, dd: string, tries: string, help: { type: 'boolean' },
  only: string, initial: string, do: string, final: string, max: string,
} });
if (v.help) {
  console.log(`npm run -s deal -- -n 20 --seed example -N "A - - -" --accept "d.S.hcp >= 10"
  --spec file.json  --script hooks.js  --tries 10000  --max 10000  --dd S:S:10
  --only NESW  --initial "state.n=0"  --do "state.n=(state.n??0)+1"  --final "state.n"
  --format ndjson|compact|long|pbn  -N/-E/-S/-W "spades hearts diamonds clubs"`);
  process.exit(0);
}
if (v.script && (v.accept || v.initial || v.do || v.final)) throw new Error('请使用 --script，或 --accept/--initial/--do/--final');
const format = v.format ?? 'ndjson';
if (!['ndjson', 'compact', 'long', 'pbn'].includes(format)) throw new Error('格式应为 ndjson、compact、long 或 pbn');
const base: Partial<DealSpec> = v.spec ? JSON.parse(readFileSync(v.spec, 'utf8')) : {};
const spec: DealSpec = {
  dealer: 'N', vulnerability: 'None', ...base, seed: v.seed ?? base.seed ?? crypto.randomUUID(),
  predeal: [...base.predeal ?? [], ...SEATS.filter(s => v[s] !== undefined).map(s => `${s}: ${v[s]}`)],
  maxAttempts: v.max !== undefined ? Number(v.max) : v.tries === undefined ? base.maxAttempts : Number(v.tries),
};
let dd: DDFilter | undefined;
if (v.dd !== undefined) {
  const match = /^([NESW]):(S|H|D|C|NT):(\d+)$/.exec(v.dd.toUpperCase());
  if (!match) throw new Error('双明手条件示例：--dd S:S:10');
  dd = { seat: match[1] as DDFilter['seat'], denom: match[2] as DDFilter['denom'], min: Number(match[3]) };
}
const needsSolver = Boolean(dd ?? spec.advanced?.dd) || /ddAllTricks|ddScore|\bdd\b|\bpar\b/.test(`${v.script ?? ''} ${v.accept ?? ''} ${v.do ?? ''}`);
const solver = needsSolver && await createNodeSolver();
const hookScript = (v.accept || v.initial || v.do || v.final)
  ? `({accept:d=>(${v.accept ?? 'true'}),initial:()=>{${v.initial ?? ''}},do:d=>{${v.do ?? ''}},final:n=>{${v.final ?? ''}}})`
  : undefined;
const script = v.script ? readFileSync(v.script, 'utf8').trim().replace(/;$/, '') : hookScript;
const { results, summary } = await runDeals(spec, {
  count: Number(v.n ?? 1), script, dd,
  solve: solver ? (async deal => {
    const table = await solver.ddTable(deal, spec.dealer, spec.vulnerability);
    const tricks = table.tricks;
    const par = table.par;
    if (!(script ?? '').includes('ddAllTricks') || !solver.ddAllTricksTable) return { tricks, par };
    return { tricks, par, allTricks: await solver.ddAllTricksTable(deal) };
  }) : undefined,
});
for (const { deal, attempts, seed } of results) {
  const pbn = dealToPbn(deal);
  if (format === 'ndjson') console.log(JSON.stringify({ seed, attempts, deal: pbn, dealer: spec.dealer, vulnerability: spec.vulnerability }));
  if (format === 'compact') {
    if (!v.only) console.log(pbn);
    else console.log(SEATS.filter(seat => v.only!.toUpperCase().includes(seat)).map(seat => `${seat}:${SUITS.map(u => deal[seat][u].join('') || '-').join('.')}`).join(' '));
  }
  if (format === 'pbn') {
    const hands = SEATS.map(seat => (!v.only || v.only.toUpperCase().includes(seat))
      ? SUITS.map(u => deal[seat][u].join('') || '').join('.')
      : '-').join(' ');
    console.log(`[Deal "N:${hands}"]`);
  }
  if (format === 'long') {
    console.log(`${seed} · ${attempts} tries`);
    for (const s of SEATS.filter(seat => !v.only || v.only.toUpperCase().includes(seat))) {
      console.log(s, ...SUITS.map(u => `${u}:${deal[s][u].join('') || '-'}`), handHcp(deal[s]), 'HCP');
    }
  }
}
const stats = Object.fromEntries(SEATS.map(s => {
  const hcp: Record<number, number> = {}, shapes: Record<string, number> = {};
  let sum = 0;
  for (const { deal } of results) {
    const value = handHcp(deal[s]);
    const shape = SUITS.map(u => deal[s][u].length).sort((a, b) => b - a).join('-');
    hcp[value] = (hcp[value] ?? 0) + 1;
    shapes[shape] = (shapes[shape] ?? 0) + 1;
    sum += value;
  }
  return [s, { mean: sum / results.length, hcp, shapes }];
}));
if (summary !== undefined && summary !== null) console.log(String(summary));
console.error(JSON.stringify({ summary, stats, attempts: results.reduce((n, r) => n + r.attempts, 0) }));
