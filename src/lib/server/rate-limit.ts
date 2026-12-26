/**
 * 极简内存限流器：按 key 记录时间窗口内的调用次数。
 * 单进程部署（本机 systemd 单实例）足够用；多实例时可换成 Redis。
 */
const buckets = new Map<string, number[]>();

export function hitRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    buckets.set(key, list);
    return true;
  }
  list.push(now);
  buckets.set(key, list);
  // 防止 Map 无限增长
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (v.length === 0 || now - v[v.length - 1]! > windowMs) buckets.delete(k);
    }
  }
  return false;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') ?? '';
  const first = forwarded.split(',')[0]?.trim();
  return first || request.headers.get('x-real-ip')?.trim() || 'local';
}

/** 仅测试用：清空限流计数 */
export function resetRateLimitsForTest(): void {
  buckets.clear();
}
