import { describe, expect, it } from 'vitest';
import { getSystemStatus } from '@/lib/server/system-status';

describe('system-status: 服务器资源状态采集', () => {
  it('返回合理的 CPU 瞬时使用率与内存占用（不依赖 /proc，macOS 不应把缓存算成 99% 已用）', async () => {
    const status = await getSystemStatus();
    expect(status.cpu.cores).toBeGreaterThan(0);
    expect(status.cpu.usagePercent).not.toBeNull();
    expect(status.cpu.usagePercent!).toBeGreaterThanOrEqual(0);
    expect(status.cpu.usagePercent!).toBeLessThanOrEqual(100);
    expect(status.memory.totalBytes).toBeGreaterThan(0);
    expect(status.memory.availableBytes).toBeGreaterThan(0);
    expect(status.memory.availableBytes).toBeLessThanOrEqual(status.memory.totalBytes);
    expect(status.memory.usedPercent).toBeGreaterThanOrEqual(0);
    expect(status.memory.usedPercent).toBeLessThanOrEqual(100);
    expect(status.memory.usedBytes + status.memory.availableBytes).toBe(status.memory.totalBytes);
    expect(Array.isArray(status.warnings)).toBe(true);
  });
});
