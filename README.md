# Hayato · 桥牌牌谱工作台

把一份 PBN 文件，变成一副看得清、讲得透的牌。

线上地址：`https://hayato.oozora.top`（旧域名 `bridge.oozora.top` 已 301 跳转到新域名）。

Hayato（命名来自《家庭教师》狱寺隼人）是一个面向**桥牌复盘与教学**的 Web 工作台：解析与编辑 PBN、浏览器内双明手（Double Dummy）分析、专业赛事牌谱存档，以及适合投屏演示的大屏模式。第一版以 PBN 为核心，架构上为后续迭代（分享、用户体系、更多数据源）留好了位置。

## 功能一览

| 模块 | 说明 |
| --- | --- |
| PBN 解析 / 序列化 | 自研 PBN 2.1 解析器：标签、Auction / Play 段、`=n=` 注释、`[Note]`、NAG（`$n`）、`!?` 后缀、`^I/^R` 违规、`{内联注释}`、`;` 行注释、`-` 占位、`*` 结束符；缺省 Dealer / Vulnerable 按 16 副循环推导 |
| 牌局工作台 | 牌桌 + 右侧面板（双明手 / 叫牌 / 打牌 / 概览）；上一副 / 下一副、同副开室·闭室版本切换、牌桌切换、复制 / 下载 PBN |
| 逐张打牌演示 | 空格下一张、Shift+空格上一张、进度滑块；牌桌中央实时叠加当前墩 |
| 投屏演示模式 | 一键进入全屏投屏，双栏大牌桌 + 讲解面板；`←` `→` 跨牌局连续演示，`Esc` 退出；URL 带 `?present=1` 可刷新 / 分享；牌桌右下角可按座位遮挡手牌（工作台与投屏通用，演示时隐藏指定玩家的牌） |
| 双明手分析 | `bridge-dds`（WASM）在浏览器 Worker 中运行，生成 4×5 定约表、Par、最佳定约与实战对比，结果缓存在 `localStorage`；点任意墩数格子可按该定约（由墩数推导阶数，如 13 墩 → 7NT、庄家=列、首攻=庄家左手）直接开始出牌分析，无需先录叫牌 |
| 牌局编辑器 | 可视化编辑牌型（逐张点选 / 粘贴 Deal / 随机发牌）与叫牌（叫牌卡，自动校验合法性）；原始打牌记录与标签保持只读（在概览中查看），编辑叫牌会自动清理冲突的 Contract / Declarer 标签与失效首攻设置 |
| AI 牌局助教 | 可选智谱 GLM 免费模型（`glm-4.7-flash` / `glm-4-flash-250414`）或 DeepSeek（`deepseek-flash`，默认关闭深度思考避免思考耗尽正文 token），附带当前牌局 PBN 与双明手结果；聊天记录按牌局保留在工作台层，切换标签不丢；主模型余额不足/鉴权失败/限流时自动切换当前等级可用且已配置的备用模型；按账号等级每日限量（游客 10 句、普通 30 句、充值/创始 150 句，普通用户 DeepSeek 默认关闭、后台可开启），接口层校验模型权限，Key 仅存服务端环境变量 |
| 本地牌库 | `/library` 拖入 / 粘贴任意 PBN，直接在浏览器 IndexedDB 中浏览、编辑、投屏、打标签，无需登录、不上传服务器；登录后先选有上传权限的空间（主空间优先），再选目标牌集上传云端（普通用户为各空间个人牌集；空间编辑者/管理员仅可选公开且开启「允许本地牌库上传到此牌集」的非个人牌集） |
| 牌例标签 | 牌局「概览」可手动打标（无将后续进程、单套牌叫牌、多套牌叫牌、坐庄、首攻、防守），按所属牌集的编辑权限（管理员 / 空间 owner·editor / 个人牌集本人）校验；本地牌局标签存浏览器；`board_tags.source` 预留后续 AI 自动打标 |
| 空间与牌集 | 空间 → 牌集 两级组织；内置三个默认公开空间：专业赛事空间、Oozora空间、合工之家空间（合肥工人文化宫）；默认仅合工之家开放注册与允许上传。后台「空间管理」可配置公开/开放注册/允许上传开关与成员角色（owner/editor/viewer），并展示每个空间的关联牌集（「允许上传」为空间总开关，关闭后空间内所有牌集均不可上传） |
| 用户与审核 | 用户名 + 手机号 + 密码 + 图形验证码注册；新账号默认待审核（只读），管理员审核通过后自动创建个人牌集并可上传；个人中心可改名/改密/切换牌集公开或私密；后台「用户管理」可审核、禁用、重置密码、调整角色，并设置用户等级（普通 / 充值）与「创始版」标识；充值 / 创始版与管理员享更高 AI 额度与 DeepSeek 模型；顶栏管理入口仅管理员登录后显示 |
| 赞赏与赞赏墙 | 赞赏弹窗保留爱发电并新增微信转账收款码（仅展示收款码，不收集转账记录）；首页底部弱化展示赞赏墙（头像、名称、徽章、留言）；后台「赞赏墙」可新增/编辑/隐藏/排序与上传头像（存 `data/uploads/supporters/`） |
| 服务器状态 | 管理后台「服务器状态」实时查看 CPU/内存/磁盘/负载、Node 进程内存、SQLite 与备份文件大小及资源阈值提醒 |
| 赛事存档 | 内置 2026 USBC 公开组 / 混合组真实存档（72 份 PBN、8460 条记录）；按 空间 → 牌集 → 阶段 → 轮次 → 牌桌 浏览，开闭室对照并计算 IMP |
| 管理后台 | 管理员账号登录（`/admin` 管理员密码应急入口会以内置管理员身份登录）；空间 / 用户 / 牌集 / 阶段 / 轮次 / 牌局管理；牌集弹窗编辑；批量导入 PBN；导出 API；反馈查看；访问统计看板；赞赏墙管理；「AI 与额度」（API Key 脱敏状态、各档每日额度、今日用量）；服务器状态 |
| 更新日志 | 内置 `src/lib/changelog.ts`（当前版本 `v1.2`），新版本首次访问自动弹出更新弹窗；页脚可随时重新打开；已读版本记在 localStorage |
| 访问统计 | 站点页面自动上报访问（`/admin`、`/api` 除外），按 IP+UA+日期哈希生成每日匿名访客 ID，不保存原始 IP/UA；已登录用户按服务端会话记录账号，后台可查看登录用户活跃度（浏览量/活跃天数/最近活跃/常访问页面） |
| 导出 | `/api/export?board=<id>`、`?round=<id>`、`?collection=<slug>` 导出标准 PBN |
| 主题与响应式 | 纸感浅色 + 墨绿深色双主题；桌面 / 移动端自适应；禁用文本自动缩放，并在手机/微信最小字号放大时自动切换牌桌自适应高度布局，保证 52 张牌完整可见 |

