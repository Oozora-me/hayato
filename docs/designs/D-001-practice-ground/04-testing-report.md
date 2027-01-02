---
id: PD-001-04R1
title: D-001 · 本地实测报告 R1（2026-12-31 · feat/practice）
status: recorded
parent: D-001
created: 2026-12-31
last_updated: 2026-12-31
---

# D-001 · 本地实测报告 R1（2026-12-31）

> 对应设计：`04-testing.md`。本报告只记录**实际执行过**的测试与真实结果，未执行的项目明确列在「未覆盖」中。

## 1. 结论摘要

- **本轮本地实测通过**：站点单测 169/169、workspace 单测 68/68、typecheck / workspace:typecheck 通过、黄金集校验 6/6、`next build` 通过；本地启动服务（http://127.0.0.1:3100，生产构建 `next start`）后 smoke 20/20、真实浏览器 E2E 5/5 通过。
- **功能未完成**：本轮只是阶段 1 的一部分（发牌条件/牌桌展示/体系库与规则树预览 + 创建/复制/管理）。2/1GF 仍是 12 状态 80 条规则的起步规则集；黄金集仍有 21/34 步走 fallback。语料门禁、调参、模拟仲裁、LLM、可视化规则编辑器、Z3、资料索引、stg 部署均未做。**不满足阶段 1 验收标准，不能宣称“做完了”。**

## 2. 环境

| 项 | 值 |
| --- | --- |
| 分支 | `feat/practice`（基于 `c28f109`，本轮改动待提交） |
| 服务 | 本地 `npm run build` → `npm start`（`http://127.0.0.1:3100`，SQLite `data/bridge.db`） |
| 浏览器 | 本机 Playwright Chromium（headless，1440×900） |

