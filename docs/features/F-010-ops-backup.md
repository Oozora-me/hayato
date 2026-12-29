---
id: F-010
title: 数据存储、备份与部署运维
status: released
introduced: v0
last_updated: 2026-12-26
code:
  - src/lib/server/db.ts
  - scripts/backup-db.mjs
  - scripts/smoke.mjs
  - scripts/seed.ts
  - scripts/fetch-seed.ts
  - tests-e2e/helpers.mjs
tests:
  - tests/spaces.test.ts
  - tests-e2e/*.test.mjs
related_decisions:
  - ADR-0001
---

# F-010 数据存储、备份与部署运维

## 背景与问题
内容全部存在本地 SQLite，需要保证任何迭代都不丢数据、升级可回滚，并能在单机上快速验证发布。

## 目标与非目标
- 目标：SQLite WAL + 增量迁移；`npm run backup` 一致性快照；种子首次自动导入；本地冒烟、单测、E2E 与线上冒烟流程；生产部署/重启。
- 非目标：未做自动异地同步、监控告警、蓝绿部署、多实例（2026-12-28 已为 prod 配置每日本地自动备份 cron）。

## 实现说明
- **存储**：`getDb()` 首次连接执行 SCHEMA、`ensureColumn`、索引、默认空间、旧数据回填；`DATABASE_PATH` 可覆盖；HMR 复用全局连接，测试用 `resetDbCache`。
- **种子**：`ensureSeeded()` 在数据为空时从 `seed/` 导入（manifest + PBN）；`npm run seed` 可重建（`-- --force` 清空）；`fetch:seed` 抓取公开赛档案。
- **备份**：`scripts/backup-db.mjs` 用 `VACUUM INTO` 输出 `data/backups/bridge-YYYYMMDDHHMMSS.db`、生成后 `chmod 600`（备份含手机号与密码哈希等敏感信息）并打印 collections/boards/rounds/stages 数量；`.gitignore` 排除 backups。数据目录与 `data/backups` 收紧为 `700`、数据库与备份文件 `600`（owner `www`）。生产 prod 已通过 root crontab 配置每日 04:20 以 `runuser -u www` 执行备份（日志 `/www/wwwlogs/hayato-backup.log`）；重要发布前仍须额外手动备份并下载一份到本地异地留存。
- **验证**：`npm test`（Vitest 100 例）；`npm run e2e`（Playwright 浏览器回归，默认 12 通过 1 跳过，`E2E_LIVE_AI=1` 额外测真实 DeepSeek）；`npm run smoke`（17 项，`SMOKE_BASE_URL` 可指线上）。
- **部署**：见 `operations/deployment.md`。

## 边界与错误处理
- 迁移只做加法，禁止删表/重建既有表；写入失败由 SQLite 事务/约束保护；备份失败不覆盖旧备份。
- 已知：重新 build 后旧 hashed chunks 被删，缓存的旧 HTML 可能请求 404（微信常见）。后续可在部署时保留上一版 `.next/static`。

## 验收标准
- 升级前后牌集/轮次/牌局数量核对一致；备份文件可打开（`PRAGMA integrity_check`）；线上冒烟 20/20、E2E 通过；服务重启后数据完整；备份文件权限为 `600`。

## 测试与验证
本地单测 100/100；本地 E2E 12 passed/1 skipped；线上冒烟 17/17；线上 `site.test.mjs` 5/5；备份记录（2026-12-25 多次）。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | 86a1642 | SQLite schema、种子、基础脚本 | 单测 |
| 2026-12-24 | v0 | 40e6806 / a89e04f | E2E 套件、冒烟扩展 | E2E |
| 2026-12-25 | v0 | c1feca4 | 空间迁移、备份脚本、线上冒烟 | 全量 |
| 2026-12-28 | v1.2 | 1fa0df9 | 生产配置每日 04:20 自动本地备份（www 用户）；备份脚本输出 chmod 600；prod/stg data 与备份目录收紧为 700/600；发布前备份下载本地校验 | cron 试跑/权限核对/备份完整性 |