## 文档与迭代记录

系统架构、功能说明、版本发布、架构决策（ADR）、部署运维与问题复盘统一维护在 [`docs/`](docs/README.md)。每次功能迭代、数据库变化、发布与线上问题都需按 `docs/README.md` 的流程同步更新文档。

## 快速开始

要求 **Node.js ≥ 22**（使用内置 `node:sqlite`）。

```bash
npm install
npm run dev          # http://127.0.0.1:3100
```

首次访问会自动从 `seed/` 导入内置赛事存档（若 `data/bridge.db` 不存在或为空），无需手动初始化。

- 管理后台：`/admin`，内置管理员账号 `admin` 或管理员密码应急登录（默认密码 `bridge-admin`，请通过 `ADMIN_PASSWORD` 修改）
- 本地牌库：`/library`，不需要登录

常用脚本：

```bash
npm run dev          # 开发（Turbopack，127.0.0.1:3100）
npm run build        # 生产构建
npm run start        # 生产启动（0.0.0.0:3100）
npm test             # 单元测试（vitest，PBN / 计分 / DDS / 导入等）
npm run typecheck    # TypeScript 类型检查
npm run seed         # 从 seed/manifest.json 重建数据库（加 -- --force 清空后重建）
npm run fetch:seed   # 重新抓取 USBF 公开 PBN 到 seed/
npm run smoke        # 冒烟测试（默认为 http://127.0.0.1:3100，可用 SMOKE_BASE_URL 指向 stg/线上）
npm run e2e          # 浏览器 E2E（需本地 dev 运行；E2E_BASE_URL 可指向 stg；E2E_ALLOW_REGISTER=1 才创建账号测试注册审核）
npm run backup       # VACUUM INTO 备份数据库到 data/backups/
npm run e2e          # 浏览器 E2E 回归（默认 http://127.0.0.1:3100，需本地 dev 在运行；E2E_BASE_URL 可指向线上；E2E_LIVE_AI=1 额外测真实 DeepSeek）
npm run backup       # SQLite VACUUM INTO 一致性快照到 data/backups/bridge-YYYYMMDDHHMMSS.db
npm run tour:record  # 重新录制首页「使用视频」（需本地 dev 正在运行）
```

