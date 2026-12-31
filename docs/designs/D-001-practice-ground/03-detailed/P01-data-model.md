---
id: PD-P01
title: 练习场详细设计 P01 — 数据模型、迁移与存储
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# P01 数据模型、迁移与存储

> 上位：`../02-architecture.md` §2.8（草案）、`../05-release.md` §2.2（迁移注意），`../04-testing.md` §1 E（迁移双路径）。本文是练习场**存储的唯一真源**：`db/migrations/v2_01_practice.sql`、JSON 字段契约、种子、IndexedDB 本地库与容量。

## 1. 原则

- **只新增**：不修改 `v0_*`/`v1_*` 任何既有表结构；新表 + `settings` 新 key + `tags` 新增一行。旧代码回滚不需要改库。
- SQLite 单文件（`DATABASE_PATH`），沿用现有 `getDb()`、`withTransaction`、`nowIso()`；迁移文件按既有执行器顺序执行（`v2_01_practice.sql`）。
- JSON 字段存规范化文本（`JSON.stringify`，键顺序稳定），读取时 zod 校验；**不存函数**。
- 练习记录与体系版本**不可变追加**：记录只由本人删除；体系版本表只增不改。

## 2. 表结构（DDL 草案）

```sql
-- 叫牌体系（最新版本的工作副本；历史版本在 bidding_system_versions）
CREATE TABLE IF NOT EXISTS bidding_systems (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,                 -- /systems/[slug]；删除后改写为 <slug>-deleted-<id> 释放 slug
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- NULL = 预置体系
  is_builtin INTEGER NOT NULL DEFAULT 0,     -- 1 = 预置（仅管理员可改）
  base_system_id INTEGER REFERENCES bidding_systems(id) ON DELETE SET NULL, -- 复制来源
  definition_json TEXT NOT NULL,             -- SystemDoc（L04），最新版本
  is_public INTEGER NOT NULL DEFAULT 0,      -- 公开开关（预置体系恒为 1）
  is_deleted INTEGER NOT NULL DEFAULT 0,     -- 软删除（保留版本以支持历史回放）
  taken_down_at TEXT,                        -- 管理员下架时间（可空；下架即 is_public=0）
  version INTEGER NOT NULL DEFAULT 1,        -- 当前版本号（每次保存 +1）
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bidding_systems_public ON bidding_systems(is_public, is_deleted, updated_at);
CREATE INDEX IF NOT EXISTS idx_bidding_systems_owner ON bidding_systems(owner_user_id, is_deleted);

-- 体系历史版本（每次保存/预置种子写入一份不可变 definition）
CREATE TABLE IF NOT EXISTS bidding_system_versions (
  system_id INTEGER NOT NULL REFERENCES bidding_systems(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL,
  definition_json TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (system_id, version)
);

-- 练习记录（登录用户；游客记录只在本机 IndexedDB）
CREATE TABLE IF NOT EXISTS practice_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,                        -- 'no-opponent' | 'with-opponent'
  user_seat TEXT NOT NULL,                   -- 'N' | 'E' | 'S' | 'W'
  dealer TEXT NOT NULL,
  vulnerability TEXT NOT NULL,               -- 'None' | 'NS' | 'EW' | 'All'
  seed TEXT NOT NULL,
  deal_spec_json TEXT NOT NULL,              -- DealSpec（JSON 部分，不含 accept 函数）
  deal_json TEXT NOT NULL,                   -- 发出来的 Deal
  ns_system_id INTEGER NOT NULL,
  ns_system_version INTEGER NOT NULL,
  ns_overrides_json TEXT NOT NULL DEFAULT '{}',  -- SystemOverrides（config/conventions 本局覆盖）
  ew_system_id INTEGER,                      -- 无对手模式为 NULL
  ew_system_version INTEGER,
  ew_overrides_json TEXT NOT NULL DEFAULT '{}',
  engine_config_json TEXT NOT NULL,          -- 本局生效 EngineConfig 快照
  status TEXT NOT NULL DEFAULT 'auction_ended', -- 'auction_ended' | 'reviewed' | 'played'
  calls_json TEXT NOT NULL DEFAULT '[]',     -- Call[]（按叫牌顺序）
  decisions_json TEXT NOT NULL DEFAULT '[]', -- CallDecision[]（与 calls 一一对应，含 candidates/inference/explain/alert/arbitration/config）
  contract_label TEXT,                       -- 叫牌结束时写入（如 "4♠"、"3NTX"），供列表展示
  dd_json TEXT,                              -- 查看双明手时写入：{ table: DdTable, viewedAt }
  play_json TEXT,                            -- 打牌阶段（L09，当前恒 NULL）
  llm_json TEXT,                             -- LLM 交互记录（L07，关闭时为 NULL）
  saved_board_id INTEGER REFERENCES boards(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (ns_system_id, ns_system_version) REFERENCES bidding_system_versions(system_id, version),
  FOREIGN KEY (ew_system_id, ew_system_version) REFERENCES bidding_system_versions(system_id, version)
);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_user ON practice_sessions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_saved_board ON practice_sessions(saved_board_id);

-- 预置标签（与 src/lib/core/tags.ts 的 DEFAULT_BOARD_TAGS 同步；排序放末尾）
INSERT OR IGNORE INTO tags (slug, name, category, description, sort_order) VALUES
  ('practice', '练习场', '练习', '练习场保存的牌局（自动打标）', 100);
```

