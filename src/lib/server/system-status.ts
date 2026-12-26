import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { databasePath } from './db';

export interface SystemStatus {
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

interface CpuTicks {
  total: number;
  idle: number;
}

/** 读取所有核的累计 CPU ticks（跨平台，Linux / macOS / Windows 均可用） */
function readCpuTicks(): CpuTicks | null {
  const cpus = os.cpus();
  if (!cpus.length) return null;
  let total = 0;
  let idle = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
    idle += t.idle;
  }
  return total > 0 ? { total, idle } : null;
}

/** 120ms 短采样计算瞬时 CPU 使用率（不依赖 /proc/stat，macOS 也能反映真实占用） */
async function sampleCpuUsage(sampleMs: number): Promise<number | null> {
  const first = readCpuTicks();
  if (!first) return null;
  await new Promise((resolve) => setTimeout(resolve, sampleMs));
  const second = readCpuTicks();
  if (!second || second.total <= first.total) return null;
  const totalDiff = second.total - first.total;
  const idleDiff = Math.max(0, second.idle - first.idle);
  return Math.min(100, Math.max(0, (1 - idleDiff / totalDiff) * 100));
}

interface MemorySnapshot {
  totalBytes: number;
  availableBytes: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
}

function readProcMemInfo(): MemorySnapshot | null {
  try {
    const text = fs.readFileSync('/proc/meminfo', 'utf8');
    const parse = (key: string): number | null => {
      const m = new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, 'm').exec(text);
      return m ? Number(m[1]) * 1024 : null;
    };
    const total = parse('MemTotal');
    const available = parse('MemAvailable') ?? parse('MemFree');
    if (total === null || available === null) return null;
    const swapTotal = parse('SwapTotal') ?? 0;
    const swapFree = parse('SwapFree') ?? 0;
    return {
      totalBytes: total,
      availableBytes: available,
      swapTotalBytes: swapTotal,
      swapUsedBytes: Math.max(0, swapTotal - swapFree),
    };
  } catch {
    return null;
  }
}

function parseMacSize(text: string, key: string): number | null {
  const m = new RegExp(`${key}\\s*=\\s*([\\d.]+)\\s*([KMGT])?`, 'i').exec(text);
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value)) return null;
  const unit = (m[2] ?? 'B').toUpperCase();
  const factor = unit === 'T' ? 1024 ** 4 : unit === 'G' ? 1024 ** 3 : unit === 'M' ? 1024 ** 2 : unit === 'K' ? 1024 : 1;
  return value * factor;
}

/**
 * macOS 没有 /proc/meminfo：os.freemem() 只统计完全空闲页，
 * 会把可回收的 inactive / speculative 页也算成"已用"，导致误报 99%。
 * 这里用 vm_stat 按 Activity Monitor 的口径把可回收页计入可用内存。
 */
function readDarwinMemory(totalBytes: number): MemorySnapshot | null {
  try {
    const out = execFileSync('vm_stat', { encoding: 'utf8', timeout: 1500 });
    const pageSizeMatch = /page size of (\d+) bytes/.exec(out);
    const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 4096;
    const readPages = (label: string): number => {
      const m = new RegExp(`^${label}:\\s+(\\d+)\\.`, 'm').exec(out);
      return m ? Number(m[1]) : 0;
    };
    const free = readPages('Pages free');
    const inactive = readPages('Pages inactive');
    const speculative = readPages('Pages speculative');
    if (free + inactive + speculative <= 0) return null;
    const availableBytes = Math.min(totalBytes, (free + inactive + speculative) * pageSize);

    let swapTotalBytes = 0;
    let swapUsedBytes = 0;
    try {
      const swap = execFileSync('sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8', timeout: 1500 });
      swapTotalBytes = parseMacSize(swap, 'total') ?? 0;
      swapUsedBytes = parseMacSize(swap, 'used') ?? 0;
    } catch {
      /* 部分环境无权限读取 swapusage，忽略即可 */
    }

    return { totalBytes, availableBytes, swapTotalBytes, swapUsedBytes };
  } catch {
    return null;
  }
}