### 上线前验证与线上冒烟

```bash
npm run typecheck && npm test        # 本地静态检查与单元测试
npm run backup                       # 变更数据结构前先备份（线上同样先执行）
SMOKE_BASE_URL=https://hayato.oozora.top node scripts/smoke.mjs   # 部署后线上基准验证
```

### 数据保留与存储升级约定

- 所有数据库变更只做**增量迁移**（`CREATE TABLE IF NOT EXISTS` / `ensureColumn` / 回填 `WHERE ... IS NULL`），不删除、不重建既有表；升级前用 `npm run backup` 生成一致性快照。
- 当前数据模型：`spaces → collections → stages → rounds → boards` + `users / sessions / space_members / supporters / ai_usage / tags / board_tags / settings / feedback / page_views / schema_migrations`。数据库变更只通过 `db/migrations/*.sql` 版本化迁移；未来迁移到 PostgreSQL 等存储时保持主键与关系，只需迁移数据访问层。
- 预发布环境 `https://hayato-stg.oozora.top` 使用独立目录与独立数据库；发布流程为功能分支 → stg 验证（smoke + 完整 E2E）→ 合并 main → 备份生产后部署 prod。部署前备份 `data/bridge.db` 到 `data/backups/`，部署后核对牌集 / 轮次 / 牌局数量与升级前一致。详细约定见 `AGENTS.md` 与 `docs/operations/deployment.md`。

`scripts/smoke.mjs` 会检查首页（含教程视频引用）、赛事列表 / 详情、逐级发现并访问轮次与牌局工作台、本地牌库、管理后台、私密牌集非 5xx、教程视频静态资源和埋点接口；任何一项失败会以退出码 1 结束。

### 更新引导视频

首页「使用视频」弹窗播放 `public/tutorial/hayato-tour.mp4`。功能或 UI 变更后重新录制：

1. 启动本地 dev（`npm run dev`）
2. `npm run tour:record` —— 用 Playwright 自动走一遍核心流程录屏，`ffmpeg` 转码到 `public/tutorial/hayato-tour.mp4`，生成封面 `hayato-tour-poster.jpg` 与 `manifest.json`
3. 提交 `public/tutorial/` 的变更并部署

`manifest.json` 会带上视频内容哈希版本号，前端弹窗读取它来拼接 `?v=...`，无需改代码即可让浏览器 / nginx 缓存失效。录制脚本在 `scripts/record-tutorial.cjs`（依赖 `playwright-core`；可通过 `PLAYWRIGHT_CHROME`、`PLAYWRIGHT_MODULE_DIR`、`TUTORIAL_BASE_URL` 指定环境）和 `scripts/record-tutorial.sh`，解说文案与操作步骤都可在 `.cjs` 中修改。

## 环境变量

复制 `.env.example` 为 `.env`（或直接在部署平台注入）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | `bridge-admin` | 管理后台密码，**上线前必须修改** |
| `DATABASE_PATH` | `./data/bridge.db` | SQLite 数据文件位置 |
| `COOKIE_SECURE` | `0` | HTTPS 部署时设为 `1`，登录 Cookie 仅走 HTTPS |
| `SEED_DIR` | `./seed` | 内置种子数据目录 |
| `ZHIPU_CHAT_API_KEY` | 无 | 智谱 GLM 免费文本模型（AI 对话） |
| `ZHIPU_VISION_API_KEY` | 无 | 智谱 GLM 免费视觉模型（截图识别） |
| `DEEPSEEK_CHAT_NORMAL_API_KEY` | 无 | DeepSeek AI 对话（普通用户，后台开启后使用） |
| `DEEPSEEK_CHAT_VIP_API_KEY` | 无 | DeepSeek AI 对话（充值 / 创始版 / 管理员） |
| `DEEPSEEK_VISION_NORMAL_API_KEY` | 无 | DeepSeek 截图识别（普通用户，后台开启后使用） |
| `DEEPSEEK_VISION_VIP_API_KEY` | 无 | DeepSeek 截图识别（充值 / 创始版 / 管理员） |

> 以上 AI Key 只写在服务器 `.env` / 本地 `.env.local`，禁止提交仓库；旧变量 `ZHIPU_API_KEY` / `DEEPSEEK_API_KEY` 仅作兜底。每日额度与普通用户 DeepSeek 开关在后台「AI 与额度」维护，当前默认值见 `docs/features/F-013-ai-quota-keys.md`。

## 目录结构