**`settings` 新增默认值**（`settings` 表已有，列按现有实现；缺失时由代码常量兜底，迁移一并写入初始值，用 `INSERT OR IGNORE`/存在性判断）：

| key | 缺省值 | 说明 |
| --- | --- | --- |
| `practice_require_login` | `'0'` | 练习场是否要求登录（05-release §1） |
| `practice_access` | `'{"requireLogin":false,"allow":"admins","userIds":[]}'` | 访问白名单（默认仅管理员可用的安全开关） |
| `practice_engine_config` | 不写入（NULL 表示用内置默认） | 管理员可改的 `EngineConfig` 覆盖（L05 §2.4，zod 校验后入库） |
| `practice_llm_enabled` | `'0'` | LLM 可选增强总开关（阶段 2 起用） |

> 说明：`practice_access` 是复合 JSON；`practice_require_login` 保留独立 key 以兼容 05-release 的开关语义——服务端解析时若两者同时存在，**以 `practice_access.requireLogin` 为准并保持同步写入**（迁移初始值一致，均为 false）。

## 3. 与 02 草案的差异及理由

| 02 §2.8 草案 | 本文定稿 | 理由 |
| --- | --- | --- |
| `practice_sessions.ns_system_snapshot_json / ew_system_snapshot_json` | `bidding_system_versions` 表 + session 引用 `(id, version)` | 同一体系版本被多局共用，快照塞进每行重复存储（SystemDoc 可达数百 KB）；版本表仍保证“历史可回放”，且列表/分析可按版本缓存 |
| `conventions_json`（独立列） | 不单列；约定叫与 config 都在 `definition_json` 的 `SystemDoc` 内，本局覆盖在 `*_overrides_json` | 避免同一份开关两处存储漂移（单一真源） |
| `reasoning_json` / `decision_log` | `decisions_json`（`CallDecision[]`，与 `calls_json` 对齐） | 推理链是决策的一部分（L05），一列即可完整重放 |
| `practice_sessions.user_id NULL` | `NOT NULL` | 游客记录只进 IndexedDB，服务端不存匿名行；避免匿名数据治理 |
| 无 `status` / `play_json` | 新增 `status`、`play_json`（预留） | 记录页区分“已看双明手/已打牌”；L09 预留不重复迁移 |
| 无 `bidding_system_versions` | 新增表 | 见上 |
| 无 `is_deleted` / `taken_down_at` | 新增 | 软删除保留历史版本可回放；管理员下架公开体系 |
| `tags` 预置 | 同 | 同步 `DEFAULT_BOARD_TAGS` 追加 `{ slug:'practice', name:'练习场', category:'练习' }` |

> `../02-architecture.md` 与 `../05-release.md` 的迁移描述在实现时同步补一句“含 `bidding_system_versions`”（已在本文注明；实现 PR 改 05-release §2.2）。