## 3. 自动化结果

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm run typecheck` | ✅ 通过 | 站点 TS 检查 |
| `npm run workspace:typecheck` | ✅ 通过 | 7 个 workspace 包 |
| `npm test` | ✅ 23 文件 / 169 用例通过 | 含新增 `tests/practice-conditions.test.ts`（7 例） |
| `npm run workspace:test` | ✅ 7 包 / 68 用例通过 | core 13 / constraints 14 / deal 9 / system 12 / engine 11 / solver 7 / bench 2 |
| `npm run validate:systems` | ✅ 6/6 通过 | 分布 `{"hard":13,"fallback":21}`，说明 fallback 仍多 |
| `npm run build` | ✅ 通过 | 首次因本机 `.next/types` 缓存删除报 EISDIR，清 `.next` 后构建成功（环境问题，非代码） |
| `node scripts/smoke.mjs` | ✅ 20/20 通过 | 生产构建本地服务 |
| `node --test tests-e2e/practice.test.mjs tests-e2e/systems.test.mjs` | ✅ 5/5 通过 | 生产构建本地服务，真实浏览器 |

## 4. 真实浏览器 E2E 覆盖

### 4.1 练习场（`tests-e2e/practice.test.mjs`，3/3）

1. 匿名访问：默认白名单 `allow=admins` 下 `/practice` 显示「练习场暂未开放」；`/systems`、`/systems/two-over-one-gf` 公开可看。
2. 管理员完整流程（无对手，坐 S）：
   - 高级模式默认收起；展开后输入非法范围（HCP 20–10）→ 提示「发牌条件有误 / 下限 20 大于上限 10」。
   - 点选快捷模板「南家 15-17 点均型」+ 预置牌 `S: SA SK SQ`，条件摘要实时显示；固定种子发牌。校验发到的南家手牌 HCP 15–17、黑桃含 A/K/Q。
   - 复用站点 `BridgeTable`：3 家 `.bt-hand.is-masked`、本人手牌可见；叫牌结束后仍未亮牌；点「查看双明手」出 Par 表且四家亮牌（masked=0）。
   - 用户叫牌→撤回至引擎叫牌后自动推进回 S 回合；叫到结束；展开推断面板；保存练习记录；保存为牌局并生成 `/boards/<id>` 链接；`/practice/records` 出现「无对手 / 已看双明手」记录。
3. 有敌手模式：显示 EW 体系下拉，使用北家 15–17 均型模板完整叫到结束，无「引擎无匹配规则 / 发牌失败」。

### 4.2 体系模块（`tests-e2e/systems.test.mjs`，2/2）

1. 匿名：`/systems` 卡片显示预置标识与 12 状态 / 80 规则 / 7 约定叫统计；详情页有规则森林、约定叫开关、共享子树；规则卡展示 Alert 说明、`requires/shows/establishes`；点规则 `children` 可跳转到对应状态；可切到共享模板状态；无编辑入口；匿名点「创建」跳登录页。
2. 管理员：从预置复制创建「我的体系」→ 详情初始为私有且规则树渲染 9 个主树状态；编辑信息改名并设为公开；规则 JSON 非法时报「JSON 解析失败」，合法修改状态说明后保存成功、版本升到 v2 且页面反映新说明；删除后回列表且卡片消失。

## 5. 本轮实测发现并修复的真实问题

| # | 问题 | 修复 |
| --- | --- | --- |
| 1 | 撤回至引擎代叫位置时不会自动推进，用户可能替引擎叫牌 | `handleUndo` 撤回后调用 `advance` 回用户回合 |
| 2 | 管理员不在空间成员表 → 保存为牌局 409 `NO_PERSONAL_COLLECTION` | `ensurePersonalCollectionAnywhere`：先查已有、按成员补齐，管理员等兜底在首个可上传空间建个人牌集 |
| 3 | 发牌条件仅 3 个预设 | 新增按座位条件模型与编辑器（HCP / 四花色长度 / 牌型 / 必含牌 / 评估指标 / 预置牌 / 最大尝试次数）+ 13 个分类快捷模板（无将牌型、一阶/二阶开叫、强牌、畸形/牌型）；高级模式默认收起 |
| 4 | 牌桌展示为纯文本 | 复用站点已有 `BridgeTable`：叫牌期间遮挡其他三家，看双明手后亮四家 |
| 5 | 体系模块无创建入口、无规则树预览、页面过于朴素 | 重做 `/systems` 为分类卡片 + 搜索 + 创建对话框 + 复制/公开/私有/删除；重做 `/systems/[slug]` 为规则森林树 + 共享子树 + 规则卡预览 + 约定叫开关 + 信息/JSON 编辑 |
| 6 | 练习场体系下拉只列 public，自己的私有体系选不到 | 练习场合并 public + 我的体系并标注「我的·私有」 |
| 7 | 体系列表无规则/状态统计 | `SystemSummary` 增加 `stateCount / ruleCount / conventionCount` |

## 6. 未覆盖 / 仍待完成（诚实清单）

- **体系规则内容**：2/1GF 仍为起步子集（12 状态 80 规则），未补全再叫、满贯/Blackwood/RKC、负加倍/支持性加倍、Jacoby 2NT 等约定叫与竞争后续；黄金集需按完整清单扩充，当前 fallback 21/34 步。
- **引擎高级能力**：软打分/模拟仲裁未接入主流程；`tune-engine` 调参未产出默认值；LLM 可选层未做。
- **验证门禁**：corpus-gate（par 损失/未讨论/错叫率）、属性测试、变异测试、覆盖率门禁、Z3 精确分析未做；本轮也未跑既有全量 E2E（仅 practice/systems + smoke）。
- **体系编辑器**：暂无可视化规则编辑器；目前个人体系可复制、改名/说明/公开、高级 JSON 编辑（走静态校验），可视化规则编辑是下一批。
- **其他**：游客 IndexedDB 记录、记录回看详情页、资料索引页、stg 部署与验收、prod 灰度（默认 `allow=admins`）均未做。

## 7. R2 补充实测（2026-12-31 晚，含约定叫/再叫/预校验/多场景）

- 规则集：`two-over-one-gf.json` v6 → **31 主状态 + 3 共享状态、216 条规则、13 项约定叫**（默认启用 8 项：Stayman、转移、逼叫性 1NT、2/1、弱二、强 2♣、阻击、负加倍；默认关闭 5 项：Splinter、Jacoby 2NT、Ogust、双路重询、RKCB）。新增顺叫/逆叫/跳新花/1D 与 1C 开叫延续/跳争叫/负加倍/关键张答叫/双路重询等；`validate:systems` 6/6。
- 新测试与结果：
  - `npm test`：23 文件 / **170 用例通过**；`npm run workspace:test`：**78 用例通过**（含 `packages/bridge-engine/tests/expanded.test.ts` 10 例：默认约定叫开关、1D-2C 延续、Splinter/Jacoby/RKCB/Ogust/双路重询/负加倍、顺叫/逆叫/跳新花/新争叫）。
  - `tests-e2e/practice.test.mjs`：**4/4 通过** —— 主流程（自定义发牌、预校验二次确认取消/确认、协议表弹出 popover 点外部关闭、撤回上一步、双明手小眼睛隐藏/显示、Par 样式、保存记录与牌局、本局约定叫覆盖）、多场景（4 组不同座位/发牌人/局况/模式/模板全部叫到结束、同种子手牌一致）、有敌手模式、匿名访问。
  - `tests-e2e/systems.test.mjs`：**2/2 通过** —— 匿名规则森林图（31 个主状态节点 + 独立入口）、共享子树、点图节点切换、收起/展开；管理员创建/改名公开 Switch/约定叫 Switch（RKCB 默认关→启用→v2）/JSON 校验保存 v3/删除。
  - 本地服务 `next start` smoke：20/20。
- 与 BridgeBidder / Redeal 的实测差异见 `06-diff-report.md`：**我方跑 BridgeBidder 557 个回归场景通过 193（34.6%），fallback 417（74.9%）**；Redeal 尚未跑。

## 8. R3 实测（2026-12-31 23:40，规则扩充 + 叫牌表统一）

- **叫牌过程样式统一**：新增共享组件 `src/components/board/auction-table.tsx`（`AuctionTable`），练习台改用该组件，与牌局详情页 `AuctionPanel` 完全一致：W N E S 固定四列、庄家列金色高亮 + 圆点、按 1♠ 级别 + 花色符号大字号渲染、底部「X家开叫 · 共 N 个叫品 · 已结束」+「叫牌结果」徽章；点击单元格仍弹 popover（点外部/关闭/再点关闭），Alert 红点与 fallback `*` 标记保留。
- **规则集**：`two-over-one-gf.json` v6 → **v17**（151 主状态 + 3 共享状态 / 812 条规则 / 13 项约定叫，默认 8 项启用）。新增 `keycards` 评估器（4 A + 将牌 K，支持 `args.trump`）；RKCB 改 1430；补齐 1NT/2NT/2♣ 结构、弱二应叫与 Ogust 后续、争叫/技术性加倍/负加倍/扣叫/支持性加倍/平衡/advancer、再叫延续、逆叫后续、邀请接受、Splinter 与 Jacoby 2NT 后续等。构建脚本在 `tmp/build-system.py` / `build-system2.py` / `build-system3.py`（临时，不入库）。
- **自动化结果**：
  - `npm test`：23 文件 / **170 用例通过**。
  - `npm run workspace:test`：7 包 / **78 用例通过**（core 2 + constraints 14 + deal 13 + system 9 + engine 21 + solver 7 + bench 12）；新增/更新 6 个引擎断言（1430 关键张、负加倍位置、转移叫 `establishes.one_round`、Splinter 优先级、弱二 Ogust 规则 id）。
  - `npm run validate:systems`：**6/6 通过**（hard 20 / fallback 20；黄金样例同步更新为新行为：2 阶弱跳争叫、技术性加倍、1♠ 争叫后扣叫、1NT-2♣-P 显式 Pass 规则）。
  - `npm run build` 通过；`next start` 本地 3100。
  - `node scripts/smoke.mjs`：**20/20 通过**。
  - `node --test tests-e2e/practice.test.mjs tests-e2e/systems.test.mjs`：**6/6 通过**（练习场 4 + 体系 2；体系 E2E 状态节点计数断言更新为 151）。
  - 叫牌按钮补充 `aria-label`（避免不符合体系提示点 title 污染可访问名导致 E2E 点不到 Pass）。
- **对 BridgeBidder 557 回归场景对拍**：默认约定叫 **300/557 = 53.9%**（fallback 282，错误 0）；全约定叫开启 **312/557 = 56.0%**（fallback 267，错误 0）。分项见 `06-diff-report.md` 第 2 节。
- **未提交**：改动仍在 `feat/practice` 工作区（未 commit / 未推送 / 未部署）。

## 9. R4 实测（2026-12-31 23:50，首屏布局 / Alert 角标 / 弱二开叫与后续）

- **练习场首屏**：练习设置与发牌条件合并为紧凑工具栏（展开态整卡约 220px，之前约 430px）；发牌成功后设置区自动收起为一行（约 48px）显示设置摘要 +「重新发牌 / 修改设置」，牌桌与叫牌进程直接进入首屏（`.bt` top ≈ 289px）；`/practice` 页顶部留白同步收紧。
- **Alert 提示**：`AuctionTable` 的 Alert 由红点改为按钮右上角红色圆形角标 **A**（`aria-label="Alert"`，title「Alert：非自然叫」），与叫牌卡错误提示点区分。
- **弱二开叫真实 bug（三处）**：
  1. 打开叫规则 `r_open_2h_weak / r_open_2s_weak / r_open_2d_weak` 把花色长度写死为 `max: 6`，而快捷模板条件是「6 张以上」→ 7 张套时 2♥ 不命中，被 3♥ 阻击抢走，玩家点 2♥ 被拦截并提示“不符合体系”。已把弱二规则放宽为 **6 张以上**（`max: 13`），与模板一致；7 张 6-10 点走 2♥，5 点 7 张走 3♥ 阻击。
  2. 缺弱二后续状态：`2♥-P-3♥-P-?`、`2♠-P-3♠-P-?`、弱二后被新花逼叫（3♣/3♦/3♥/3♠）、`2♦-3♦` 等局面没有状态 → 所有叫品弹出「体系在当前局面没有定义这个叫品」。已补 `weak2_cont_*` 状态，以及简单加叫后续（`1♥-2♥-?`、`1♦/1♣-1♥/1♠-2♥/2♠-?`）、`1X-1NT-2X/2NT` 后续等共 22 个状态。
  3. 预校验对「near-miss」候选无原因时统一兜底成“手牌条件不满足体系规则”；同时若整个局面没有状态会误报“体系未定义”。已改为给出近似命中规则/拟合度；整局面无规则时明确提示「未讨论局面（引擎兜底 Pass）」。
- **模板与规则对齐**：`s-weak-two-h/s` 改为 6-10 点 6+ 张（原 5-10 与规则矛盾）；`s-two-over-one` 12+→13+；`w-six-spades` 6-12→6-10；`s-strong-two-h` 改为「南家 16-21 点 5+ 红心 / 高限 1♥ 开叫」。
- **1NT / 2NT 开叫可发现性**：开叫规则原本就在 `st_opening`（`r_open_1nt` 15-17 均型、`r_open_2nt` 20-21 均型、`r_open_2c_strong` 22+），但状态描述只写「开叫（含前导 Pass 后的开叫位置）」，图上只显示 `?`。已把描述改成明确列出「2♣ 强开叫 / 2NT(20-21 均型) / 1NT(15-17 均型) / 一阶花色 / 弱二 / 阻击 / Pass」，规则森林图的 `?` 节点直接显示该说明；实测 `南家 15-17 点均型` 预设（坐 S、发牌人 S）点 1NT 无警告直接叫出，同伴 2♦ 转移。
- **测试结果（v21：173 主状态 + 6 共享状态 / 876 规则 / 13 项约定叫、默认开 8 项）**：
  - `npm test`：23 文件 / **171 通过**（新增弱二模板与规则一致性的单测）。
  - `npm run workspace:test`：7 包 / **79 通过**（新增弱二 6+ 张开叫、弱二加叫后续、`1♥-2♥` 邀请单测）。
  - `npm run validate:systems`：6/6；`scripts/smoke.mjs`（本地 3100 生产构建）：**20/20**。
  - `tests-e2e/practice.test.mjs` + `tests-e2e/systems.test.mjs`：**7/7 通过**（新增用例：设置区展开高度 <340px、发牌后自动收起 <80px 且牌桌 top<380px、弱二 2♥ 不弹确认且显示 Alert 角标 A、同伴 3♥ 后 4♥ 直接可叫并结束；体系 E2E 状态节点数改为从 API 动态读取，避免每次加状态就改断言）。
  - 对 BridgeBidder 557 场景：默认口径 **298/557 = 53.5%**（fallback 277，错误 0）；全约定叫开启 **310/557 = 55.7%**（fallback 262，错误 0）。比 R3 的 300 略降 2 例，原因是新增的简单加叫/1NT 后续/弱二后续状态改变了 2 个场景的选叫（属于规则补全带来的边界变化，已在差异报告更新口径）。
  - 本地服务保持在 `http://127.0.0.1:3100` 运行中（生产构建，内置体系已同步到 v21），供外部测试使用。