```
src/
  app/
    (site)/                页面：首页、赛事、轮次、牌局工作台、牌谱工作台、管理后台
    api/                   admin（登录 / 牌集 / 牌局 / 导入 / 轮次 / 阶段）、export
  components/
    board/                 BridgeTable、棋盘面板、编辑器、投屏模式、工作台状态机
    admin/                 登录、控制台、导入、牌局管理
    library/               本地牌库与本地牌集工作台
  lib/
    core/                  纯函数领域层：pbn、serialize、cards、auction、board、scoring、meta、dd（可单测）
    server/                SQLite 访问、查询、导入器、认证、导出
    client/                双明手 Worker 客户端与缓存、本地 IndexedDB 存储
  workers/dd.worker.ts     bridge-dds WASM 求解 Worker（串行队列）
seed/                      内置赛事存档（manifest.json + 原始 PBN）
scripts/                   seed / fetch-seed 维护脚本
tests/                     单元测试
tests-e2e/                 浏览器 E2E 测试（Playwright）
data/                      SQLite 数据文件（已 gitignore）
```

分层原则：`lib/core` 不依赖浏览器 / Node / 数据库，前端与服务端共用；数据模型为 `spaces → collections → stages → rounds → boards`，同轮次同 `table_no` 的开室 / 闭室记录归为同一副牌的多个变体。

## PBN 支持范围

- 标签：全部标准信息标签 + `Note`、扩展标签按原样保留
- `Auction`：`Pass` / `X` / `XX` / `1C`–`7N`，起始方位取自 `[Auction "N"]`
- `Play`：逐张出牌，支持 `-` 占位（一家已无牌可跟 / 垫牌省略），按 `[Play "E"]` 确定首攻
- 注释：`=n=` 段落绑定、`{...}` 内联注释、`!` `?` `!!` `??` `!?` `?!` 后缀、`$n` NAG、`^I/^R` 违规标记
- 多副牌文件：按 `[Event ...]` 记录边界解析为多副牌，可直接整包导入

## 双明手说明

- 使用 [`bridge-dds`](https://www.npmjs.com/package/bridge-dds)（Emscripten 编译的 DDS）在 Web Worker 中求解，每副牌首次约 1–3 秒，之后命中缓存
- 缓存键包含定约/四手牌，保存在 `localStorage`（`hayato.dd.cache.v2`，最多 4000 条，LRU 淘汰）
- 结果包含：4×5 定约表（NS 视角可赢墩数）、Par 定约与分数、当前定约双明手结果 vs 实战结果对比

## 部署到阿里云（ECS 单机）

推荐 **ECS + Node 22 + Nginx 反向代理 + HTTPS**，数据落在本地磁盘（SQLite），单机足够支撑团队 / 教学使用。

1. 安装 Node.js 22（nvm 或 NodeSource），拉取代码并 `npm ci && npm run build`
2. 配置进程守护（PM2 或 systemd），启动 `npm run start`（监听 `0.0.0.0:3100`）；生产环境变量写入 `.env`：

   ```bash
   NODE_ENV=production
   ADMIN_PASSWORD=<强密码>
   COOKIE_SECURE=1
   DATABASE_PATH=/var/lib/hayato/bridge.db
   ```

3. Nginx 反代 `127.0.0.1:3100`，申请证书开启 HTTPS；建议把 `client_max_body_size` 调到 64m（导入大 PBN 包）
4. 数据备份：定时备份 `data/bridge.db`（WAL 模式下可用 `sqlite3 bridge.db ".backup ..."` 或直接拷贝 `.db` + `-wal` + `-shm`）

也可以用 Docker（仓库自带 `Dockerfile`）：

```bash
docker build -t hayato .
docker run -d --name hayato -p 3100:3100 \
  -v hayato-data:/app/data \
  -e ADMIN_PASSWORD=your-password -e COOKIE_SECURE=1 \
  hayato
```

若后续需要多实例 / 更高并发，可把 SQLite 换成阿里云 RDS（MySQL / PostgreSQL）：数据访问集中在 `src/lib/server/*`，替换存储层即可，页面与 API 路由无需改动；静态资源与大 PBN 文件可接 OSS / CDN。

## 设计取舍与后续方向

- **解析 / 计分 / 双明手全部在浏览器运行**：部署轻、离线可用；双明手结果本地缓存，重复查看零延迟
- **本地牌库与服务端牌集分离**：个人练习和共享内容互不干扰，后台导入的内容才进入赛事存档
- **后续可扩展点**：牌局分享链接与只读视图、多用户与权限、叫牌卡 / 体系讲解、对比两桌叫牌与打牌路径、DDS 批量预计算任务、对象存储与 CDN 托管大文件
