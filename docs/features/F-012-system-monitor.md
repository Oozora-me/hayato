---
id: F-012
title: 管理后台服务器资源状态
status: released
introduced: v1
last_updated: 2026-12-26
code:
  - src/lib/server/system-status.ts
  - src/app/api/admin/system/route.ts
  - src/components/admin/admin-system.tsx
tests:
  - tests-e2e/auth.test.mjs
related_decisions:
  - ADR-0001
---

# F-012 管理后台服务器资源状态

## 背景
线上为单台 ECS（2 vCPU / 1.8GB 内存 / 40GB 磁盘）承载 Next.js + SQLite，需要通过管理后台直观看到 CPU、内存、磁盘与进程占用，提前发现资源紧张。

## 实现
- 接口：`GET /api/admin/system`（仅管理员，`no-store`），采集模块 `src/lib/server/system-status.ts`：
  - CPU：`/proc/stat` 120ms 短采样计算瞬时使用率（非 Linux 平台降级为 `os.loadavg` 估算）、核数、型号、1/5/15 分钟负载。
  - 内存：`/proc/meminfo`（MemTotal/MemAvailable/Swap），非 Linux 回退 `os.totalmem/freemem`。
  - 磁盘：`fs.statfsSync(process.cwd())` 统计总量/已用/可用。
  - 进程：RSS、JS 堆、运行时长、PID、Node 版本。
  - 数据库：SQLite 主库与 WAL 大小、`data/backups` 备份文件数量与最近文件名。
  - 系统：主机名、平台、系统运行时长。
- 阈值提醒：CPU ≥ 90%、内存 ≥ 85%、Swap ≥ 50%、磁盘 ≥ 85%、1 分钟负载 > 核数×1.5 时顶部红色提醒；正常时显示绿色状态。
- 后台「服务器状态」标签（`AdminSystem`）：卡片 + 进度条展示，支持手动刷新与每 15 秒自动刷新。

## 边界
- 仅管理员可访问；只读采集，不修改系统状态。
- 单进程 Node 内统计；不包含其他进程明细与历史趋势，后续需要可接监控系统。