- **未提交**：改动仍在 `feat/practice` 工作区（未 commit / 未推送 / 未部署）。

## 10. 下一轮大重整准备（2027-01-01，未改引擎行为）

- 新增 `packages/bridge-bench/src/baseline.ts` + CLI `baseline` / `baseline-diff`（根脚本 `analyze:baseline` / `analyze:diff`）；快照写入 `docs/designs/D-001-practice-ground/baselines/baseline-v21.json`：体系 v21（173+6 状态 / 876 规则 / 13 约定叫，默认开 8）、黄金 6/6（hard 20 / fallback 20，覆盖 18 规则）、BB 默认 298/557=53.5%（fallback 49.7%，hard 280 / fallback 277 / soft 0 / arbitrated 0，errors 0，degraded 4）、BB 全约定叫 310/557=55.7%、自对弈 120 副 855 叫品 fallback 437=51.1%（无状态 350=80.1%，soft 0，degraded 20）、性能 loadSystem 6.4ms / chooseBid 0.25ms / 约束发牌 0.56ms（10 次尝试）。
- `gaps.ts` 扩展：按文件通过率、fallback/errors、模式分布与 degraded、自对弈无状态计数；默认语料路径改为 `.cache/bb-corpus/bb-scenarios.json`（回退 `/tmp/bb-scenarios.json`）。
- 新增 `scripts/fetch-bb-corpus.mjs`：本地克隆 BridgeBidder → `.cache/bb-corpus/bridgebidder`，用 `yaml` 转 557 场景 JSON（不入库，`.cache` 已忽略）；`yaml ^2.9.1` 声明为 devDependency。
- 新增 `packages/bridge-bench/tests/baseline.test.ts`（2 例，需求 D22/D34/D39）。
- 验证：`workspace:test` 81 通过（core 13 / constraints 14 / deal 9 / system 12 / engine 22 / solver 7 / bench 4）；站点 `npm test` 23 文件 171 通过；`validate:systems` 6/6；`npm run typecheck` 通过；`analyze:baseline` / `analyze:diff` 实跑成功。
- 文档：新增 `08-v2-refactor-design.md`（下一轮设计定稿）、`09-test-traceability.md`（D1–D41 需求↔测试审计 + TDD 先行清单）；`AGENTS.md` 与项目记忆写入 TDD + 需求对应硬约束。
- 未改任何引擎/规则行为；改动未提交；本地生产服务仍在 `http://127.0.0.1:3100`（v21）。

## 11. 外部审阅复核与能力基线（2027-01-01，未改引擎行为）

- 新建 `10-capability-baseline.md` + `capability-inventory.json`：BridgeBidder 32 项 / Redeal 18 项 = 50 项；done 13（26%）/ partial 21（42%）/ missing 16（32%）。自检：`node scripts/check-capability-inventory.mjs`（证据路径全在，退出码 0）。
- 独立复测确认审阅报告：静态非法规则 6 条；`validateSystem` errors 0 / warnings 18（全部 CHILD_PATTERN_MISMATCH）；禁用约定无替代 57 条；同状态同优先级不同叫品 12 对 / 5 状态。
- 独立 fuzz（`tmp/verify-review-fuzz.ts`，300 副 / 2250 决策）：hard 1128、fallback 1122（49.9%）、soft 0、errors 2、非法叫牌序列 9 副（3.0%）。示例：`1NT 2S -> S 2H`（`r_1nt_2s_resp_h`）、`2H P 3S P -> E 3H`（`r_w2_2h_new_3h`）、`1D P 1H P` 触发 `r_rebid_1d_1m_2h/r_1d_1m_1s` 冲突。
- 基线数字复核不变（BB 298/557=53.5%，黄金覆盖 18/876）。
- 未跑成：BridgeBidder 自身 pytest（缺依赖）、Redeal 克隆（GitHub 504）与运行时对拍——报告中继续保持“不声称优于”。
- 新增/改动仅工具与文档：`scripts/check-capability-inventory.mjs`、`capability-inventory.json`、`10-capability-baseline.md`；`08` 增加 Step 0 止血；`09` 增加复核缺口；`07` 增补 §8。

## 12. Step 0 止血（2027-01-01，TDD 先红后绿）

- 新增/扩展测试（共 +10 用例）：
  - `packages/bridge-system/tests/rule-legality.test.ts`（4）：L0 静态合法性正/反例、后缀/通配保守跳过、内置体系 0 非法；
  - `packages/bridge-system/tests/system.test.ts` +1：`when` 数组（`partner_last_call:['2C','2H']`）+ all/any/not；
  - `packages/bridge-engine/tests/legality.test.ts`（2）：chooseBid 过滤非法规则（候选 stage=`legality`）；300 副自对弈非法 0/errors 0；
  - `packages/bridge-engine/tests/inference.test.ts`（3）：show/派生 deny/显式 deny 分桶、GF 不被 Pass 掉；
  - `packages/bridge-engine/tests/expanded.test.ts` +2：弱二 5-5 高花优先确定叫品；`1D P 2H P` 不给非法 2D、`1D P 2C P` 2NT；
  - `packages/bridge-deal/tests/deal.test.ts` +1：`preferBalanced` 移除并显式拒绝。
  - 先跑均红（rule-legality 2 失败、engine 7 失败、deal 1 失败），实现后全绿。
