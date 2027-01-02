---
id: PD-001-07
title: D-001 · 规则覆盖与体系补全方法论（从打补丁到可收敛的工程流程）
status: active
parent: D-001
created: 2026-12-31
last_updated: 2026-12-31
---

# D-001 · 规则覆盖与体系补全方法论

> 起因：多次出现“用户报一个具体叫牌不行 → 查一下 → 补一条规则/状态”的循环（1♦-2♣ 未定义、弱二 7 张套被拦、1♥-2♥ 后续无状态、1NT/2NT 开叫找不到……）。这类症状是**状态模型与覆盖验证缺失**的表象，继续按单例补丁无法收敛。本文定义问题、数据与工程方案。

## 1. 先用数据说话（2026-12-31，体系 v21：173 主状态 + 6 共享状态 / 876 规则）

新增工具：`npm run analyze:gaps`（`packages/bridge-bench/src/gaps.ts`，CLI 子命令 `gap-report`）。

**（a）BridgeBidder 557 场景（本地临时语料，仅评测）**

- 通过 298（53.5%），失败 259。
- 失败归因：**`NO_STATE` 169（65.3%）**、`PRIORITY_BEAT` 37、`NO_RULE_FOR_ACCEPTED` 25、`CONVENTION_DISABLED` 17、`REQUIRES_OR_WHEN_EXCLUDED` 11。

**（b）我方引擎自对弈抽样（120 副随机牌，855 个叫品）**

- `fallback` 437（**51.1%**）；其中 **350 个（占全部叫品 41%）落在 `(no state)`**，即叫牌序列没有匹配到任何状态；其余集中在 `overcall_1x`（对方开叫后第 4 家/争叫位的 Pass 兜底）与 `st_1nt_overcall`。
- fallback 最多的局面尾段：`1S`/`1D`/`1H` 开叫后的争叫位、`P 2S P P`、`P 1NT P P`（缺 `1NT - P - P - ?` 平衡状态）、`1C 1D 1H`（争叫后应叫人再叫之后的第 4 家）、`1H P 1S P 2C P` 等。

**结论**：瓶颈不是“少几条规则”，而是 ①**按精确叫牌序列枚举状态**在 3 轮以后与竞争叫牌里组合爆炸；②**缺状态直接等价于未定义**，没有兜底与说明；③**没有覆盖率/语义门禁**，问题只能靠人肉发现。

## 2. 根因（架构层，不是个案）

1. **状态寻址模型**：`pattern` 是带少量通配的精确序列；角色（开叫/应叫/争叫/争叫同伴）靠全局 `facts` 在规则 `when` 里判，但状态本身仍按序列枚举。轮次越深、竞争分支越多，状态数指数增长（目前 173 个仍漏大量常见序列）。
2. **规则表达能力**：规则输出固定叫品 token，无法表达“加叫同伴最后花色到 3 阶”“不高于 3NT 的最便宜套”这类**上下文动作**；所以通用状态难以覆盖深层局面，只能逐序列写死。
3. **校验只看结构**：`validateSystem` 只查悬空 child、重复规则、Alert、冲突等；不查「每条规则在 `requires` 边界内外是否如描述」「开叫规则是否覆盖全部牌」「约定叫关闭后是否有自然替代」「状态是否有 Pass/默认」。
4. **没有缺口工作清单与回归门禁**：只有 6 条黄金样例；BridgeBidder 557 场景靠临时脚本跑；没有 `no_state_rate` / `fallback_rate` 门禁，无法阻止回归。

## 3. 方案：四个支柱

### A. 状态解析模型 v2（从“序列枚举”到“角色上下文 + 通用状态”）

- **A1 状态匹配加入角色/关系**：状态可声明 `actorRole`（opener/responder/overcaller/advancer/…) 与 `when` 谓词（同伴最后叫品类别、是否竞叫、是否逼叫中、轮次）；同一序列下不同座位不再误用同一状态（例如 `1X - P - ?` 的“应叫人”与“第 4 家”区分）。
- **A2 通用兜底状态（suffix 通配 `...`）+ 上下文动作**：在精确状态（anchored）之下加少量高优先级后缀状态，如：
  - `... - P - ?`（无竞争续叫兜底）
  - `... - X - ?`、`... - (1X) - ?` 等竞争兜底
  规则动作扩展为 `call | action`：
  - `raise(partnerSuit, level?)`、`rebid(mySuit)`、`cheapest(denom?)`、`pass`、`double`、`cue(opSuit)` 等，由引擎按当前 facts（谁的套、是否配合、叫牌阶数、合法叫品）算出具体叫品；
  - 兜底规则必须显式标注 `fallback` 来源，解释与告警仍走同源。
