import { SEATS, createRng, scoreContract, type Deal, type Denom, type Seat, type Vulnerability } from '@hayato/bridge-core';
import { createRegistry, handView } from '@hayato/bridge-constraints';
import { dealConstrained, DealUnsatisfiableError, validateDealSpec, type DDFilter, type DealResult, type DealSpec } from './index';

export type { DDFilter };
type Tricks = Partial<Record<Denom, Partial<Record<Seat, number>>>>;
export type DdAllTricks = Partial<Record<Denom, Partial<Record<Seat, Record<string, number>>>>>;
export type DdPar = { nsScore: number; contracts: string[] };
export type DdSolveResult = Tricks | { tricks: Tricks; allTricks?: DdAllTricks; par?: DdPar };
interface Options {
  count?: number;
  script?: string;
  dd?: DDFilter;
  solve?: (deal: Deal) => Promise<DdSolveResult>;
  signal?: AbortSignal;
  onAttempt?: (count: number) => void;
}

function unwrapSolve(result: DdSolveResult): { tricks: Tricks; allTricks?: DdAllTricks; par?: DdPar } {
  if (result && typeof result === 'object' && ('allTricks' in result || 'par' in result || ('tricks' in result && !('S' in result && (result as Tricks).S && 'N' in ((result as Tricks).S ?? {}))))) {
    return {
      tricks: (result as { tricks: Tricks }).tricks,
      allTricks: (result as { allTricks?: DdAllTricks }).allTricks,
      par: (result as { par?: DdPar }).par,
    };
  }
  if (result && typeof result === 'object' && 'tricks' in result && !('S' in result && (result as Tricks).S && 'N' in ((result as Tricks).S ?? {}))) {
    return { tricks: (result as { tricks: Tricks }).tricks };
  }
  return { tricks: result as Tricks };
}

const registry = createRegistry();
const SCRIPT_EVALS = ['hcp', 'controls', 'top3', 'aces', 'quickTricks', 'ltc', 'losers', 'newltc', 'qp', 'pt', 'freakness', 'l1', 'l2', 'l3', 'l4', 'suitQuality', 'distPoints', 'lengthPoints', 'ruleOf20', 'ruleOf15', 'ruleOf15s', 'ruleOf26', 'totalPoints', 'semiBalanced'] as const;
const DENOMS = ['S', 'H', 'D', 'C', 'NT'] as const;
const SUITS = ['S', 'H', 'D', 'C'] as const;

function contractScores(tricks: number, denom: Denom, declarer: Seat, vulnerability: Vulnerability) {
  const scores: Record<string, number> = {};
  for (let level = 1; level <= 7; level++) {
    for (const [suffix, doubled] of [['', 0], ['X', 1], ['XX', 2]] as const) {
      scores[`${level}${denom}${suffix}`] = scoreContract({
        contract: { level: level as 1 | 2 | 3 | 4 | 5 | 6 | 7, denom, declarer, doubled }, tricks, vulnerability,
      }).declarerScore;
    }
  }
  return scores;
}

function describeDeal(deal: Deal, dd: Tricks | undefined, vulnerability: Vulnerability, allTricks?: DdAllTricks, par?: DdPar) {
  const ddScore = dd ? Object.fromEntries(SEATS.map(seat => {
    const scores: Record<string, number> = {};
    for (const denom of DENOMS) {
      const tricks = dd[denom]?.[seat];
      if (tricks === undefined) continue;
      Object.assign(scores, contractScores(tricks, denom, seat, vulnerability));
    }
    return [seat, scores];
  })) : undefined;
  const ddScoreVul = dd ? Object.fromEntries(SEATS.map(seat => {
    const vul: Vulnerability = seat === 'N' || seat === 'S' ? 'NS' : 'EW';
    const scores: Record<string, number> = {};
    for (const denom of DENOMS) {
      const tricks = dd[denom]?.[seat];
      if (tricks === undefined) continue;
      Object.assign(scores, contractScores(tricks, denom, seat, vul));
    }
    return [seat, scores];
  })) : undefined;
  const ddScoreNv = dd ? Object.fromEntries(SEATS.map(seat => {
    const scores: Record<string, number> = {};
    for (const denom of DENOMS) {
      const tricks = dd[denom]?.[seat];
      if (tricks === undefined) continue;
      Object.assign(scores, contractScores(tricks, denom, seat, 'None'));
    }
    return [seat, scores];
  })) : undefined;
  return { dd, ddScore, ddScoreVul, ddScoreNv, ddAllTricks: allTricks, par, ...Object.fromEntries(SEATS.map(seat => {
    const h = handView(deal[seat]);
    const values = Object.fromEntries(SCRIPT_EVALS.map(k => [k, registry.get(k)!.evaluate(h)]));
    const bySuit = (name: 'stoppers' | 'suitHcp' | 'top3' | 'controls' | 'hcp' | 'qp' | 'losers' | 'newltc' | 'pt') => Object.fromEntries(SUITS.map(suit => [suit, registry.get(name)!.evaluate(h, { suit })]));
    const keycards = Object.fromEntries([...SUITS, 'NT'].map(trump => [trump, registry.get('keycards')!.evaluate(h, { trump })]));
    const lengths = h.lengths();
    const sorted = [...lengths].sort((a, b) => b - a);
    const balanced = (sorted[0] === 4 && sorted[1] === 3 && sorted[2] === 3 && sorted[3] === 3)
      || (sorted[0] === 4 && sorted[1] === 4 && sorted[2] === 3 && sorted[3] === 2)
      || (sorted[0] === 5 && sorted[1] === 3 && sorted[2] === 3 && sorted[3] === 2) ? 1 : 0;
    return [seat, { ...deal[seat], ...values, shape: lengths, balanced, stoppers: bySuit('stoppers'), suitHcp: bySuit('suitHcp'), hcpBySuit: bySuit('hcp'), top3BySuit: bySuit('top3'), controlsBySuit: bySuit('controls'), qpBySuit: bySuit('qp'), losersBySuit: bySuit('losers'), newltcBySuit: bySuit('newltc'), ptBySuit: bySuit('pt'), keycards }];
  })) };
}