- 实现改动：
  - `bridge-system/src/legality.ts`（新）+ `validateSystem` 接入 `RULE_CALL_ILLEGAL`（支持 `when.partner_last_call` 分支过滤，通配/量词保守跳过）；`bridge-system/src/facts.ts` 数组 when 用 `inList` + 类型允许 `Call | Call[]`；
  - `bridge-engine`：`chooseBid` 候选先过 `legalCalls`（排除 stage=`legality`，不进入软件/派生 denies）、`autoCall` 校验并抛 `IllegalCallError`、`apply` 同错误类；
  - 2/1GF v22 数据：修复 comp_1nt 6 条非法规则（2C/2D/2H→3 阶）、新发现并修复 `weak2_cont_{2d,2h}_newsuit` 2 条（3D/3H 加分支守卫）、弱二新花优先级 S>H>D>C、`rebid_1d_1m`/`rebid_1c_1m` 三组冲突拉开优先级、四个 `rebid_*_2x` 分支补 `partner_last_call`、`r_rebid_1d_2x_3d` 扩为 11-17 点 6+D、版本 21→22；
  - `bridge-deal`：删除 `preferBalanced` 字段/赋值，传入时显式报错。
- 验证：
  - `npm run workspace:test`：**94 通过**（core 13、constraints 14、deal 10、system 17、engine 29、solver 7、bench 4）；站点 `npm test`：23 文件 **171 通过**；`typecheck` 通过；`validate:systems` **6/6**。
  - 独立 300 副 fuzz（`tmp/verify-review-fuzz.ts`，与单测不同种子）：2250+ 决策，**非法 0、errors 0、soft 0**（修复前 9 非法 / 2 errors）；`validateSystem` errors 0 / warnings 18（全 CHILD_PATTERN_MISMATCH）；同状态同优先级不同叫品 12 对→**0 对**。
  - 基线对比（`baselines/baseline-v21.json` → `baseline-v22.json`）：BB 298/557（53.5%）不变、全约定叫 310（55.7%）不变、BB errors 0；自对弈 120 副 fallback 437（51.1%）不变、no-state 350 不变、degraded 20→18；黄金 6/6；性能 loadSystem 7.15ms / chooseBid 0.263ms / deal 0.45ms。
- 仍开放（下一轮 M1/M2）：57 条禁用约定无替代、黄金覆盖 18/876、Z3 冲突/gap、自动黄金与门禁、BB 53.5%→75%、自对弈 fallback 51%→10%、GF 全策略不变量。



## 13. M1 门禁 + M2 状态模型 v2 / facts v2 / 裁决降级（2027-01-01，v23）

### 13.1 本轮实现（先写测试后实现；测试文件均标注需求编号）

| 能力 | 实现 | 新增测试（先红后绿） |
| --- | --- | --- |
| facts v2 | `types.ts` + `facts.ts`：my/partner/opp 首叫、套、最高叫、opp_high_level、opening_side、phase 等 20+ 字段；`FACT_KEYS` 白名单 | `bridge-system/tests/facts-v2.test.ts`（4）：字段语义、NT/X/XX、when 的 convention/all/any/not |
| 状态 v2 | `SysState.when/priority`；`resolveContext` 先守卫过滤、再按 (特异性, priority) 排序、并列仍抛错、`alternatives`+`trace`；静态 `POTENTIAL_STATE_AMBIGUITY`（按 alt 可重叠 + 同特异度 + 同 priority） | `bridge-system/tests/state-v2.test.ts`（5） |
| action DSL | `SysRule.action`：`raise`（partner_suit/my_suit/agreed_suit，缺省回退）/`bid`（literal/unbid/cue/…）/`cheapest`/`cue`；`resolveAction` 失败为候选排除 `stage:'action'`；explain/alert `{call}{suit}{level}` 占位符；禁止 children（`ACTION_CHILDREN_UNSUPPORTED`）；`call/action` 互斥（`ACTION_INVALID`） | `bridge-engine/tests/action-rules.test.ts`（5） |
| 校验 v2 | `validateSystem` 新增 `UNKNOWN_FACT_KEY`、`ACTION_INVALID`、`ACTION_CHILDREN_UNSUPPORTED`、`CONVENTION_NO_ALTERNATIVE`、`POTENTIAL_STATE_AMBIGUITY` | `bridge-system/tests/validate-v2.test.ts`（6） |
| 裁决分层 v2 | `degradeToSoft` 默认 true：软拟合低于 fastThreshold 且有候选 ≥ candidateFloor 时选最高软分（mode=soft, degraded=true），不再直接 fallback；`chooseBidAsync(req,{solver,sampler,clock})` 实现采样+DD+IMP 仲裁（收益 ≥ minGainImps 且 > stderr×系数才推翻，超时/无显著回退）；逼局中 fallback 不 Pass（取最便宜合法叫品）；`sideStateOf` 从 knowledge 推导 forcing/gameForce/agreed_suit 供 when/action 使用 | `bridge-engine/tests/ladder.test.ts`（6），含假 solver/sampler、超时、无端口 |
| golden prefix / stopAfter | `GoldenCase.prefix` 合法性校验并步进；`stopAfter` 支持中途断言 | `bridge-bench/tests/golden-prefix.test.ts`（3） |
| 自动黄金 | `bridge-bench/src/autogolden.ts` + CLI `autogolden [--out] [--run]`：anchored 字面量 alt 反推前缀，requires 约束发牌，命中 ruleId 且 mode=hard 才生成；跳过分类统计 | 由 `golden-prefix` 的 prefix 用例与 CLI 验证 |
| 门禁 | `bridge-bench/src/gate.ts`（collectGateMetrics/checkGate）+ CLI `gate <snap> --gate gap-gate.json` + 根 `gap-gate.json` | `golden-prefix.test.ts` 内 gate 用例（阈值/超限/缺失指标） |
| 生成器入库 | `packages/bridge-system/scripts/build-2-1gf.ts`（幂等补丁生成 v23）+ `build:systems` + build 前置 | `bridge-system/tests/generator.test.ts`（3）：幂等、validateSystem 0 error、内置体系 v23 |
| L1 最小 Z3 | `bridge-bench/src/formal.ts`：hcp/suitLength/shape/holds/and/or/not/ref + 13 张公理；`RULE_CONFLICT`（反例手牌）/`RULE_UNSAT`/`STATE_GAP`；eval/seat 保守跳过 | `bridge-bench/tests/formal.test.ts`（5） |

### 13.2 体系 v23 规则变更（生成器产出：195 主状态 + 6 共享 / 1038 规则）

