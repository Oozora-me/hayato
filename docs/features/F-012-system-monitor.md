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
  - CPU：跨平台读取 `os.cpus()` 累计 ticks 做 120ms 短采样计算瞬时使用率（Linux / macOS / Windows 均生效，不再用负载平均值充当 CPU%），同时展示核数、型号、1/5/15 分钟负载。
  - 内存：Linux 读取 `/proc/meminfo`（MemTotal/MemAvailable/Swap）；macOS 读取 `vm_stat`，把 inactive / speculative 等可回收页计入可用内存，避免 `os.freemem()` 只算空闲页导致误报 99%；其他平台回退 `os.totalmem/freemem`。
  - 磁盘：`fs.statfsSync(process.cwd())` 统计总量/已用/可用。
  - 进程：RSS、JS 堆、运行时长、PID、Node 版本。
  - 数据库：SQLite 主库与 WAL 大小、`data/backups` 备份文件数量与最近文件名。
  - 系统：主机名、平台、系统运行时长。
- 阈值提醒：CPU ≥ 90%、内存 ≥ 85%、Swap ≥ 50%、磁盘 ≥ 85%、1 分钟负载 > 核数×1.5 时顶部红色提醒；正常时显示绿色状态。
- 后台「服务器状态」标签（`AdminSystem`）：卡片 + 进度条展示，支持手动刷新与每 15 秒自动刷新；长文本（如挂载目录路径、CPU 型号）截断并悬浮显示完整值，卡片禁止横向溢出。

## 边界
- 仅管理员可访问；只读采集，不修改系统状态。
- 单进程 Node 内统计；不包含其他进程明细与历史趋势，后续需要可接监控系统。
- 不同平台内存口径不同（Linux MemAvailable / macOS vm_stat 可回收页）；本页展示的是当前运行进程所在机器，本地开发看到的是本机而非线上服务器。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-26 | v1 | 774e820 | 新增服务器状态接口、后台卡片与阈值提醒 | 单测 / E2E |
| 2026-12-26 | v1.1 | 见 releases/v1.1.md | CPU 改跨平台瞬时采样；macOS 内存按 vm_stat 计算可用；修复磁盘卡片长路径溢出 | 单测 / E2E |
