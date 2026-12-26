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

function readProcStat(): { total: number; idle: number } | null {
  try {
    const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0] ?? '';
    if (!line.startsWith('cpu ')) return null;
    const nums = line.trim().split(/\s+/).slice(1).map(Number);
    if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null;
    const idle = (nums[3] ?? 0) + (nums[4] ?? 0);
    const total = nums.reduce((sum, n) => sum + n, 0);
    return { total, idle };
  } catch {
    return null;
  }
}

function readMemInfo(): { totalBytes: number; availableBytes: number; swapTotalBytes: number; swapUsedBytes: number } | null {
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
    return { totalBytes: total, availableBytes: available, swapTotalBytes: swapTotal, swapUsedBytes: Math.max(0, swapTotal - swapFree) };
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

/** 采集当前服务器资源状态（CPU 使用率做 120ms 短采样；Linux 读 /proc，macOS 等平台优雅降级） */
export async function getSystemStatus(): Promise<SystemStatus> {
  const cpus = os.cpus();
  const load = os.loadavg();
  const sampleMs = 120;
  const first = readProcStat();
  let cpuPercent: number | null = null;
  if (first) {
    await new Promise((resolve) => setTimeout(resolve, sampleMs));
    const second = readProcStat();
    if (second && second.total > first.total) {
      const totalDiff = second.total - first.total;
      const idleDiff = Math.max(0, second.idle - first.idle);
      cpuPercent = Math.min(100, Math.max(0, (1 - idleDiff / totalDiff) * 100));
    }
  }

  const procMem = readMemInfo();
  const totalBytes = procMem?.totalBytes ?? os.totalmem();
  const availableBytes = procMem?.availableBytes ?? os.freemem();
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  const memUsedPercent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0;
  const swapTotalBytes = procMem?.swapTotalBytes ?? 0;
  const swapUsedBytes = procMem?.swapUsedBytes ?? 0;

  const memory: SystemStatus['memory'] = {
    totalBytes,
    usedBytes,
    availableBytes,
    usedPercent: memUsedPercent,
    swapTotalBytes,
    swapUsedBytes,
    swapUsedPercent: swapTotalBytes > 0 ? (swapUsedBytes / swapTotalBytes) * 100 : null,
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