- **修复用户实测问题**：`1♥-P-2♣-P-2♥-P-?` 此前无状态 → 引擎兜底 Pass 且 GF 被 Pass 掉。新增 `cont_1h_2c_2h`（1S-2C-2S/1H-2D-2H/1S-2D-2S 等同族共 8 个 2/1 续叫状态）：`3♥` = 3+ 支持逼局、`4♥` = 5+ 支持、`3NT` = 均型无 3 支持、第四花色 `bid(unbid)`；同时逼局局面 fallback 改为最便宜合法叫品，不再 Pass 出局。
- **开叫家族**：1NT 保持标准（15-17 均型且 ♥/♠ ≤4）；2♣ 强开叫补 19-21 点 6+ 长套；1♦ 补 4-4 高花 3-2 低花；1♥/1♠ 优先级调整（更长高花优先）；弱二加“另一高花 ≤3”守卫；三阶阻击 158 / 四阶 155；第四家 15 法则 Pass（新 evaluator `ruleOf15s`）。
- **应叫家族**：1♣ 1♦ 仅非均型或 5+ ♦（均型走 1NT/2NT/3NT，新增 11-12 / 13-17 规则）；1♦ 3♦ 限制性加叫与 2NT/3NT；1♥/1♠ 2♣/2♦ 好 6 张套 10-12 点 2/1；2NT 问弱二去约定门控（答叫仍受 ogust 控制）；Stayman 仅 4 张高花（5 张走转移），2NT/2C-2NT 转移优先级修正；1NT 垃圾 Stayman。
- **再叫 / 逆叫 / 加叫**：1♣/1♦-1M 再叫重排优先级（1M/1NT/2♣/2♦/加叫/跳加叫/逆叫，逆叫为 16+ 且非均型 4+ 张另一高花）；1♥/1♠-1NT 半逼叫后 6 张套 2M、18-19 2NT、12-15 均型 Pass；1♠-2x 的 2♠=6 张、2NT=均型 12-14、3M=3+ 支持不均型、2♠ 5 张不均型；1♥-1S 6 张套优先于 4 张第二套，7 张跳叫 / 15+ 直接 4♥。
- **竞争与通用家族**：新增 `gen_negx_overcall`（开叫后对方 2/3 阶争叫的负加倍/Pass/高花进局）、`gen_reopen_1x`（`(1x)-*-P-P-?` 重开叫：按对方套短张技术性加倍 / 18+ 加倍 / 再叫自己套 / Pass）、`gen_opener_after_balance`、`gen_opener_raise_after_double`、`gen_high_preempt`（3H+ 阻击后 4M 争叫/加倍）、`comp_1nt_3c/3d/3h/3s`（技术性加倍/有挡 3NT）、`gen_raise3_accept`；负加倍与 2 阶新花按套长/点力修正（含 1♥-1S 负加倍改示 ♦）。
- **通用后缀**：`gen_gf`（`... - * - ?`，when game_force_active：3NT/4NT/加叫同伴套到局）、`gen_any`（`... - ?`，priority 0：显式通用 Pass，消除 (no state) 噪声）；`bal_1nt`。
- **约定声明**：13 项约定显式 `fallback:'none'`（关闭后无同叫品自然替代；校验 `CONVENTION_NO_ALTERNATIVE` 生效）；默认开关维持用户要求（8 开 5 关）。

### 13.3 实测数字（命令与结果）

| 指标 | v22（基线） | v23（本轮） | 说明 |
| --- | --- | --- | --- |
| 规则/状态 | 876 / 173 主 + 6 共享 | **1038 / 195 主 + 6 共享** | 生成器产出 + 校验 0 error（18 warn 全 CHILD_PATTERN_MISMATCH） |
| 黄金集 | 6/6，fallback 步骤 20 | **6/6，fallback 步骤 1** | `validate:systems`（smoke 期望按通用兜底显式规则更新） |
| BridgeBidder 默认 | 298/557 = 53.5% | **374/557 = 67.1%** | fallback 49.7% → **2.0%**；errors 0；soft 6 例（degraded 6） |
| BridgeBidder 全约定叫 | 310/557 = 55.7% | **382/557 = 68.6%** | fallback 47% → 0% |
| BB 失败归因 | NO_STATE 169 / PRIORITY 37 / NO_RULE 25 / CONV 17 / REQUIRES 11 | NO_RULE_FOR_ACCEPTED 152（gen_any 接住的无规则局面）/ CONV 17 / PRIORITY 12 / SOFT 1 | 无 NO_STATE（0） |
| 自对弈 120 副 | 855 决策，fallback 437 = 51.1%，无状态 350（占 80.1%） | **908 决策，fallback 24 = 2.6%，无状态 0（0.0%）** | errors 0 |
| 性能 | load 7.15ms / bid 0.263ms / deal 0.45ms | **15.66ms / 0.374ms / 0.5ms** | 门禁：load ≤25ms、bid ≤1.5ms 通过 |
| 自动黄金（maxAttempts=300） | — | 985 候选 / 生成 525（**53.3%**）/ 跳过 460：shadowed 231、prefix-not-derivable 172、convention-disabled 41、unsatisfiable 16；引擎错误 0 | 生成过程暴露并修复 3 个运行时同优先级冲突（`r_oc_2d_2nt` vs `r_oc_2d_h`、cont raise4 vs support2） |
| 门禁 `gate gap-gate.json` | — | **8/10 通过**；未过：`bb.passRate` 67.1 < 75、`bb.allConventions.passRate` 68.6 < 78 | 其余（golden 100、bb.fallbackRate 20 上限 实测 2.0、errors 0、selfPlay fallbackRate 10 实测 2.6、noStateShare 5 实测 0、selfPlay.errors 0、性能）全部通过 |
| 测试 | workspace 94 + 站点 171 | **workspace 144 + 站点 171 全绿**；typecheck 通过；validate:systems 6/6；E2E 见 §13.5 | 更新了 3 处旧断言（见下） |

**旧测试调整理由**：`engine.test.ts` 的 fallback 用例改用最小体系（真实体系已有 `gen_any` 显式兜底规则，不存在“无规则可命中”）；`system.test.ts` 对未知深度局面断言由 `null` 改为 `gen_any`（通用后缀接住）；`golden smoke` 中显式通用 Pass 步的 ruleId/mode 由 null/fallback 改为 `r_gen_any_pass`/hard，其余步骤不变；`expanded.test.ts` 逆叫要求改为“16+ 且非均型 4+ 张”（与 BB 均衡牌 16 点先 1♠ 一致），并用 5-4 手牌验证仍叫 2♠。

### 13.4 未达目标与后续工作（诚实记录，不粉饰）

- **BB ≥75% / 全约定叫 ≥78% 未达**：分别差 42 / 51 例。剩余 182 例失败中 152 例是 `gen_any` 接住的独特序列（NO_RULE_FOR_ACCEPTED；原先 146 个 NO_STATE + 6 个状态内无规则）：这些是 BB 语料里的组合叫牌（再叫第二轮套、竞叫加叫/加倍、约定关闭情形），需按 `07` 的家族模板生成器补规则（M3），本轮未逐条堆砌以避免回到“打补丁”。
- **自对弈 fallback 9.9%（≤10 ✓）但 hard Pass 比例偏高**：`gen_any` 默认 Pass 让未覆盖长尾显式化（不再是 no-state/uncovered），质量上仍需通用家族（加叫/争叫/平衡）覆盖后再取消 Pass 默认。
- **自动黄金覆盖 55.1% < 80%**：shadowed 231（新增通用规则优先级普遍更高，覆盖了旧规则可命中样本；需要按优先级梳理 requires 或分规则族）、prefix-not-derivable 140（共享子树/含通配或量词状态无法反推前缀，需 children 反推）。正例只作回归，规则语义仍靠手写黄金 + BB 语料 + 人工审阅。
- **L1 Z3**：`formal.ts` 已通过合成用例（冲突/不可满足/缺口反例 + 13 张公理 + 保守跳过），但全量 1038 规则对所有状态两两求解耗时超过单测预算（>5s），尚未接入 `gate`；M4 需加状态级缓存/增量与 CLI 报告，并对 builtin 运行一次基线归档。
- **action 规则 UI**：体系详情/规则森林已兼容无 `call` 的 action 规则（显示“动作:kind”），尚未渲染解析后的上下文语义与占位符预览（M3 可视化编辑器）。
- **M3+ 待办**：约定关闭自然替代（17 例 CONVENTION_DISABLED 中大部分是用户明确默认关闭的约定，需在“全约定叫”目标下继续提升）、家族模板生成、评估器补齐、Redeal 对拍、tuning。

