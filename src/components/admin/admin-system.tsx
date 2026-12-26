'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Database, HardDrive, LoaderCircle, MemoryStick, RefreshCw, Server, Timer, TriangleAlert } from 'lucide-react';

interface SystemStatusPayload {
  generatedAt: string;
  host: {
    hostname: string;
    platform: string;
    release: string;
    arch: string;
    uptimeSeconds: number;
    nodeVersion: string;
    pid: number;
  };
  cpu: {
    model: string;
    cores: number;
    usagePercent: number | null;
    loadAvg: [number, number, number];
    sampleMs: number;
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    usedPercent: number;
    swapTotalBytes: number;
    swapUsedBytes: number;
    swapUsedPercent: number | null;
  };
  disk: {
    path: string;
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    usedPercent: number;
  } | null;
  processInfo: {
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
    externalBytes: number;
    uptimeSeconds: number;
  };
  database: {
    path: string;
    fileName: string;
    sizeBytes: number;
    walSizeBytes: number;
    backupCount: number;
    latestBackup: string | null;
  };
  warnings: string[];
}

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function fmtDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分钟`;
  if (m > 0) return `${m} 分钟`;
  return `${sec} 秒`;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);
}

function barColor(percent: number): string {
  if (percent >= 85) return 'bg-danger';
  if (percent >= 70) return 'bg-gold';
  return 'bg-primary';
}

function Meter({ percent, label }: { percent: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between text-[11.5px] text-muted">
        <span>{label}</span>
        <span className="tnum font-semibold text-ink-2">{clamped.toFixed(1)}%</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full rounded-full transition-[width] duration-500 ${barColor(clamped)}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}

export function AdminSystem() {
  const [status, setStatus] = useState<SystemStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/system', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: SystemStatusPayload; error?: string };
      if (!res.ok || !json.ok || !json.status) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      setStatus(json.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!auto) return;
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [auto, load]);

  if (loading && !status) {
    return (
      <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
        <LoaderCircle size={15} className="animate-spin-slow" /> 正在读取服务器资源状态…
      </div>
    );
  }

  if (!status) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">{error ?? '加载失败'}</div>
        <button type="button" onClick={() => void load()} className="btn btn-sm btn-surface">
          <RefreshCw size={13} /> 重试
        </button>
      </div>
    );
  }

  const cpuPercent = status.cpu.usagePercent ?? Math.min(100, (status.cpu.loadAvg[0] / Math.max(status.cpu.cores, 1)) * 100);
  const disk = status.disk;
  const swapPercent = status.memory.swapUsedPercent;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12.5px] text-muted">
          数据采集于 <span className="tnum">{fmtTime(status.generatedAt)}</span>
          {status.cpu.usagePercent === null && '（CPU 瞬时采样不可用，暂按负载估算）'}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-muted">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--primary)]" />
            每 15 秒自动刷新
          </label>
          <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
            {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">{error}</div>}

      {status.warnings.length > 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <div>
            <strong>资源偏紧提醒：</strong>
            {status.warnings.join('；')}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-ink">
          <Activity size={15} className="text-success" /> 当前 CPU、内存、磁盘与负载均处于正常范围。
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <section className="card min-w-0 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Cpu size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-ink">CPU</h3>
              <p className="truncate text-[11.5px] text-muted" title={`${status.cpu.cores} 核 · ${status.cpu.model}`}>{status.cpu.cores} 核 · {status.cpu.model}</p>
            </div>
          </div>
          <Meter percent={cpuPercent} label={status.cpu.usagePercent === null ? '使用率（按负载估算）' : `瞬时使用率（${status.cpu.sampleMs}ms 采样）`} />
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line/70 pt-3 text-[12px]">
            {status.cpu.loadAvg.map((v, i) => (
              <div key={i}>
                <dt className="text-muted">{i + 1} 分钟负载</dt>
                <dd className="mt-0.5 font-display text-[16px] font-bold text-ink tnum">{v.toFixed(2)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="card min-w-0 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <MemoryStick size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-ink">内存</h3>
              <p className="text-[11.5px] text-muted">物理内存与 Swap</p>
            </div>
          </div>
          <Meter percent={status.memory.usedPercent} label="内存占用" />
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line/70 pt-3 text-[12px]">
            <div>
              <div className="text-muted">已用</div>
              <div className="mt-0.5 font-semibold text-ink tnum">{fmtBytes(status.memory.usedBytes)}</div>
            </div>
            <div>
              <div className="text-muted">可用</div>
              <div className="mt-0.5 font-semibold text-ink tnum">{fmtBytes(status.memory.availableBytes)}</div>
            </div>
            <div>
              <div className="text-muted">总量</div>
              <div className="mt-0.5 font-semibold text-ink tnum">{fmtBytes(status.memory.totalBytes)}</div>
            </div>
          </div>
          <div className="mt-3 text-[11.5px] text-muted">
            Swap：{fmtBytes(status.memory.swapUsedBytes)} / {fmtBytes(status.memory.swapTotalBytes)}
            {swapPercent !== null ? ` · ${swapPercent.toFixed(1)}%` : ' · 未启用'}
          </div>
        </section>

        <section className="card min-w-0 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <HardDrive size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-ink">磁盘</h3>
              <p className="truncate text-[11.5px] text-muted" title={disk?.path ?? '运行时目录'}>挂载目录 {disk?.path ?? '运行时目录'}</p>
            </div>
          </div>
          {disk ? (
            <>
              <Meter percent={disk.usedPercent} label="磁盘占用" />
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line/70 pt-3 text-[12px]">
                <div>
                  <div className="text-muted">已用</div>
                  <div className="mt-0.5 font-semibold text-ink tnum">{fmtBytes(disk.usedBytes)}</div>
                </div>
                <div>
                  <div className="text-muted">可用</div>
                  <div className="mt-0.5 font-semibold text-ink tnum">{fmtBytes(disk.availableBytes)}</div>
                </div>
                <div>
                  <div className="text-muted">总量</div>
                  <div className="mt-0.5 font-semibold text-ink tnum">{fmtBytes(disk.totalBytes)}</div>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-3 text-[12px] text-muted">当前运行环境无法读取磁盘信息。</p>
          )}
        </section>

        <section className="card min-w-0 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Server size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-ink">Node 进程</h3>
              <p className="text-[11.5px] text-muted">PID {status.host.pid} · Node {status.host.nodeVersion}</p>
            </div>
          </div>
          <dl className="mt-3 space-y-2 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">常驻内存 RSS</dt>
              <dd className="font-semibold text-ink tnum">{fmtBytes(status.processInfo.rssBytes)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">JS 堆内存</dt>
              <dd className="font-semibold text-ink tnum">{fmtBytes(status.processInfo.heapUsedBytes)} / {fmtBytes(status.processInfo.heapTotalBytes)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">进程运行时长</dt>
              <dd className="font-semibold text-ink tnum">{fmtDuration(status.processInfo.uptimeSeconds)}</dd>
            </div>
          </dl>
        </section>

        <section className="card min-w-0 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Database size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-ink">数据库与备份</h3>
              <p className="text-[11.5px] text-muted truncate">{status.database.fileName}（SQLite）</p>
            </div>
          </div>
          <dl className="mt-3 space-y-2 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">主库大小</dt>
              <dd className="font-semibold text-ink tnum">{fmtBytes(status.database.sizeBytes)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">WAL 日志</dt>
              <dd className="font-semibold text-ink tnum">{fmtBytes(status.database.walSizeBytes)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">备份文件</dt>
              <dd className="truncate font-semibold text-ink tnum" title={status.database.latestBackup ?? ''}>
                {status.database.backupCount} 个{status.database.latestBackup ? ` · 最近 ${status.database.latestBackup}` : ''}
              </dd>
            </div>
          </dl>
        </section>

        <section className="card min-w-0 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Timer size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-ink">系统信息</h3>
              <p className="text-[11.5px] text-muted">{status.host.hostname}</p>
            </div>
          </div>
          <dl className="mt-3 space-y-2 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">平台</dt>
              <dd className="font-semibold text-ink tnum">{status.host.platform} {status.host.release} ({status.host.arch})</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">系统运行时长</dt>
              <dd className="font-semibold text-ink tnum">{fmtDuration(status.host.uptimeSeconds)}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
