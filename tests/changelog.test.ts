import { describe, expect, it } from 'vitest';
import { CHANGELOG, CURRENT_VERSION } from '@/lib/changelog';

describe('changelog: 更新日志', () => {
  it('当前版本为 v1.3，包含概括与分组更新条目，并保留 v1.2 / v1.1 / v1 / v0 历史', () => {
    expect(CURRENT_VERSION).toBe('v1.3');
    const latest = CHANGELOG[0];
    expect(latest?.version).toBe('v1.3');
    expect(latest?.summary.length).toBeGreaterThan(20);
    expect(latest?.groups.length).toBeGreaterThanOrEqual(3);
    expect(latest?.groups.every((g) => g.items.length > 0)).toBe(true);
    expect(CHANGELOG.map((e) => e.version)).toEqual(['v1.3', 'v1.2', 'v1.1', 'v1', 'v0']);
    expect(CHANGELOG.every((e) => e.version && e.date && e.title)).toBe(true);
  });
});