### 13.5 已执行命令清单（本轮）
- `npm run -s workspace:typecheck` / `npm run -s typecheck`：通过
- `npm run -s workspace:test`：144 通过（bridge-core 13、constraints 14、deal 10、system 35、engine 40、solver 7、bench 13）
- `npm test`：23 文件 171 通过
- `npx tsx packages/bridge-bench/src/cli.ts validate-systems`：6/6
- `npx tsx packages/bridge-bench/src/cli.ts baseline --out .../baseline-v23.json`、`baseline-diff v22 v23`（数字见 §13.3）
- `npx tsx packages/bridge-bench/src/cli.ts gate .../baseline-v23.json --gate gap-gate.json`：未通过（2 项阈值，见上）
- 自动黄金：`generateAutoGolden(BUILTIN_SYSTEMS[0], {maxAttempts:300})`（数字见 §13.3；`--run` 回归未作为门禁）
- E2E：构建后 `npm start`（3100）→ `npm run smoke` + `tests-e2e/practice.test.mjs tests-e2e/systems.test.mjs`（结果见 §13.6）


## 14. 4NT 关键张问叫 / 语义推断层 / 全流程双明手对照（2027-01-01，第二次收尾）

### 14.1 用户实测问题修复
- **现象**：`1NT-P-2C-P-2H-P-4NT` 在练习场被提示“不符合体系（HCP 8，拟合度 0.00）”；用户确认后同伴（双明手方）继续 Pass → 4NT 被 ALL Pass。
- **根因**：① `stayman_after_2h_2s` 的 4NT 问叫规则要求 16+ 点，8 点 5 张 ♥ 配合的手牌无定义；② 用户手动叫牌后未把 establishes/asking 写入知识（`doApply` 对 user 决策跳过 `applyInference`）；③ 没有任何 `4NT 问叫后的答叫` 状态与 App 侧 Blackwood 答叫规则；④ 已定义的落位后缀状态写死将牌为 ♠。
- **修复**：
  - `stayman_after_2h_2s`：4NT 只要求 4+ 张将牌配合；`rkcb` 开关开 → RKCB 1430 关键张问叫，关 → **Blackwood 问 A**（新增约定声明 `blackwood`，默认启用，14 约定 / 9 启用）；均带 Alert 与 establishes（asking/agreedSuit）。
  - 新增通用后缀状态 `gen_keycard_reply`（`... - 4NT - P - ?`，`when.asking_pending`）：按已约定将牌（S/H/D/C）自动答叫：RKCB 5♣=1/4、5♦=0/3、5♥=2 无 Q、5♠=2 有 Q（`keycards` 含将牌 K）；Blackwood 5♣=0/4 A、5♦=1、5♥=2、5♠=3（`aces`）。
  - `rkcb_place_after_5{c,d,h,s}` 改为按 `agreed_suit` 落位（5 阶止叫 / 6 阶小满贯 / 5♥、5♠ Pass），不再写死 ♠。
  - `doApply` 对所有决策（含用户手动叫牌）应用 `applyInference`，用户叫出的 4NT/约定能传达给同伴。
  - **语义推断层**（新 `packages/bridge-engine/src/semantics.ts`）：规则未命中时不再只有“未讨论”——`inferCallSemantics` 按 facts 推断通用含义（4NT+有配合=关键张问叫并建立 asking/agreedSuit；4NT 无配合=定量邀请；扣叫/新花/加叫/加倍/Pass 等）；`semanticKeycardReply` 在连规则都没有时仍能按手牌答叫（mode='semantic'）；`buildUserDecision` 未定义叫品会附“通用语义推断：…”并把 establishes 写入知识；`inferCallMeaning` 供 UI 预校验弹窗显示推断说明（不再只说“体系未定义”）。
  - **全流程对照发现并修复**：`gen_gf` 在 4 阶后仍不断叫最便宜叫品导致 7NT 滚雪球 → 新增 `highest_bid_level` 守卫：≤3 阶才叫 3NT/4NT/加叫，≥4 阶 `r_gen_gf_stop_pass` Pass 止叫（`highest_bid_level` 数组匹配）。
- 新增测试：`bridge-engine/tests/keycard.test.ts`（6）：8 点 4NT 被识别（Blackwood/RKCB 两种开关）、完整会话 1NT-2C-2H-4NT-5D-5H（4NT 不被 Pass）、RKCB 1430 答叫、语义推断/语义答叫安全网、UI 用 inferCallMeaning、无答叫规则体系下的 semantic 回退。

### 14.2 全流程 + 双明手对照（新增）
- 设计/用法/基线见 `12-flow-eval.md`；实现 `bridge-bench/src/flow.ts` + CLI `flow-eval` + 固定牌集 `golden/two-over-one-gf/flow-boards.json`（16 副）+ 测试 `flow.test.ts`（5，含真实 bridge-dds WASM 求解）。
- `scripts/fix-bridge-dds.mjs` + `postinstall`：修复 bridge-dds 1.4.0 在 Node ESM 缺 `.js` 扩展名导致无法加载的问题。
- 首份基线（`baselines/flow-report-v23.json`）：16 副，错误 0；定约分布 `2C×3, 1D×1, 1Dx, 1Sx, 1NT, 2H×2, 2D, 2Sx, 3H, 4H, 4S, 1Hx×2`；**PAR 命中 1/16（6.3%）**，相对 PAR 平均绝对偏差 **5.69 IMP**（总计 91），大输（≥8 IMP）4 副，NS 平均绝对分差 275。基线暴露的主要缺口：竞争叫牌/惩罚加倍/逃叫、成局与满贯判断。

