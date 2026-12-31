import type { Rng } from './types';

/** FNV-1a 32 位字符串散列（确定性、无依赖） */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 确定性随机源：同一 seed 产生同一序列（整数/位运算，跨引擎一致）。
 * fork(label) 不推进父流，种子为父种子串 + NUL + label 的散列。
 */
export function createRng(seed: number | string): Rng {
  const seedString = typeof seed === 'number' ? String(seed) : seed;
  const next = mulberry32(hashString(seedString));
  return {
    next,
    fork(label: string): Rng {
      return createRng(`${seedString}\u0000${label}`);
    },
  };
}

export function uniformInt(rng: Rng, n: number): number {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError('uniformInt: n must be a positive integer');
  return Math.floor(rng.next() * n);
}

/** Fisher–Yates 洗牌（不改入参） */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = uniformInt(rng, i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