## 4. JSON 字段契约（zod 校验）

| 列 | 内容 | 校验来源 |
| --- | --- | --- |
| `deal_spec_json` | `DealSpec` 去掉 `accept`（`dealer, vulnerability, seats?, predeal?, fixedCards?, seed, maxAttempts?, preferBalanced?`） | `@hayato/bridge-deal` `validateDealSpec` |
| `deal_json` | `Deal`（四手、完整 52 张） | `@hayato/bridge-core` `validateDeal` |
| `ns_overrides_json` / `ew_overrides_json` | `SystemOverrides`（`{ config?, conventions? }`） | L04 `resolveOverrides`（非法 key 拒绝保存） |
| `engine_config_json` | `EngineConfig`（`CallDecision.config` 的同一形态，含 `softWeights/fastPath/arbitration`） | `bridge-engine` `EngineConfig` zod |
| `calls_json` | `Call[]` | `isLegalAuction(calls, dealer)` 必须为真 |
| `decisions_json` | `{ [callIndex]: CallDecision }`? **定为数组** `CallDecision[]`，`decisions.length === calls.length`，逐项 `CallDecision` zod；`seat` 必须等于 `nextSeat(dealer, i)` | `@hayato/bridge-engine` 类型 + 服务端结构校验 |
| `dd_json` | `{ table: DdTable, viewedAt: ISO }` | `DdTable` 形状（5×4 归一化、`par?`） |
| `play_json` | 预留 `{ play: {seat, card}[], degraded?: boolean, decisions?: ... }`（L09） | 阶段实现时定 |
| `llm_json` | `[{ kind, promptVersion, model, requestDigest, result, accepted, at }]`（L07 §5） | L07 类型 |
| `bidding_systems.definition_json` / versions | `SystemDoc` | `@hayato/bridge-system` `importJson`/`validateSystem`（保存前 errors 必须 0） |

**服务端校验时机**：`POST/PATCH` 写库前逐项 zod 校验并校验跨字段一致性（`calls.length === decisions.length`、`decisions[i].seat === seatAtTurn(dealer, i)`、`system` 引用存在且版本存在、`mode==='no-opponent'` 时 `ew_system_id IS NULL`）；校验失败返回 400（P02）。**重放一致性**不由服务端重算（信任引擎序列化结果），由测试与客户端回看时 `replaySession` 断言（L05 §12）。

## 5. 种子与幂等

- **预置体系**：服务端 `ensureBuiltinSystems()`（懒执行 + 幂等，仿现有 `ensureSeeded`）：对 `BUILTIN_SYSTEMS` 每个 doc：若 `bidding_systems` 无该 `slug` → 插入（`is_builtin=1, owner_user_id=NULL, is_public=1, version=doc.version`, `definition_json = doc`）并写 `bidding_system_versions(system_id, version, doc)`；若已存在且当前 `version` 不等于代码内 doc.version → 视为管理员/代码升级预置体系：更新最新 `definition_json`、`version=doc.version`、追加版本行（`INSERT OR IGNORE`）；**不覆盖管理员在后台改出的同版本内容**（代码版本号必须递增才能推送，规则：预置体系内容变更必须递增 `version`）。
- **默认标签**：迁移 `INSERT OR IGNORE INTO tags`；`DEFAULT_BOARD_TAGS` 代码兜底同步加同一条（离线本地库/后台标签页看到一致目录）。
- **settings**：迁移写初始值（存在则不动）；代码常量 `PRACTICE_SETTING_DEFAULTS` 兜底（缺行 = 默认值）。**默认安全**：缺省即 `allow=admins`（见 05-release §2.2）。

## 6. IndexedDB 本地库（游客 + 草稿）

现有本地牌库数据库（`src/lib/client/local-store.ts`，库名以现有常量为准，如 `hayato-local`）升级版本并在 `onupgradeneeded` 新增：

```
objectStore "practice":   keyPath "id"（客户端生成的字符串 uuid/crypto.randomUUID），
  index "byCreatedAt" (createdAt)
```

记录结构：

