import { describe, expect, it } from 'vitest';
import { CHANGELOG, CURRENT_VERSION } from '@/lib/changelog';

describe('changelog: 更新日志', () => {
  it('当前版本为 v0，包含概括与分组更新条目', () => {
    expect(CURRENT_VERSION).toBe('v0');
    const latest = CHANGELOG[0];
    expect(latest?.version).toBe('v0');
    expect(latest?.summary.length).toBeGreaterThan(20);
    expect(latest?.groups.length).toBeGreaterThanOrEqual(3);
    expect(latest?.groups.every((g) => g.items.length > 0)).toBe(true);
    expect(CHANGELOG.every((e) => e.version && e.date && e.title)).toBe(true);
  });
});
