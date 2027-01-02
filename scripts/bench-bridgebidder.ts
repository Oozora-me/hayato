import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCall, parseDealPbn, type Call } from '@hayato/bridge-core';
import { createSession } from '@hayato/bridge-engine';
import { handView, scoreSoft } from '@hayato/bridge-constraints';
import { createNodeSolver } from '@hayato/bridge-solver';
import { BUILTIN_SYSTEMS, loadSystem } from '@hayato/bridge-system';
import { generateFlowBoards, type FlowBoard } from '../packages/bridge-bench/src/flow';
import { comparePairs, loss } from '../packages/bridge-bench/src/paired';

const system = loadSystem(BUILTIN_SYSTEMS[0]!);
const solver = await createNodeSolver();
const holdout = process.argv.includes('--holdout');
const fresh = process.argv.includes('--fresh');
const noOpponent = process.argv.includes('--no-opponent');
const boards: FlowBoard[] = fresh ? generateFlowBoards(400, 'd34-validation-v1') : holdout ? generateFlowBoards(200, 'd34-independent-v1')
  : JSON.parse(readFileSync('packages/bridge-bench/golden/two-over-one-gf/flow-boards.json', 'utf8')).boards;
const source = process.env.BB_ROOT ?? '.cache/bb-corpus/bridgebidder';
const reference: { id: string; calls: string[]; misbids: number; undiscussed: number }[] = JSON.parse(
  execFileSync(process.env.PYTHON ?? 'python3', ['scripts/bb-reference.py', ...(noOpponent ? ['--no-opponent'] : [])], {
    env: { ...process.env, PYTHONPATH: join(source, 'src') }, input: JSON.stringify(boards), encoding: 'utf8', timeout: 300000,
  }));
if (reference.length !== boards.length || new Set(boards.map(b => b.deal)).size !== boards.length) throw new Error('对照牌集缺失或重复');
const pairs = [];
let withMeaning = 0, soft = 0, tail = 0, withoutMeaning = 0;
for (const [i, board] of boards.entries()) {
  const ref = reference[i]!;
  if (ref.id !== board.id) throw new Error('对照牌序错误');
  const { deal, errors } = parseDealPbn(board.deal);
  if (errors.length) throw new Error(errors.join('; '));
  const { dealer, vulnerability } = board;
  let session = createSession({
    deal, system, oppSystem: noOpponent ? undefined : system,
    mode: noOpponent ? 'no-opponent' : 'selfplay',
    userSeat: null, dealer, vulnerability, seed: board.id,
  });
  while (!session.state.ended && session.state.calls.length < 80) session = session.autoCall();
  const { calls, decisions } = session.state;
  const table = await solver.ddTable(deal, dealer, vulnerability);
  const score = (auction: Call[]) => ({ calls: auction, loss: loss(auction, dealer, vulnerability, table), nonPass: auction.filter(c => c !== 'P').length });
  const bids = decisions.filter(d => d.call !== 'P');
  const explained = bids.filter(d => d.inference.added.some(a => !a.strength && a.constraint.kind !== 'true')).length;
  withMeaning += explained;
  withoutMeaning += bids.length - explained;
  soft += bids.filter(d => d.mode === 'soft').length;
  tail += bids.filter(d => d.ruleId && system.rulesById.get(d.ruleId)?.state.id === 'gen_competitive_tail').length;
  const passFallbacks = decisions.filter(d => d.call === 'P' && (d.mode === 'fallback' || d.mode === 'undiscussed' || d.modeDetail?.undiscussed)).length;
  const misses = bids.filter(d => d.inference.added.some(a => !a.strength &&
    scoreSoft(a.constraint, handView(deal[d.seat], d.seat), { refs: system.doc.namedConstraints }).score < .5));
  const gaps = bids.filter(d => d.mode === 'fallback' || d.mode === 'undiscussed' || d.modeDetail?.undiscussed);
  const ours = { ...score([...calls]), misbids: misses.length, undiscussed: gaps.length, passFallbacks, rules: decisions.map(d => d.ruleId) };
  const bb = { ...score(ref.calls.map(c => {
    const call = parseCall(c);
    if (!call) throw new Error(`未知叫品 ${c}`);
    return call;
  })), misbids: ref.misbids, undiscussed: ref.undiscussed };
  pairs.push({ id: board.id, ours, bb, par: table.par?.nsScore, missRules: misses.map(d => d.ruleId) });
}
const summary = { version: system.version, mode: noOpponent ? 'no-opponent' : 'with-opponent',
  dataset: fresh ? 'd34-validation-v1' : holdout ? 'd34-independent-v1' : 'flow-boards',
  withMeaning, withoutMeaning, soft, tail, ...comparePairs(pairs) };
console.log(JSON.stringify(summary, null, 2));
const out = process.argv.indexOf('--out');
if (out >= 0) writeFileSync(process.argv[out + 1]!, JSON.stringify(process.argv.includes('--summary') ? summary : { summary, pairs }, null, 2) + '\n');
if (!summary.equalOrBetter || (process.argv.includes('--superior') && !summary.superior)) process.exitCode = 1;
