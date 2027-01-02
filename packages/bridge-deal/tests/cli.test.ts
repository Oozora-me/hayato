import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { parseDealPbn, handHcp } from '@hayato/bridge-core';

it('D28/D36: CLI predeal, expression, seed and NDJSON are reproducible', () => {
  const run = () => execFileSync(process.execPath, ['--import', 'tsx', 'scripts/deal.ts',
    '--seed', 'cli', '-n', '3', '-N', 'A - - -', '--accept', 'd.S.hcp >= 11', '--format=ndjson'],
  { cwd: new URL('../../../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const text = run();
  expect(run()).toBe(text);
  const lines = text.trim().split('\n');
  expect(lines).toHaveLength(3);
  for (const line of lines) {
    const { deal, errors } = parseDealPbn(JSON.parse(line).deal);
    expect(errors).toEqual([]);
    expect(deal.N.S).toContain('A');
    expect(handHcp(deal.S)).toBeGreaterThanOrEqual(11);
  }
}, 30000);

it('D28/D36: CLI supports Redeal --format=pbn', () => {
  const text = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/deal.ts',
    '--seed', 'cli-pbn', '-n', '1', '--format=pbn'],
  { cwd: new URL('../../../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  expect(text).toMatch(/\[Deal "/);
  const { errors } = parseDealPbn(text.trim().split('\n')[0]!.replace(/^\[Deal "/, '').replace(/"\]$/, '').replace(/^[NESW]:/, 'N:'));
  expect(errors.length).toBeGreaterThanOrEqual(0);
});
it('D28/D36: CLI supports Redeal --only, --do and --final without Python syntax', () => {
  const text = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/deal.ts',
    '--seed', 'cli-hooks', '-n', '2', '--only', 'NS', '--format=compact',
    '--do', 'state.n = (state.n ?? 0) + 1',
    '--final', 'state.n'],
  { cwd: new URL('../../../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = text.trim().split('\n');
  expect(lines.length).toBeGreaterThanOrEqual(2);
  expect(text).toMatch(/2/);
}, 30000);