- **A3 精确状态优先**：anchored 状态仍是主路径（可解释、可测试、可 Alert）；通用状态只接住原本 `(no state)` 的长尾，并用 `facts` 限制行为范围（如 partner 已叫过花色且我有 3+ 支持才加叫）。

### B. 规则/状态由“家族模板”批量生成

- 把常见结构写成声明式家族，一次性生成全部变体并保证完备性，不再手写单个状态：
  - 开叫族：`1m/1M - 1M/1NT/2x - 开叫人再叫 - 应叫人再叫`（含邀请/接受/止叫三分支）；
  - 竞争族：`1X - (overcall) - ?`、`1X - (overcall) - P - ?`、`1X - (overcall) - 应叫 - 再争叫 - ?`、平衡/加倍后续；
  - 满贯族：Agreement → RKC 问/答 → 定约落点（按将牌 × 答叫枚举）。
- 生成器（`packages/bridge-system/scripts/` 或带 `--check` 的构建脚本）产出 JSON 并 commit；CI 校验生成结果与 JSON 一致（禁止手工改生成物）。
- 每个家族自带：`Pass/止叫`默认规则、与约定开关成对的“关闭时的自然替代”、children 连通性。

### C. 验证门禁（结构 + 语义 + 覆盖率 + 自动黄金）

1. **`validateSystem` 语义检查新增**：
   - 开叫覆盖抽样：10000 手随机牌至少每手有一条硬命中的开叫规则（或显式 Pass 规则）；
   - 状态完整度：每个状态必须有 `description`，至少有 Pass 规则或显式声明“无 Pass 是设计决定（如问叫答叫）”；
   - 约定开关一致性：带 `convention` 的规则在约定关闭时必须有同状态的非约定替代，或状态标记 `requiresConvention`；
   - 规则 `requires` 边界 vs 说明一致性检查（见下条自动黄金）。
2. **自动黄金生成器**（`bridge-bench`）：
   - 由每条规则的 `requires` 生成正例（满足）与边界反例（min-1 / max+1 / 6 vs 7 张 / 花色短 1 张），用约束发牌采样成合法牌局 + 前置叫牌路径（来自 children 反推），跑 `validate-systems`；
   - 解决“规则写 max:6、说明与模板写 6+”这类只靠人眼发现不了的不一致；目标：**每条规则至少 1 正 1 反**。
3. **缺口门禁**（`npm run analyze:gaps -- --gate`）：
   - 指标：`selfPlay.noStateRate`、`selfPlay.fallbackRate`、`bb.NO_STATE`、`bb.NO_RULE_FOR_ACCEPTED`、`bb.PRIORITY_BEAT`、`bb.passRate`；
   - 阈值写入 `gap-gate.json`，超阈值 CI 失败；防止这次修完、下次又退化。
4. **解释快照 / 属性测试**（后续）：软拟合/仲裁稳定性；Z3 静态可满足性分析（L08）。

### D. 数据驱动的补全流程（闭环）

每次迭代固定四步，不再“用户报一个问题改一个”：

1. 跑 `npm run analyze:gaps`，按 **类别 × 状态/序列族** 聚类出 top 工作项（不是按单条场景）。
2. 判断属于哪个家族模板（A/B 层）；用模板/通用状态成族修复；单条特例只在它确属该规则边界时改 `requires`，并同时补自动黄金正反例。
3. 跑门禁：`workspace:test`、`validate:systems`、`analyze:gaps --gate`、`smoke`、E2E；更新覆盖仪表盘。
4. 在 `04-testing-report.md` 记录指标变化（no-state 率、fallback 率、BB 通过率、规则正反例覆盖率）。

## 4. 里程碑与验收指标

| 里程碑 | 内容 | 验收指标（目标） |
| --- | --- | --- |
| M1 工具与门禁（进行中） | gap-report（已完成）+ `validateSystem` 语义检查 + 自动黄金生成器 + `gap-gate.json` | 黄金每规则正反例 100%；开叫覆盖抽样 0 漏洞；门禁接入 npm script |
| M2 状态模型 v2 | 角色/关系谓词 + suffix 通用状态 + 上下文动作（raise/rebid/cheapest 等） | 自对弈 no-state fallback 从 41% → **< 5%**；总 fallback < 10%；BB `NO_STATE` 169 → < 30；BB 通过率 ≥ 75% |
| M3 家族模板补全 | 开叫/应叫/竞争/满贯家族生成器落地，替换手写状态；约定关闭替代规则齐全 | BB 通过率 ≥ 85%；`NO_RULE_FOR_ACCEPTED` / `PRIORITY_BEAT` 明显下降；黄金覆盖全部规则 |
| M4 引擎高级层与验收 | 模拟仲裁接入、软拟合调参（tune-engine）、corpus-gate、Z3 静态校验、Redeal 对拍、stg 验收 | BB 通过率 ≥ 90% 且 fallback < 5%；Redeal 有实测数字；stg E2E 全绿 |

