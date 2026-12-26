import { afterEach, describe, expect, it, vi } from 'vitest';

function makeStorage(seed: Record<string, string>) {
  const store = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    has: (key: string) => store.has(key),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('dd-cache: 旧版缓存键迁移', () => {
  it('首次读取旧 key 后复制到 hayato.dd.cache.v2 并移除旧 key', async () => {
    const validResult = {
      table: Array.from({ length: 5 }, () => [0, 0, 0, 0]),
      par: { contract: 'Pass', declarer: 'N', tricks: 0, score: 0 },
      dd: [],
      made: 0,
    };
    const storage = makeStorage({
      'bridgedeck.dd.cache.v2': JSON.stringify({ 'legacy-key': validResult }),
    });
    vi.stubGlobal('window', { localStorage: storage });
    vi.resetModules();
    const { getCachedDd } = await import('@/lib/client/dd-cache');

    const hit = getCachedDd('legacy-key');
    expect(hit).toBeTruthy();
    expect(storage.has('hayato.dd.cache.v2')).toBe(true);
    expect(storage.has('bridgedeck.dd.cache.v2')).toBe(false);
    expect(JSON.parse(storage.getItem('hayato.dd.cache.v2')!)).toHaveProperty('legacy-key');
  });
});