```ts
export interface LocalPracticeRecord {
  id: string; createdAt: string; updatedAt: string;
  mode: "no-opponent" | "with-opponent";
  userSeat: Seat; dealer: Seat; vulnerability: Vulnerability;
  seed: string; dealSpec: JsonDealSpec; deal: Deal;
  nsSystem: { systemId: string; version: number; name: string; doc: SystemDoc; overrides: SystemOverrides };
  ewSystem?: { systemId: string; version: number; name: string; doc: SystemDoc; overrides: SystemOverrides };
  engineConfig: EngineConfig;
  calls: Call[]; decisions: CallDecision[];
  contractLabel?: string | null;
  dd?: DdTable; llm?: unknown[]; play?: unknown;
  savedBoardId?: number | null;   // 游客不能保存为牌局 → 恒 null/缺省
}
```

- **游客**（未登录或 `requireLogin=false` 且本人未登录）：全部练习记录只写这里；`GET /api` 不涉及。记录内嵌 `SystemDoc` 快照（预置体系/公开体系的 doc 副本，几 KB–几百 KB；只保留最近 N 条时按需裁剪，见 §7）。
- **登录用户**：草稿也先写 IndexedDB（防刷新丢失）；叫牌结束保存时 `POST /api/practice/sessions` 成功后标记本地草稿为已同步（或删除草稿）；正式记录以服务端为准，`/practice/records` 在线拉取。
- 数据结构变更：整个库版本 +1；不做旧数据迁移（练习功能首发即新库版本）；读写失败（配额/隐私模式）降级为内存态并提示“本次记录不会保留”。

## 7. 生命周期与容量

- **记录**：用户可删除自己的记录（`DELETE` 级联删行）；无自动清理任务（阶段 1）。估算：单条记录 `decisions_json` 约 5–50KB（每步带 candidates；2/1GF 完整规则下 candidate 数约 10–40）；每 1000 条 ≈ 10–50MB；SQLite 单文件承受无压力，但**单用户 2000 条**上限（超出时创建接口返回 `SESSION_LIMIT`，提示清理旧记录）作为软限制，可配。
- **体系版本**：预置体系每版本 1 行（几百 KB 量级），用户体系每保存一次 1 行；同样计上限（单系统 200 版本；超限提示“请另存为新体系或删除旧体系”）。软删后的体系版本继续保留（历史回放），管理员可手动清理已删除体系。
- **saved_board**：`practice_sessions.saved_board_id` 指向 `boards`；删除牌局时 `ON DELETE SET NULL`（记录仍在，可再次保存）；删除体系不影响已有记录（版本表保留；外键 RESTRICT 阻止硬删）。
- **备份**：沿用现有 `data/bridge.db` 备份；新增表随库一起备份/恢复，无额外文件。

## 8. 迁移与校验

- 迁移脚本一条事务执行（沿用现有迁移器行为）；文件 `db/migrations/v2_01_practice.sql`，全部 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` / `INSERT OR IGNORE`，可重复执行。
- **双路径验证**（04-testing §1 E）：①新库从 `v0_01` 依次跑到 `v2_01` → 表/索引/种子齐全；②复制现有 prod 库副本 → 升级 → 旧表行数/校验和不变、`PRAGMA foreign_key_check` 为空、`PRAGMA integrity_check` ok；③再跑一次 `v2_01` 不报错（幂等）。
- 回滚：代码回滚不需要回退库（新表不被旧代码读取）；如需彻底清理，`DROP TABLE practice_sessions/bidding_system_versions/bidding_systems` 与删除新增 settings/tag 行（脚本放运维手册，不在迁移里）。

## 9. 未决与假设

- `practice_engine_config` 是否要保留历史审计（改配置留痕）？阶段 1 不建审计表，只存当前值；记录侧已有每局 `engine_config_json` 快照，足够回溯。
- `bidding_system_versions.created_by` 对预置体系种子为 NULL；管理员改预置体系时写管理员 id。
- LLM 的 `llm_json` 目前挂在 session 上（一局多次交互为数组）；阶段 2 若要做“跨局问答”，再评估独立表（不在本包）。
- 现有 `local-store.ts` 的库名/版本号以实际代码为准，实现时在其 `onupgradeneeded` 内新增 store，不改其它 store 结构。
