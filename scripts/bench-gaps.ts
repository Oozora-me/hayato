/**
 * 列出和 BridgeBidder 对照里，我们多亏至少 4 IMP 的牌。
 * 用法：node --import tsx scripts/bench-gaps.ts [--no-opponent] [--holdout] [--fresh]
 * 正式六组汇总仍用 npm run bench:bridgebidder。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCall, parseDealPbn, type Call } from '@hayato/bridge-core';
import { createSession } from '@hayato/bridge-engine';
import { createNodeSolver } from '@hayato/bridge-solver';
import { BUILTIN_SYSTEMS, loadSystem } from '@hayato/bridge-system';
import { generateFlowBoards, type FlowBoard } from '../packages/bridge-bench/src/flow';
import { loss } from '../packages/bridge-bench/src/paired';

const holdout = process.argv.includes('--holdout');
const fresh = process.argv.includes('--fresh');
const noOpponent = process.argv.includes('--no-opponent');
const boards: FlowBoard[] = fresh ? generateFlowBoards(400, 'd34-validation-v1')
  : holdout ? generateFlowBoards(200, 'd34-independent-v1')
    : JSON.parse(readFileSync('packages/bridge-bench/golden/two-over-one-gf/flow-boards.json', 'utf8')).boards;
const system = loadSystem(BUILTIN_SYSTEMS[0]!);
const solver = await createNodeSolver();
const source = process.env.BB_ROOT ?? '.cache/bb-corpus/bridgebidder';
const reference = JSON.parse(execFileSync(process.env.PYTHON ?? 'python3', ['scripts/bb-reference.py', ...(noOpponent ? ['--no-opponent'] : [])], {
  env: { ...process.env, PYTHONPATH: join(source, 'src') },
  input: JSON.stringify(boards),
  encoding: 'utf8',
  timeout: 300000,
})) as { id: string; calls: string[] }[];

const rows = [];
for (const [i, board] of boards.entries()) {
  const { deal } = parseDealPbn(board.deal);
  let session = createSession({
    deal, system, oppSystem: noOpponent ? undefined : system,
    mode: noOpponent ? 'no-opponent' : 'selfplay',
    userSeat: null, dealer: board.dealer, vulnerability: board.vulnerability, seed: board.id,
  });
  while (!session.state.ended && session.state.calls.length < 80) session = session.autoCall();
  const table = await solver.ddTable(deal, board.dealer, board.vulnerability);
  const ours = [...session.state.calls];
  const bb = reference[i]!.calls.map((c) => parseCall(c)).filter(Boolean) as Call[];
  const delta = loss(ours, board.dealer, board.vulnerability, table) - loss(bb, board.dealer, board.vulnerability, table);
  if (delta >= 4) rows.push({ id: board.id, delta, ours: ours.join(' '), bb: bb.join(' ') });
}
rows.sort((a, b) => b.delta - a.delta);
console.log(JSON.stringify({ count: rows.length, imp: rows.reduce((sum, row) => sum + row.delta, 0), rows: rows.slice(0, 20) }, null, 2));