// Only JSON crosses this boundary. No host functions, Node modules or browser
// objects are installed in the guest. Each batch owns and disposes its runtime.
async function sandbox(source: string, seed: string) {
  if (source.length > 32768) throw new Error('脚本过长');
  const [{ newQuickJSWASMModuleFromVariant }, { default: variant }] = await Promise.all([
    import('quickjs-emscripten-core'), import('@jitl/quickjs-singlefile-browser-release-sync'),
  ]);
  const module = await newQuickJSWASMModuleFromVariant(variant);
  const vm = module.newContext();
  vm.runtime.setMemoryLimit(8 * 1024 * 1024);
  vm.runtime.setMaxStackSize(256 * 1024);
  let deadline = 0;
  vm.runtime.setInterruptHandler(() => performance.now() > deadline);
  function run(code: string) {
    deadline = performance.now() + 100;
    const result = vm.evalCode(code);
    if (result.error) {
      result.error.dispose();
      throw new Error('发牌脚本执行失败：请检查语法、返回值和执行时间（每次限 100ms）');
    }
    try {
      if (vm.typeof(result.value) !== 'string') throw new Error('脚本结果无法序列化');
      return JSON.parse(vm.getString(result.value)) as unknown;
    } finally {
      result.value.dispose();
    }
  }
  try {
    run(`"use strict";
      globalThis.Date = undefined;
      let rngState = ${Math.floor(createRng(seed).next() * 2 ** 32)};
      Math.random = () => ((rngState = (Math.imul(1664525, rngState) + 1013904223) >>> 0) / 4294967296);
      const state = {};
      globalThis.state = state;
      const hooks = (${source});
      if (typeof hooks.accept !== "function") throw Error();
      function sync(x) { if (x?.then) throw Error(); return x; }
      sync(hooks.initial?.());
      "null"`);
    return {
      accept(data: ReturnType<typeof describeDeal>) {
        const ok = run(`globalThis.d = ${JSON.stringify(data)}; JSON.stringify(hooks.accept(d) ?? null)`);
        if (typeof ok !== 'boolean') throw new Error('accept 必须返回布尔值');
        return ok;
      },
      record: () => run('sync(hooks.do?.(d)); "null"'),
      finish: (n: number) => run(`JSON.stringify(sync(hooks.final?.(${n})) ?? null)`),
      dispose: () => vm.dispose(),
    };
  } catch (error) {
    vm.dispose();
    throw error;
  }
}

export async function runDeals(input: DealSpec, options: Options = {}) {
  const { advanced, ...spec } = validateDealSpec(input);
  const { count = 1, dd = advanced?.dd, solve, signal } = options;
  if (!Number.isInteger(count) || count < 1 || count > 100000) throw new Error('发牌数量须为 1..100000');
  const source = options.script ?? advanced?.script;
  const wantsSolve = Boolean(dd) || /ddAllTricks|ddScore|\bdd\b|\bpar\b/.test(source ?? '');
  if (wantsSolve && !solve) throw new Error('双明手求解器不可用');
  if (dd && (!Number.isInteger(dd.min) || dd.min < 0 || dd.min > 13)) throw new Error('墩数须为 0..13');
  const results: DealResult[] = [];
  const limit = spec.maxAttempts!;
  const script = source !== undefined ? await sandbox(source, String(spec.seed)) : null;
  try {
    for (let i = 0; i < count; i++) {
      const seed = i === 0 ? String(spec.seed) : `${spec.seed}#${i}`;
      const rng = createRng(seed);
      let attempts = 0;
      while (attempts < limit) {
        signal?.throwIfAborted();
        const offset = attempts;
        const budget = Math.min(limit - attempts, 512);
        let candidate: DealResult;
        try {
          candidate = dealConstrained({ ...spec, seed, maxAttempts: budget }, {
            rng: offset === 0 ? rng : rng.fork(String(offset)),
          });
        } catch (error) {
          if (!(error instanceof DealUnsatisfiableError) || error.attempts === 0) throw error;
          attempts += error.attempts;
          if (attempts >= limit) throw new DealUnsatisfiableError(seed, attempts, error.hint);
          await new Promise(resolve => setTimeout(resolve, 0));
          continue;
        }
        attempts += candidate.attempts;
        options.onAttempt?.(attempts);
        if (signal && attempts % 64 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        const solved = wantsSolve ? unwrapSolve(await solve!(candidate.deal)) : undefined;
        const tricks = solved?.tricks;
        signal?.throwIfAborted();
        if (dd) {
          const n = tricks?.[dd.denom]?.[dd.seat];
          if (n === undefined || !Number.isInteger(n) || n < 0 || n > 13) throw new Error('双明手求解结果无效');
          if (n < dd.min) continue;
        }
        if (script && source?.includes('ddAllTricks') && !solved?.allTricks) throw new Error('脚本使用了 ddAllTricks，但求解器没有返回首攻逐张墩数');
        if (script && !script.accept(describeDeal(candidate.deal, tricks, spec.vulnerability, solved?.allTricks, solved?.par))) continue;
        script?.record();
        results.push({ ...candidate, attempts });
        break;
      }
      if (results.length <= i) throw new DealUnsatisfiableError(seed, attempts, ['请检查脚本和双明手条件']);
    }
    return { results, summary: script?.finish(count) };
  } finally {
    script?.dispose();
  }
}