### 14.3 最终数字（v23 第二次收尾后）
| 指标 | v22 基线 | 当前 v23 |
| --- | --- | --- |
| 状态 / 规则 / 约定 | 173 主 + 6 共享 / 876 / 13(8 开) | **195 主 + 6 共享 / 1038 / 14(9 开)** |
| 黄金集 | 6/6，fallback 步 20 | **6/6，fallback 步 1**，覆盖 19/1038 |
| BB 默认 / 全约定 | 298(53.5%) / 310(55.7%) | **374（67.1%）/ 382（68.6%）**，fallback 2.0%，errors 0 |
| 自对弈 120 副 | fallback 437/855 = 51.1%，无状态 350 | **fallback 24/908 = 2.6%，无状态 0**，degraded 66，errors 0 |
| 全流程 DD 对照（16 副） | —（无此管线） | **PAR 命中 6.3%，平均 5.69 IMP，大输 4 副** |
| 自动黄金（maxAttempts 300） | — | 985 候选 / 525 生成（**53.3%**）；shadowed 231、prefix 172、conv-off 41、unsat 16；引擎错误 0 |
| 性能 | 7.15 / 0.263 / 0.45ms | 15.66 / 0.374 / 0.5ms（均远低于门禁） |
| 测试 | workspace 94 + 站点 171 | **workspace 144 + 站点 171 全绿**；typecheck 通过；validate 6/6 |
| 门禁 `gap-gate.json` | — | **8/10 通过**；未过仍为 `bb.passRate 67.1 < 75`、`bb.allConventions.passRate 68.6 < 78` |

**未达目标/后续**：BB 通过率离 75% 仍差约 43 例（152 例独特组合序列待 M3 家族模板）；全流程 DD 基线很差（PAR 6.3%，5 副 1 阶加倍定约、漏成局/满贯），应优先修竞争叫牌与惩罚加倍体系；自动黄金覆盖 53.3% 仍低于 80%；全量 Z3 L1 未接门禁。


## 15. 第三批：200 副双场景 / 38×100 牌型基准 / 用户实测缺陷（2027-01-01，v24）

### 15.1 用户本轮反馈与修复

| 反馈 | 根因 | 修复 | 验证 |
| --- | --- | --- | --- |
| 截图：`P P 2C ... 4S P` 时点 Pass 被预校验拒绝，理由 `action 目标花色 NT（3 阶）没有合法叫品` | ① action 规则在 `when` 之前解析，且失败时用 `call:'P'` 占位；② 预校验把所有 `call=P` 候选都当成 Pass 规则，误把占位候选当 Pass 排除 | ① `when` 先判、action 后解析；失败候选加 `placeholder:true`；② 预校验/候选列表过滤 placeholder | `bridge-engine/tests/continuation.test.ts`：`does not let unresolved action rules pollute Pass candidates...` |
| 截图：2C 强开叫后 `4S-4NT-5C-6S-6NT` 乱叫 | ① `buildUserDecision` 的 `resolveContext` 没传 `sideState`，用户手动 2C/4NT 后 GF/agreed_suit 丢失；② 问叫答叫后 `asking` 未清除，伙伴反复当作待答叫；③ `gen_gf` 没有 4NT 关键张规则 | ① 用户决策也走 `sideStateOf`；② `EstablishState` 增 `answered`，`mergeEstablishes` 在答叫/问叫方再叫时清 asking；③ `gen_gf` 增加 `r_gen_gf_4nt_rkcb` / `r_gen_gf_4nt_bw`（agreed_suit 或伙伴高花 + 约定开关，带 Alert） | `continuation.test.ts`：`2C strong auction: 4NT after 4S is keycard, 5C reply, 6S signoff, partner must Pass (not 6NT)` |
| 截图：1D-P-1H-P-1NT-P-? 后 2H/3H 未定义 | `checkback_1nt` 只有 2C/2D（受双路重询开关门控）+4NT，没有自然应叫 | `checkback_1nt` 补 2M 止叫 / 3M 邀请 / 4M 进局 / 2NT 邀请 / 3NT / 2♠自然 / Pass；移除与之重复的 `resp_rebid_1c_1h_1nt`；重询规则受 `two_way_checkback` 开关控制 | `continuation.test.ts` 4 例（1D-1H、1C-1S、17 点 5♥ 选 3NT、2♥ 有定义但不满足 6-9 点） |
| 负加倍/重开叫加倍后开叫人/应叫人 Pass 掉，产生 1Dx/1Sx/1Hx | 缺 `1x-overcall-X-P-?` 与 `1x-overcall-P-P-X-P-?` 状态 | 新增 `gen_after_negx`（4 张套显式出套/自己套/无将）与 `gen_after_reopen_x`（未叫套/无将/罚放） | `continuation.test.ts` 2 例；flow 有敌手加倍 45→22 |
| 对方开叫并加叫到 2 阶后第四家不争叫 | 缺状态 | 新增 `gen_opp_raise`（5+ 套争叫） | `continuation.test.ts`：1S-P-2S → 3H |
| 1NT 争叫后双高花 6-5 运行时冲突 | `r_oc_1nt_2s_6` / `r_oc_1nt_2h_6` 同为 priority 171 | 2S 改 172，H 保持 171 | 38×100 牌型基准由 1 个有敌手错误 → 0 |
| Jacoby 2NT 默认关闭且描述为“问叫” | 约定定义 | 默认启用；描述改为“13+ 点、4+ 张将牌配合的约定性进局加叫（逼叫到局）”；`expanded.test.ts` 默认约定断言同步 | `continuation.test.ts` + `expanded.test.ts` |
| “12-14 点均型：1NT（后续可用双路重询）”写死 | 规则 explain 文案 | 去掉该文案；重询只在 `convention_enabled:two_way_checkback` 时命中 | 上述 checkback 用例 |
| PAR 显示 `3N-NS+2` 难懂 | 练习场自绘 Par 卡片直接拼原始串 | 练习场改用共享 `DdPanel`（`formatParContract` + `formatParScore`）并在 ParCard 增加读法说明：“3NT NS +2 = NS 主打 3NT 超 2 墩（11 墩），NS +460” | E2E practice：断言“最佳定约 · PAR”“读法：定约 + 主打方” |
| 双明手结果不能点击进入分析模式 | 练习场自己画的表没有 onPickContract | 练习场改用 `DdPanel` 可点击墩数格子；新增 `PracticeAnalysis` 模态：复用 `BridgeTable` + `useCandidateResults`，点击手牌逐张推演，上一张/重来 | E2E practice：点 dd 表格格子 → `practice-analysis-modal` → 关闭 |
| 推断面板在最下面不方便 | 页面底部区块 | 改为右侧抽屉 `inference-drawer`（含遮罩/关闭按钮），不占页面高度 | E2E practice：打开抽屉、关闭 |
| 首屏设置区交互乱、模板太多 | 分类按钮行 + 横向模板条占用高 | 发牌条件改为 **类别 → 条件** 两个级联下拉 + 随机牌 + 自定义条件；高级面板仍默认收起；展开态设置高度仍 < 340 | E2E practice |
| Alert 红色角标不协调 | `bg-rose-500` 白字 | 改为琥珀描边浅底角标（`border-amber-500/50 bg-amber-50 text-amber-700`） | E2E 仍检查 A 文本 |
| 体系校验过程不可见 | 只有保存时服务端校验 | 体系详情页新增「体系校验」面板：实时 `validateSystem`，通过/错误数 + 可展开 errors/warnings + stats | E2E systems：validation-panel/status/details |
| 规则森林不便看、缺少体系引导 | 无导览、无状态搜索 | 新增「学习模式（体系导览）」8 步（开叫→1NT 应叫→高花应叫→开叫人再叫→1m-1M-1NT→争叫→Stayman→4NT 问叫），可点步骤/查看规则；规则森林左侧加状态搜索 | E2E systems：system-guide/guide-step-4 |
| 练习场/体系开关配置看不到 | 后端有 `/api/admin/practice/settings`，前端无入口 | 管理后台新增「练习场配置」tab：`only admins / whitelist / all`、要求登录、白名单用户 ID、LLM 开关、引擎默认参数概览 | 构建通过；API 已有测试 |
| 用户手动叫牌/页面提示 | 见上 | `practice-workbench` 预校验过滤 placeholder，提示仍显示通用语义推断 | engine 测试 |
| 为什么 `(board)` / `(site)` 带括号 | Next.js 路由组（route group）：括号目录不进入 URL，用于给同一 URL 空间套不同 layout；`(site)` 带站点头尾，`(board)` 是全屏工作台布局 | 保留现状并解释 | — |