## 5. 当前状态与下一步（2026-12-31 23:55）

- 已完成：`analyze:gaps`（`packages/bridge-bench/src/gaps.ts` + `npm run analyze:gaps` + CLI `gap-report`），已跑出本文第 1 节数据。
- 下一步（按 M1 → M2 顺序，不再先做单例补丁）：
  1. `validateSystem` 增加语义检查（开叫抽样覆盖、状态 Pass/声明、约定关闭替代）；
  2. 自动黄金生成器（requires 正反例 + children 反推前置路径）；
  3. `gap-gate` 门禁；
  4. 状态模型 v2 设计细化（`07` 附录：`actorRole` / `when` 谓词 / action 规范）并实现，先接住自对弈 `(no state)` 占 41% 的长尾。

## 6. 除缺口分析器之外，还要优化的（2026-12-31 深夜盘点）

按“影响叫牌质量 → 性能体积 → 工程可复现”排序，全部有代码/实测依据，不是猜测。

### P0 正确性（直接影响叫牌结果）

| # | 问题 | 证据 | 怎么改 |
| --- | --- | --- | --- |
| P0-1 | **软拟合 / 模拟仲裁是死路** | `packages/bridge-engine/src/index.ts` L360-420：硬匹配未中后，软分 < `fastThreshold(0.9)` 的候选只设 `modeDetail.degraded=true`，随后直接落 `fallback -> Pass`；`mode: 'soft'/'arbitrated'` 几乎不会出现；`solver/sampler` 未参与 `chooseBid` | 仲裁真正接 `SolverPort/SamplerPort` 比较候选；无 solver 时降级为“软分最高者”并标 `soft`（阈值可配）；阈值/权重走后台设置与 tune-engine |
| P0-2 | **when 事实太弱且语义模糊** | `facts.ts`：`my_role` 只要自己叫过牌就返回 `rebidder`，分不清“开叫人再叫 / 应叫人再叫 / 争叫人再叫”；`partner_suit` 取同伴最后一次花色叫品（会取到第二套或约定叫），不等于“同伴开叫套/已约定将牌”；无 `my_last_call` 的解析属性、无对手争叫花色/阶数 | facts v2：细化角色、`suit_of(call)`、`partner_opened_suit`、`opp_suit/opp_level`、`agreed_suit` 走 establishes；规则随之去序列化，反哺 M2 的通用状态 |
| P0-3 | **约定关闭无自然替代** | gap-report：BridgeBidder 557 失败里 `CONVENTION_DISABLED` 17 例（关 Stayman/转移/负加倍后同一局面无规则可命中） | 每个约定规则带自然替代（`when convention_disabled` 或家族模板成对生成）；`validateSystem` 检查“被约定门控的 call 无替代” |
| P0-4 | **状态歧义即抛错，无消解策略** | `resolveContext` 同特异性不同状态直接 `AmbiguousContextError`；M2 加通用后缀状态后重叠会更频繁 | 特异性 > 角色/关系谓词 > 通用度消歧；`validateSystem` 静态检测可重叠状态对 |

### P1 性能与体积（已实测）

| # | 问题 | 证据 | 目标 |
| --- | --- | --- | --- |
| P1-1 | **体系详情页过重** | `/systems/two-over-one-gf` HTML **690 KB**；`/api/systems/two-over-one-gf` 248 KB：整份 876 条规则 JSON 进 RSC payload，且 173 个状态树节点 + 图节点全量渲染 | 首屏 HTML < 150 KB：只传选中分支规则（其余按需 fetch）；图默认画主树 + 按层展开 |
| P1-2 | **服务端重复解析** | `generateMetadata` 与页面各调一次 `getSystemDetail`（每次 `normalizeSystemDoc` + `statsOf` 再 `JSON.parse`）；`listSystems` 对每个体系都 `JSON.parse` 算统计 | 按 `(id, version, updated_at)` 内存缓存解析结果；统计落列或缓存 |
| P1-3 | **loadSystem 重复构建** | 实测 `loadSystem` **23.6 ms/次**；练习台每次发牌、切约定叫都重建；`chooseBid` 仅 0.22 ms，不是瓶颈 | 按 `(doc.version + overrides digest)` 缓存 LoadedSystem |
| P1-4 | **发牌器无性能/对拍基准** | 没有约束发牌耗时/拒绝率/不可满足解释的指标；Redeal 未实测 | bench 增加发牌指标；不可满足时结构化定位冲突约束 |

