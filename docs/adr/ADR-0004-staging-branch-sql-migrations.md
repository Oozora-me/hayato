# ADR-0004 预发布环境、功能分支与版本化 SQL 迁移

- 状态：accepted
- 日期：2026-12-26
- 关联功能：F-011、F-012；全体迭代流程

## 背景
此前直接在 `main` 提交并部署线上，Schema 变更以 TS `ensureColumn`/SCHEMA 字符串耦合在 `src/lib/server/db.ts` 内；缺少与线上隔离的预发布验证环境，数据库结构变化难以审计与回溯；注册开放后也需要审核缓冲以保护有限服务器与存储资源。

## 决策
1. **预发布环境**：新增 `https://hayato-stg.oozora.top`，独立目录 `/www/wwwroot/hayato-stg`、独立 systemd `hayato-stg`（127.0.0.1:3101）、独立 `.env` 与独立 SQLite 数据库（初始从生产快照拷贝，此后互不影响）；nginx 加 `X-Robots-Tag: noindex`。以后上线必须先部署 stg、通过 smoke + 完整 E2E（含注册审核等写流程）后再发布生产。
2. **分支流程**：需求走 `feat/*`，修复走 `fix/*`，文档/运维走 `docs/*` 或 `chore/*`；禁止直接向 `main` 开发；stg 验证通过后合并 `main` 并部署生产。
3. **版本化 SQL 迁移**：数据库 Schema 与数据迁移只保存在 `db/migrations/v<major>_<seq>_<name>.sql`，由 `src/lib/server/migrations.ts` 顺序执行并在 `schema_migrations` 记录；已发布迁移文件不可修改，只能追加新文件；TS 代码不再包含建表/加列/回填 SQL（运行时必需的管理员账号引导除外，因需用运行时 `ADMIN_PASSWORD` 计算 scrypt 哈希）。
4. **注册审核**：新注册用户 `status=pending`，可登录只读但写操作在服务端全部拒绝；管理员审核通过后 `status=active` 并自动创建个人牌集；通过权限开关（`allow_register` / `allow_member_upload`）与限流控制资源消耗。

## 理由
- stg 与 prod 数据完全隔离，避免测试账号、上传牌局、审核操作污染生产；同时能提前验证旧库升级迁移。
- SQL 迁移文件可评审、可回溯、与代码解耦；避免不同环境出现隐式结构差异。
- 分支 + stg 流程降低直接线上回归风险；注册审核是保护存储/内容质量的最低成本手段。

## 代价与约束
- 每次发布多一次 stg 部署与测试时间；stg 需定期从 prod 刷新快照（不能反向同步）。
- SQL 迁移需手写并在新库、旧库副本上各验证一次；应用启动时自动迁移失败会阻止启动（事务回滚）。
- 管理员需及时处理待审核用户；后续若注册量增大可增加通知或批量操作。

## 重新评估条件
- 上线频率或并发写入显著提高、需要多实例部署时，再评估独立数据库/Redis 与更正式迁移工具。