### 15.2 200 副 × 双场景全流程对照（`flow-report-v24.json`）

详见 `12-flow-eval.md` §3。核心：
- 固定牌集 16 → **200 副**（16 副一循环覆盖 4 庄位×4 局况；seed `flow-golden-*`）；场景扩为 **no-opponent（EW 自动 Pass）/ with-opponent（NS/EW 均引擎）**，共 400 次评估，错误 0。
- 无对手：Pass out 45、PAR 7/200（3.5%）、平均偏差 7.24 IMP、大输 90、fallback 0.4%。
- 有敌手：Pass out 1、加倍 22、PAR 7/200（3.5%）、平均偏差 7.45 IMP、大输 97、fallback 3.5%。
- 主要缺口：竞争叫牌后续、成局/满贯判断、惩罚加倍标准；不是抽样量问题（200 副已足够暴露系统性问题）。

### 15.3 牌型类别基准（38 类 × 100 副 = 3800 副，`14-deal-class-bench.md`）
- 命令 `npm run bench:deals`（`scripts/deal-class-bench.ts`），直接复用练习场 `PRESET_CATEGORIES`（6 类 38 个快捷牌型）。
- 结果：**3800/3800 生成成功，失败 0、无效 0；无对手错误 0、有敌手错误 0**；无对手 fallback 149/32654 叫品（0.46%），有敌手 fallback 896/31900（2.81%）；耗时约 11 秒。
- 本轮由此发现并修复 1 个运行时冲突（1NT 争叫后双高花 6-5），修复后复跑 0 错误。

### 15.4 最终数字（v24）

| 指标 | v23 | v24 |
| --- | --- | --- |
| 状态 / 规则 / 约定 | 195 主 + 6 共享 / 1038 / 14(9 开) | **197 主 + 6 共享 / 1061 / 14(10 开: +Jacoby 默认)** |
| 黄金集 | 6/6，fallback 1 | **6/6，fallback 1，覆盖 19/1061** |
| BB 默认 / 全约定 | 374(67.1%) / 382(68.6%) | **378(67.9%) / 381(68.4%)**，fallback 1.4%，errors 0 |
| 自对弈 120 副 | fallback 2.6%，无状态 0 | **fallback 28/939 = 3.0%，无状态 0，errors 0** |
| 全流程（200×2） | —（16 副：PAR 6.3%，5.69 IMP） | **PAR 3.5% / 7.24 IMP（无对手）；3.5% / 7.45 IMP（有敌手）** |
| 自动黄金 maxAttempts=300 | 985 候选 / 525 = 53.3% | 待复跑（体系规则增加后近似） |
| 性能 | 14.7ms / 0.37ms / 0.51ms | **13.73ms / 0.343ms / 0.46ms** |
| 测试 | workspace 144 + 站点 171 | **workspace 154 + 站点 171 全绿**；E2E practice+systems 8/8；smoke 20/20 |
| 门禁 `gap-gate.json` | 8/10 | **8/10**（未过仍为 BB 默认≥75、全约定≥78） |

### 15.5 诚实记录：仍未完成
- **打牌实战**：练习场目前接入的是“双明手分析模式”（可逐张推演四家牌、显示候选牌 DD 徽标），不是完整打牌练习（自由出牌 + 对手 AI + 赢墩/计分/下一副）。牌局工作台的 `play` 模式目前只按记录的牌谱走，不提供 AI 对抗。
- **BB 超集**：v24 67.9% 仍不是超集（261 contexts vs 197+6）；151 例 NO_RULE 待上下文补齐，见 `13-bb-parity-analysis.md`。
- **全流程 PAR**：3.5% 仍低，竞争叫牌/惩罚加倍/满贯是主攻；尚无 PAR 门禁。
- **仲裁接入**：`chooseBidAsync` 接口在，但 UI/自对弈仍未注入 solver/sampler。
- **自动黄金/全量 Z3**：未接门禁（原计划 M4）。

## 16. v27–v28：2/1 恢复 13+、同伴按叫品理解、1m 邀请续叫（2027-01-02）

- 纠正 v26 把标准 2/1 改成 12+ 并写入 shows 的错误。体系约定仍是 13+；同伴看不见手牌，shows/Alert 按 13+ 传播。
- 用户叫出体系已定义叫品时，即使手牌不够，仍按该叫品正常含义写入 shows/establishes/alert。
- v28：1♦ 后 11-12 点 6+ 梅花走 3♣ 邀请（不再软套 3 张红心叫 1♥）；补 1m 后 2NT/3♣/3♦ 邀请的开叫人再叫。
- 实测：`npm run workspace:test` **173** 通过（bench 20 / constraints 16 / core 13 / deal 12 / engine 69 / solver 7 / system 36）；`npm test` **171** 通过；`workspace:typecheck` 与 `typecheck` 通过。
- v28 基线 `baselines/baseline-v28.json`：BB **385/557 = 69.1%**（全约定 388/557 = 69.7%，fallback 38.2%，errors 0）；NO_STATE 132；自对弈 fallback 843/1305 = 64.6%；黄金 6/6。

## 17. v31 实测（2027-01-02）

- 规则编辑：D37 E2E 通过。管理员改规则后，练习页重发使用新规则，保存记录的体系版本为新版本。
- 基线 `baselines/baseline-v31.json`：BB 450/557 = 80.8%，全约定 453/557 = 81.3%，fallback 0，errors 0；自对弈 fallback 0；`gap-gate` 10/10。
- Redeal：`baselines/redeal-v31.json`，三组各 5000 副分布一致，75 副 DD 与 endplay 一致。
- D34：固定 200 副 5.42 vs 5.495，独立 200 副 5.04 vs 5.23，均 `equalOrBetter`。400 副验证集 5.225 vs 4.66，损失差 CI [0.19, 0.94]，未过线。不能据此宣称叫牌已达到 BridgeBidder。

## 18. v44：一阶开叫统一 12+（2027-01-02）

- 按用户确认口径：一阶开叫（1♣/1♦/1♥/1♠，含 1♥ 长套与 1♦ 4432）为 12-21 点；2/1 应叫仍为 13+，同伴只按叫品的体系含义理解（12 点开叫被同伴视为 12+，11 点用户开叫也按 12+ 传播并标条件偏差）。第四家 11 点不再轻开叫。
- 实现：生成器 `v44` 补丁 + `r_open_pass` 改为 0-11；黄金样例 `open-1h-limit-raise` 开叫手牌改 12 点并更新后续（6/6 通过）。
- 测试：`generator.test.ts` 新增开叫 12+ 断言；`continuation.test.ts` 新增 3 条（11 点 Pass、12 点开 1♠、用户 11 点开叫按 12+ 传播）。
- 未做：v44 尚未重跑 BridgeBidder 六组配对与 flow 全流程；此前 v34 数字只代表 v34。
