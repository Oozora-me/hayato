'use client';

import type { DdResult } from '@/lib/core/types';

const STORAGE_KEY = 'hayato.dd.cache.v2';
/** 旧版 key 保留读取兼容，首次成功迁移到新 key 后移除 */
const LEGACY_STORAGE_KEY = 'bridgedeck.dd.cache.v2';
const MAX_ENTRIES = 4000;

type CacheMap = Record<string, DdResult>;

interface Snapshot {
  map: CacheMap;
  version: number;
}

let loaded = false;
let map: CacheMap = {};
let snapshot: Snapshot = { map, version: 0 };
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const EMPTY_SNAPSHOT: Snapshot = { map: {}, version: -1 };

function isValidResult(value: unknown): value is DdResult {
  if (!value || typeof value !== 'object') return false;
  const v = value as DdResult;
  return Array.isArray(v.table) && v.table.length >= 5 && v.table.every((row) => Array.isArray(row) && row.length >= 4);
}

function ensureLoaded(): void {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    let raw = window.localStorage.getItem(STORAGE_KEY);
    let fromLegacy = false;
    if (!raw) {
      raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      fromLegacy = Boolean(raw);
    }
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const valid: CacheMap = {};
    let count = 0;
    for (const [key, value] of Object.entries(parsed)) {
      if (isValidResult(value)) {
        valid[key] = value;
        count += 1;
      }
    }
    if (count > 0) {
      map = valid;
      snapshot = { map, version: snapshot.version + 1 };
      if (fromLegacy) {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
          window.localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch {
          // 新 key 写入失败时保留旧 key，下次再试
        }
      }
    }
  } catch {
    // 本地缓存损坏时忽略，重新开始累积
  }
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const keys = Object.keys(map);
      if (keys.length > MAX_ENTRIES) {
        const trimmed: CacheMap = {};
        for (const key of keys.slice(keys.length - MAX_ENTRIES)) trimmed[key] = map[key]!;
        map = trimmed;
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // 超出存储配额时放弃持久化，仅保留内存缓存
    }
  }, 250);
}

function emit(): void {
  snapshot = { map, version: snapshot.version + 1 };
  for (const listener of listeners) listener();
  schedulePersist();
}

export function subscribeDdCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDdCacheSnapshot(): Snapshot {
  ensureLoaded();
  return snapshot;
}

export function getDdCacheServerSnapshot(): Snapshot {
  return EMPTY_SNAPSHOT;
}

export function getCachedDd(key: string | null | undefined): DdResult | undefined {
  if (!key) return undefined;
  ensureLoaded();
  return map[key];
}

export function putCachedDd(key: string, result: DdResult): void {
  ensureLoaded();
  const existing = map[key];
  if (existing) return;
  map = { ...map, [key]: result };
  emit();
}

export function clearDdCache(): void {
  ensureLoaded();
  map = {};
  emit();
}