### P2 工程与体验

1. **对拍基线不可复现**：`tmp/bb-compare.ts` + `/tmp/bb-scenarios.json` 是临时产物，仓库里跑不了。应做成 `bridge-bench` 的 `--bb` 数据源（按 URL 下载或本地路径，缓存目录 gitignore，不拷仓库文件）并接入 `analyze:gaps --gate`。
2. **测试结构**：E2E 7 例且都依赖管理员密码；缺游客/白名单/记录页/匿名体系/移动端；没有覆盖率阈值、属性测试（约束/发牌/叫牌不变量）、性能回归测试。
3. **记录与恢复**：记录页固定 `limit: 50` 无分页/筛选/回看详情；刷新丢失未完成局；游客无 IndexedDB。
4. **体系可读性**：规则森林图 173 节点需要横向滚动多屏，缺按层折叠/聚焦；规则编辑仍只有 JSON（阶段 3 可视化编辑器）。
5. **可观测性**：fallback 率、歧义、仲裁降级没有结构化记录与体系级报表，调优只能靠离线脚本。

### 与里程碑的对应

- P0-1 / P0-2 / P0-4 → 并入 **M2**（状态模型 v2 + facts v2），P0-1 的 solver 部分并入 M4。
- P0-3 → 并入 **M3**（家族模板带替代规则）。
- P1-1 / P1-2 / P1-3 与 P2-1 是独立小改造，可在 M1/M2 之间插入，先做 P1-2/P1-3（低风险）再动 P1-1。
- P2-2 / P2-3 / P2-5 跟着每轮验收补，不另开大工程。

## 7. 准备完成（2027-01-01，下一轮大重整前）

- 设计定稿：`08-v2-refactor-design.md`（范围、基线、验收门槛、facts v2 / state v2 / action DSL / 裁决降级 / 校验 / 自动黄金 / 门禁 / 迁移顺序 / 风险）。
- 需求↔测试审计：`09-test-traceability.md`（D1–D41 逐条映射 + TDD 先行测试清单）。
- 基线工具：`npm run analyze:baseline` / `npm run analyze:diff`，快照 `baselines/baseline-v21.json`（BB 298/557=53.5%，fallback 49.7%，soft/arbitrated 均为 0；自对弈 fallback 51.1%，无状态占 80.1%）。
- 对拍语料可复现：`node scripts/fetch-bb-corpus.mjs` → `.cache/bb-corpus/bb-scenarios.json`（557 场景，不入库）。
- 约束：`AGENTS.md` 与项目记忆已写入 TDD + 需求对应硬约束；本轮起每个测试文件标注需求编号。

## 8. 能力基线与前置梳理（2027-01-01，核实后）

- 新增 `10-capability-baseline.md` + `capability-inventory.json`（50 项：BB 32 / Redeal 18；done 13 / partial 21 / missing 16）+ 自检脚本 `scripts/check-capability-inventory.mjs`。
- 独立复核外部审阅：确认 6 条非法规则、300 副 fuzz 非法 9 副(3.0%)/冲突 2 次、12 对同状态同优先级、57 条禁用约定无替代、18 条 CHILD_PATTERN_MISMATCH 告警、黄金覆盖 18/876、`preferBalanced` 死配置；BB 53.5% 不变。
- 在 08 增加 **Step 0 止血**（6 项，先写失败测试），排在 M1 之前。

## 9. Step 0 止血完成（2027-01-01）

- 先测试后实现：新增 `rule-legality`、`legality`、`inference` 测试 + expanded/deal/system 扩展（共 +10 用例），全部先红后绿。
- 关闭：6+2 条非法静态规则（`RULE_CALL_ILLEGAL` 接入 validateSystem）、引擎 legalCalls 过滤与 autoCall 校验、2 类同优先级冲突（12 对→0）、多分支 `partner_last_call` 守卫（`rebid_*_2x`、`weak2_cont_*_newsuit`）、`when` 数组匹配 bug、`preferBalanced` 死配置。
- 验证：300 副独立 fuzz 非法 0 / errors 0（修前 9/2）；`workspace:test` 94、`npm test` 171、`validate:systems` 6/6；基线 v22 相对 v21：BB 298/557 不变、自对弈 fallback 51.1% 不变、degraded 20→18。
- 下一步：M1（golden prefix/autogolden、gap-gate、L0 约定矩阵、L1 Z3 冲突/gap/死规则、L2 分支覆盖审计）→ M2（facts v2 / state v2 / action / 裁决降级）。