function readDiskUsage(targetPath: string): SystemStatus['disk'] {
  try {
    const statfs = (fs as typeof fs & { statfsSync?: (p: string) => { bsize: number; blocks: number; bavail: number } }).statfsSync;
    if (typeof statfs !== 'function') return null;
    const s = statfs(targetPath);
    const totalBytes = Number(s.bsize) * Number(s.blocks);
    const availableBytes = Number(s.bsize) * Number(s.bavail);
    const usedBytes = Math.max(0, totalBytes - availableBytes);
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
    return {
      path: targetPath,
      totalBytes,
      usedBytes,
      availableBytes,
      usedPercent: (usedBytes / totalBytes) * 100,
    };
  } catch {
    return null;
  }
}

function fileSizeSafe(filePath: string): number {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

function readDatabaseInfo(): SystemStatus['database'] {
  const full = databasePath();
  const dir = path.dirname(full);
  const backupDir = path.join(dir, 'backups');
  let backupCount = 0;
  let latestBackup: string | null = null;
  try {
    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.endsWith('.db'))
      .map((f) => ({ name: f, mtime: fs.statSync(path.join(backupDir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    backupCount = files.length;
    latestBackup = files[0]?.name ?? null;
  } catch {
    /* 还没有备份目录 */
  }
  return {
    path: full,
    fileName: path.basename(full),
    sizeBytes: fileSizeSafe(full),
    walSizeBytes: fileSizeSafe(`${full}-wal`),
    backupCount,
    latestBackup,
  };
}

function readMemory(): MemorySnapshot {
  const proc = readProcMemInfo();
  if (proc) return proc;
  const totalBytes = os.totalmem();
  if (process.platform === 'darwin') {
    const darwin = readDarwinMemory(totalBytes);
    if (darwin) return darwin;
  }
  return {
    totalBytes,
    availableBytes: Math.min(totalBytes, os.freemem()),
    swapTotalBytes: 0,
    swapUsedBytes: 0,
  };
}

/** 采集当前服务器资源状态（CPU 使用率做 120ms 短采样；Linux 读 /proc，macOS 用 vm_stat） */
export async function getSystemStatus(): Promise<SystemStatus> {
  const cpus = os.cpus();
  const load = os.loadavg();
  const sampleMs = 120;
  const cpuPercent = await sampleCpuUsage(sampleMs);

  const mem = readMemory();
  const totalBytes = mem.totalBytes;
  const availableBytes = Math.max(0, Math.min(totalBytes, mem.availableBytes));
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  const memUsedPercent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0;

  const memory: SystemStatus['memory'] = {
    totalBytes,
    usedBytes,
    availableBytes,
    usedPercent: memUsedPercent,
    swapTotalBytes: mem.swapTotalBytes,
    swapUsedBytes: mem.swapUsedBytes,
    swapUsedPercent: mem.swapTotalBytes > 0 ? (mem.swapUsedBytes / mem.swapTotalBytes) * 100 : null,
  };

  const disk = readDiskUsage(process.cwd());
  const memoryUsage = process.memoryUsage();
  const database = readDatabaseInfo();
  const loadAvg: [number, number, number] = [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0];
  const warnings: string[] = [];
  if (cpuPercent !== null && cpuPercent >= 90) warnings.push(`CPU 使用率偏高（${cpuPercent.toFixed(1)}%）`);
  if (memory.usedPercent >= 85) warnings.push(`内存占用偏高（${memory.usedPercent.toFixed(1)}%）`);
  if (memory.swapUsedPercent !== null && memory.swapUsedPercent >= 50) warnings.push(`Swap 使用率偏高（${memory.swapUsedPercent.toFixed(1)}%）`);
  if (disk && disk.usedPercent >= 85) warnings.push(`磁盘使用率偏高（${disk.usedPercent.toFixed(1)}%）`);
  if (loadAvg[0] > Math.max(cpus.length, 1) * 1.5) warnings.push(`1 分钟负载偏高（${loadAvg[0].toFixed(2)}，${cpus.length} 核）`);

  return {
    generatedAt: new Date().toISOString(),
    host: {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      uptimeSeconds: os.uptime(),
      nodeVersion: process.version,
      pid: process.pid,
    },
    cpu: {
      model: cpus[0]?.model?.trim() || 'CPU',
      cores: cpus.length,
      usagePercent: cpuPercent,
      loadAvg,
      sampleMs,
    },
    memory,
    disk,
    processInfo: {
      rssBytes: memoryUsage.rss,
      heapUsedBytes: memoryUsage.heapUsed,
      heapTotalBytes: memoryUsage.heapTotal,
      externalBytes: memoryUsage.external,
      uptimeSeconds: process.uptime(),
    },
    database,
    warnings,
  };
}
