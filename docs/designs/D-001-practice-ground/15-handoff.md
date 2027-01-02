---
id: PD-001-15
title: D-001 · 15 交接文档（给下一个模型/工程师）
status: active
parent: D-001
created: 2027-01-01
last_updated: 2027-01-02
---

# D-001 · 15 交接文档（Grok / 其他模型接手用）

> 读这一份就够了；细节再按「必读文件」跳转。**当前代码在 `feat/practice` 分支，全部改动未提交**（按约定等你确认后再 commit）。
> 本地 3100 服务用于验收；最新代码需按下面「构建与启动」重新 build/start。

## 1. 当前状态一句话

- 练习场 UI / 体系库 / 规则编辑 / 双明手分析 / 流程已可用；**系统 v31**（222 主状态 + 6 共享 / 1471 规则）。标准 2/1 约定是 **13+**，一阶开叫 **12+**（v44）；同伴只按叫品的体系含义理解，不看叫牌人实际手牌。1NT 开叫允许 5332 的 5 张高花。
- 对照目标（用户硬要求）：**发牌器 ≥ Redeal、叫牌 ≥ BridgeBidder**。Redeal 三组分布与 DD 对拍已通过。叫牌在两组各 200 副上不劣于 BB，但 400 副验证集仍劣于 BB，**不能宣称叫牌已达到或超过 BridgeBidder**。**打牌实战（自由出牌 + 对手 AI）尚未实现**。
- 最新可信指标（v31，2027-01-02 实测）：
  - BridgeBidder 557 场景：**450/557 = 80.8%**；全约定叫 **453/557 = 81.3%**；fallback 0；errors **0**。`gap-gate.json` 10 项通过。
  - 自对弈 120 副：1064 叫品，**fallback 0**，errors **0**。
  - 黄金集：6/6；覆盖规则 23/1471。
  - D34 配对：固定 200 副 5.42 vs BB 5.495，独立 200 副 5.04 vs 5.23，都只是 `equalOrBetter`，置信区间跨过 0，`superior: false`。400 副验证集 **5.225 vs 4.66**，未过线。测试集数量和对照结论见 `16-bench-report.md`。
  - 基线文件：`baselines/baseline-v31.json`、`baselines/redeal-v31.json`。
  - 体系规则：所有者/管理员可在 `/systems/[slug]` 编辑单条规则并保存新版本；预置体系对普通用户只读。练习开始时锁定体系版本，保存记录写入该版本。
  - 发牌：Shape 代数（`+`/`-`/`balanced`/`semibalanced`）、SmartStack、与 Redeal 同约束 15-17 均型分布对照已落地。
  - 约束发牌：38 个快捷牌型 ×100 副基准（`npm run bench:deals`）v26 实跑：3800/3800 生成、无效 0、错误 0；无对手 fallback 2426/33592 叫品（7.2%），有敌手 fallback 24174/40177（60.2%）——同样暴露竞争局面状态缺口。
  - 全流程 DD 对照：`baselines/flow-report-v24.json` 是 **v24、200 副×双场景**（PAR 3.5%，7.24/7.45 IMP，有敌手 22 加倍）；**v25/v26 改 fallback 后尚未重跑**，接手后先跑。

## 2. 仓库与命令

工作目录：`/Users/bingqing.liu/Desktop/Private/projects/github/hayato`

```bash
git branch --show-current                 # 必须是 feat/practice；新分支规则见 AGENTS.md
npm run -s workspace:typecheck
npm run -s typecheck
npm run -s workspace:test                 # 167
npm test                                  # 171（23 文件）
npx vitest run --dir packages/bridge-engine
npm run -s build:systems                  # 运行 packages/bridge-system/scripts/build-2-1gf.ts；改规则后必跑，版本号 +1
npx tsx packages/bridge-bench/src/cli.ts validate-systems
npx tsx packages/bridge-bench/src/cli.ts baseline --out docs/designs/D-001-practice-ground/baselines/baseline-v27.json
npx tsx packages/bridge-bench/src/cli.ts gap-report --json
npx tsx packages/bridge-bench/src/cli.ts gate docs/.../baseline-v26.json --gate gap-gate.json
npm run flow:eval -- --file packages/bridge-bench/golden/two-over-one-gf/flow-boards.json --modes no-opponent,with-opponent --out .../flow-report-v26.json
npm run bench:deals                       # 6 类 38 模板 ×100 副
npm run build && npm start                # 3100；E2E: node --test --test-concurrency=1 tests-e2e/practice.test.mjs tests-e2e/systems.test.mjs
```

注意：
- **不要手改 `packages/bridge-system/systems/two-over-one-gf.json`**：它由 `scripts/build-2-1gf.ts` 生成（幂等补丁脚本，读入当前 JSON 再补丁）。改规则改生成器，跑 `npm run build:systems`，同步改 `tests/generator.test.ts` 的版本断言。
- 生成器目前以当前 JSON 为基线：`doc.version = 26`；移除状态用 filter（例如 `gen_any` 已移除）；新增状态用 `upsertState`。
- `bridge-dds@1.4.0` 需要 `scripts/fix-bridge-dds.mjs`（postinstall 已配置）；`node_modules` 损坏时重跑 `node scripts/fix-bridge-dds.mjs`。
- `.cache/bb-corpus/bridgebidder`、`.cache/redeal` 仅本地缓存，不入库；`.cache/bb-corpus/bb-scenarios.json` 是 BB 557 场景。

## 3. 代码地图（最常改的文件）

| 模块 | 文件 | 说明 |
| --- | --- | --- |
| 约束/发牌 | `packages/bridge-constraints/src/{types,shape,eval,registry}.ts`、`packages/bridge-deal/src/index.ts` | 约束 DSL（hcp/suitLength/shape/holds/eval/ref/seat/and/or/not）；shape 兼容 Redeal `T/J/Q/K`；新增 evaluator `stoppers/semiBalanced/suitQuality`；predeal 兼容 `N: - KQJT62 T9876 84`；`DealSpec.accept` 回调可用 |
| 体系/规则加载 | `packages/bridge-system/src/{types,facts,system,legality,pattern}.ts` | facts v2、state.when/priority、action DSL、validateSystem（L0 校验）、matchKey 去前导 Pass |
| 体系生成器 | `packages/bridge-system/scripts/build-2-1gf.ts` | 所有规则补丁/新增状态都在这里；v26 加了 `gen_simple_raise_cont`、`rebid_1s_2s` 的 3H/3D/3C 试探、移除 `gen_any`；v27 把标准 2/1 恢复为 13+，shows/Alert 写体系含义 |
| 引擎 | `packages/bridge-engine/src/index.ts` | `chooseBid`（硬匹配→软拟合→语义→自然 fallback→仲裁）、`buildUserDecision`、`applyInference`、`chooseBidAsync`、`sampleConsistentDeals`、`createAuctionConsistentSampler` |
| 自然 fallback | `packages/bridge-engine/src/fallbacks.ts` | 代码级自然 fallback：Pass/加叫分档/新花/无将/GF 落位/quiet；模式 `fallback` + `isFallback` |
| 语义层 | `packages/bridge-engine/src/semantics.ts` | 未定义叫品通用语义推断 + 4NT 答叫安全网（Blackwood/RKCB） |
| 基准/门禁 | `packages/bridge-bench/src/{flow,baseline,gaps,formal,gate,autogolden,cli}.ts` | 200 副×双场景 flow、baseline、gap-report、Z3 L1、gap-gate、autogolden |
| 牌型基准 | `scripts/deal-class-bench.ts` | 6 类 38 快捷牌型×100 副生成+双场景叫牌；输出 `14-deal-class-bench.md` + JSON |
| 练习场 UI | `src/components/practice/{practice-workbench,deal-condition-editor,deal-condition-model,practice-analysis}.tsx/ts` | 级联发牌条件、DdPanel 集成、点击 DD 格进入分析模态、推断抽屉、预校验（过滤 placeholder）、用户条件偏差标签 |
| 体系 UI | `src/components/systems/{system-explorer,rule-forest-graph}.tsx` | 校验面板、学习模式 8 步、状态搜索、规则树/图、约定开关、JSON 编辑 |
| 后台 | `src/components/admin/admin-practice.tsx`、`src/components/admin/admin-console.tsx` | 练习场配置 tab（admins/whitelist/all、requireLogin、白名单 ID、LLM 开关） |
| 共享牌桌 | `src/components/board/{bridge-table,dd-panel,auction-table}.tsx` | Alert 已改琥珀角标；ParCard 加读法说明；练习场复用 |
| E2E | `tests-e2e/{practice,systems}.test.mjs` | 8 例；依赖本地 3100 与管理员密码 |
| 文档 | `docs/designs/D-001-practice-ground/01..15` | 13=BB 对照；12=flow；14=牌型基准；04=测试报告 §15；09=需求↔测试 |

## 4. 本轮已实现（v24–v26）

### 4.1 BridgeBidder 四个机制的落地程度
1. **负向推理**：`chooseBid` 的 `derivedDenies` 从「只取更高优先级且有 shows 的规则取反 shows」改为 **对同 context 所有 when 成立、优先级更高、被跳过的规则取 `negate(requires)`**（无 requires 退回 shows；`derivedDenies:'soft'` 记 soft；`'off'` 可关；上限 16 条）。测试：`bridge-engine/tests/bb-parity.test.ts`（strong/soft 两个用例，`evaluate(derived.constraint, handView)` 验证）。仍缺：跨 context 否定、把 denies 用于软拟合/采样对手约束。
2. **代码级自然 fallback**：新增 `fallbacks.ts`，`chooseBid` 无硬/软候选时调用；生成 Pass/加叫（分档，强牌不落便宜加叫）/新花（4+ 张、1–3 阶）/无将（均型点力区间）/GF 落位（4H/4S/3NT/最便宜合法）/quiet（己方已到局不发明加叫）。返回 `mode:'fallback'`、`isFallback:true`、`exclusion.stage='undiscussed'`、`explain` 以「自然 fallback：」开头。**已从体系删除 `gen_any`**，所以未覆盖局面真的走 fallback（自对弈 fallback 从 3% 升到 64.7% 是覆盖缺口的真实暴露）。
3. **叫牌一致采样**：`sampleConsistentDeals` + `createAuctionConsistentSampler`（`index.ts`）。固定我方手牌，随机发其余 39 张；用 `createSession(userSeat=seat, mode='with-opponent')` 从头重放叫牌：搭档座位必须由引擎 `chooseBid` 复现实际叫品（不一致拒绝）；我方/对手按实际叫品 `apply`；搭档 shows 预筛选；复现用 `degradeToSoft:false` 保证确定性 fast-path；带 seed/timeBudget/maxAttempts，耗尽标 `degraded`。测试：`bb-parity.test.ts`（8 副接受、不可复现 `7NT` 0 接受）。
4. **DD+IMP 仲裁**：`chooseBidAsync(req, {solver, sampler})` 已存在；新测试 `bridge-bench/tests/arbitration-integration.test.ts` 用 **真实 bridge-dds WASM + 一致采样 + chooseBidAsync** 跑通（不靠 fake solver）。**仍未接入 UI/自对弈**：`session.autoCall` 是同步的，练习场/flow 仍走同步 `chooseBid`；下一步需要 `autoCallAsync`/worker 或把同步 fast path + 异步仲裁封装到 web worker。`chooseBidAsync` 当前只在 `mode==='soft' && degraded` 时触发；BB 是 fast path 不明确（margin < 0.25）就进仲裁，需要扩展触发条件。

### 4.2 规则修复（v24–v26，均有测试）
- Pass 预校验误报：action 规则解析移到 `when` 之后；失败/被 when 排除的 action 候选加 `placeholder:true`；UI `callChecks`/弹窗过滤 placeholder。测试 `continuation.test.ts`（GF 4S 后 Pass 是硬命中候选、4NT 关键张是建议）。
- 2C 强开叫乱叫：`buildUserDecision` 也传 `sideState`；`EstablishState.answered` + `mergeEstablishes` 处理问叫生命周期（答叫后/问叫方再叫后清 asking）；`gen_gf` 增加 4NT Blackwood/RKCB 规则（17+、agreed_suit 或伙伴高花、Alert）。测试 `continuation.test.ts`（2C-...-4S-4NT-5C-6S，N 必须 Pass、不得 6NT）。
- 1m-1M-1NT 续叫：`checkback_1nt` 补 2M 止叫 / 3M 邀请 / 4M 进局 / 2NT / 3NT / 2♠自然 / Pass；重询 2C/2D 受 `two_way_checkback` 开关门控；删除重复的 `resp_rebid_1c_1h_1nt`。测试 4 例（含 17 点 5♥ 选 3NT）。
- 负/重开叫加倍被 Pass 成 1Dx/1Sx：`gen_after_negx`、`gen_after_reopen_x`。测试 2 例。
- 对方加叫后争叫：`gen_opp_raise`。测试 1 例。
- 简单加叫后 3H 进局试探（用户截图 `1S-P-2S-P -> 3H`）：`rebid_1s_2s` 加 3H/3D/3C 试探（160/159/158），generic `gen_simple_raise_cont` 覆盖 1H-2H。测试 1 例。
- 1D-P-2C：标准 2/1 **保持 13+**（`r_1d_2c` 允许 4+ C，其余 5+）。v26 曾误把门槛改成 12+ 并写进 shows，已在 v27 纠正。同伴看不见手牌，只按叫品的体系含义理解。用户叫出体系已定义的叫品时，即使手牌不够门槛，仍按该叫品正常含义传播 shows/establishes/alert（`mode:'user'`、`modeDetail.gap='outside-rule'`）；叫牌人自己能看见手牌，UI 可提示条件偏差。引擎选叫仍要求 13+ 才硬命中标准 2/1。
- Jacoby 2NT 默认启用 + 描述改“约定性进局加叫”；双路重询文案去除。
- 1NT 争叫后双高花 6-5 冲突：`r_oc_1nt_2s_6` 172 / `r_oc_1nt_2h_6` 171（由 38×100 基准发现）。

### 4.3 发牌器 vs Redeal（已对齐 / 未对齐）
已对齐：
- 约束 DSL 覆盖 HCP、四门长度、shape（含 `x/*`、括号任意排列、**T/J/Q/K = 10–13**）、holds（all/any）、eval、ref、seat、and/or/not；比 Redeal 的 `accept` 函数更适合规则化。
- 预置牌：兼容原 `S: SA SK SQ` 与 **Redeal 语法 `N: - KQJT62 T9876 84`**（4 组花色的部分牌）；`fixedCards`；`accept` 回调（TS 编程）。
- 评估器 18+：hcp/controls/quickTricks/ltc/top3/aces/keycards/distPoints/lengthPoints/ruleOf20/15/15s/26/totalPoints/suitHcp + 新 `stoppers/semiBalanced/suitQuality`。
- 固定 seed 可复现、拒绝采样 + `maxAttempts` + 不可满足解释 `explainDealFailure`；性能 loadSystem/chooseBid/deal 均达标；38 类×100 副基准。
未对齐（接手必做）：
- **任意 Python `accept/do/final` 脚本**：我们只有 TS `accept` 回调，无 Python 执行层 / Redeal 脚本兼容。
- **SmartStack**：未实现；稀有牌型（22–24 均型等）只能拒绝采样；`src/deal` 基准里 avgAttempts 可看差距。
- Shape 代数（`+`/`-` 组合多个 Shape）未实现（目前支持单个 pattern 与 `|` 多 pattern）。
- Redeal 的 CLI/GUI/长格式输出/直接 DD 脚本方法（`dd_tricks` 等）未逐一对齐；我们有 `flow-eval`/`deal-class-bench` 与浏览器 WASM DD。
- 发牌器目前没有独立 `redeal`-like CLI 子命令（只有 JS API/基准脚本/练习场）。

### 4.4 练习场/体系 UI（v24 之前这批反馈）
发牌条件级联选择；练习场复用 `DdPanel` + `PracticeAnalysis`（点击 DD 格进入分析模态）；推断抽屉；Alert 琥珀角标；体系校验面板、学习模式 8 步、状态搜索；后台练习场配置 tab；PAR 读法说明。E2E 已覆盖（v24 build）。

## 5. 必须继续做的事（优先级从高到低）

### P0：恢复门禁与覆盖（否则不能叫“≥ BB”）
1. 跑 `flow:eval`（200×2）与 `bench:deals` 更新 v26 数据；当前 fallback 64.7% 会让 `gap-gate.json` 自对弈 fallback 项失败，先决定真实目标（建议：短期把规则覆盖提到 fallback ≤25%，中期 ≤10%；或把 gate 拆成 hard/fallback 与 errors 两项，不要调高阈值掩盖）。
2. **补 133 个 NO_STATE 上下文**：直接对照 `.cache/bb-corpus/bridgebidder/src/bridgebidder/systems/two_over_one.yaml`（261 contexts）与我们的 203 states；按序列家族批量补（竞争叫牌、再加倍、2C 后续、约定答叫后落位、1NT 争叫应叫等）。用 `gap-report --json` 的 topNoStateAuctions/topNoRule 和 `bb-parity` 逐批回归；目标 BB ≥75%（先）→ 85% → 90%+，全约定同步。
3. 改进自然 fallback 质量：目前 golden 输出出现 `1NT-2C-P-P-2D-3C...` 这类连续 2/3 阶新花（`fallbacks.ts` 新花条件/quiet 需收紧；同伴/自己已叫套优先加叫/再叫；竞争局面的 Pass/加倍）；把 `gen_gf` 的 GF 落位/关键张逻辑迁移到代码或专用状态，避免 GB fallback 与规则双轨。
4. 修 `applyInference`/知识：用户硬匹配规则时的 shows/denies 现在通过 `ruleEntries` 写入 `inference.added`；检查 `applyInference` 对 source rule 的去重与 denies 判定（有 strength 进 denies，否则 shows）。队友 shows 约束目前只用于采样预筛选，还没有用于推理成功后的约束校验。

### P1：把引擎新能力接到真实路径
5. `autoCallAsync` / 练习场与自对弈异步化：把 `chooseBidAsync(req, { solver: bridge-dds adapter, sampler: createAuctionConsistentSampler(...) })` 接入练习场引擎代叫与 `flow-eval` 自对弈；浏览器端 solver 用现有 `solveDd` Worker（`use-board-dd`/`dd-client`）；注意 `SamplerPort.sampleDeals` 是同步签名，Worker 的 DD 是异步——需要扩展 `SolverPort` 或在 worker 内跑仲裁循环。
6. 仲裁触发条件对齐 BB：不是只在 soft degraded；hard 同优先级? 我们同优先级冲突会抛错；软拟合 top 分差 < marginTrigger 时也进仲裁；默认参数从 `DEFAULT_ENGINE_CONFIG` 产出（tune-engine 未做）。
7. 负向推理增强：跨 context 的候选规则否定仍不做（BB 也不跨 context，先保持）；采样器对手座位应加自然读牌/解释约束（目前对手随机手牌不筛）；伙伴 shows 预筛选对深局接受率要测，加构造性偏差发牌（套长优先）以提升接受率。
8. 打牌实战（完全未做）：练习场目前只有双明手分析模式（可逐张推演四家 + 候选 DD 徽标），没有自由出牌/对手 AI/赢墩计分/下一副。需要 `bridge-play`（或扩 solver）：合法跟牌、DD 最优攻防/有限时间搜索、结果结算、与记录/DD 对照。牌局工作台 `play` 模式目前只沿记录回放，不是自由打牌。

### P2：发牌器补齐 Redeal
9. SmartStack（单座位 shape + 评估器范围的条件发牌；可用条件重排/拒绝采样+缓存，或按套牌枚举构造）；shape `+`/`-` 代数；Redeal 预置牌覆盖更多写法（带 `10`、`x`?）；`reject`/`select`/`do` 回调；独立 CLI；与 Redeal 实际发牌分布对拍（用固定 seed 统计套长/点力分布；Redeal 未安装，需在可用环境 `pip install -e .` 后跑）。

### P3：UI/功能收尾
10. 打牌入口、练习场下一副/记录回看、白名单后台验收、stg 部署（首发只 stg，prod 默认仅管理员）；E2E 扩到分析模式/后台配置之外的新行为；`docs/features/F-017-practice-ground.md` 同步。
11. 文档/数字同步：`04-testing-report.md §15` 当前写的是 v24 数字（BB 378/557、workspace 154、flow v24 等），v26 已变化（BB 384/557、workspace 167、fallback 64.7%）；**接手后先更新文档再改代码**，避免数字继续漂移。

## 6. 已知坑/注意事项
- **v28 数字**：BB 385/557（69.1%）、全约定 388/557（69.7%）、fallback 38.2%、errors 0；自对弈 fallback 64.6%（无状态 96.8%）、errors 0；黄金 6/6（hard20/fallback44）；workspace 173、root 171。标准 2/1 是 13+，不是 12+。
- `gen_any` 已删除：`packages/bridge-system/tests/system.test.ts` 已改为 `resolveContext(...) === null`；`golden/smoke.json` 已按自然 fallback 实际输出更新（20 hard / 44 fallback 步）；不要再加回 gen_any，否则 fallback 永远不会触发。
- `fallbacks.ts` 的加叫分档：非竞争便宜加叫只覆盖 `[lo, nextLo-1]`，强牌走 4 阶加叫；否则强牌会落便宜加叫（已踩坑）。
- `buildUserDecision` 的 `ruleEntries` 目前只把 primary 规则 shows/denies 写入 `inference.added`；用户硬匹配/超范围规则都按规则含义传播；测试见 `continuation.test.ts`。
- 采样 `sampleConsistentDeals` 的 replay 使用 `engineConfig:{fastPath:{degradeToSoft:false}}`（类型需要 `as Partial<EngineConfig>`）；如果改 `mergeEngineConfig` 签名注意类型。
- `packages/bridge-engine/src/index.ts` 已很大（约 1200+ 行）；新增功能建议拆 `fallbacks.ts`/`sampler.ts`（采样目前在 index.ts；如果拆注意 createSession/内部函数依赖，可抽公共 helper 或保持 index 导出）。
- 构建前 `rm -rf .next`；端口 3100 旧进程用 `lsof -ti tcp:3100 | xargs kill`；`npm start` 后台。
- **体系 JSON 保存/切换约定 413**：`src/app/api/systems/[slug]/route.ts` 原限制 256KB，v26 体系已约 805KB；已放宽到 4MB（否则任何约定开关都会 413）。
- 按 `AGENTS.md`：先确认分支（不要直接 main）；TDD（先失败测试再实现）；测试标注需求编号（D5/D22/D31-D34/D8 等）；需求↔测试更新 `09-test-traceability.md`；改动前不自动 git commit（需用户确认）。
- 用户偏好：直接给结论不粉饰；不接受“打补丁”式单个修复，要系统性方案；批量反馈每轮给具体多项；表格/分步骤输出；测试要求真实跑过并写数字，不要只口头声称。

## 7. 关键文件路径清单
- 设计/需求：`docs/designs/D-001-practice-ground/01-requirements.md`（D1–D41）、`08-v2-refactor-design.md`、`11-rule-forest-verification.md`、`12-flow-eval.md`、`13-bb-parity-analysis.md`、`14-deal-class-bench.md`、`15-handoff.md`（本文）。
- 测试报告/映射：`04-testing-report.md`（§15 是 v24，需更新 v26）、`09-test-traceability.md`。
- 基线：`baselines/baseline-v26.json`、`flow-report-v24.json`（待重跑 v26）、`deal-class-bench.json`（v26）。
- BB/Redeal 缓存：`.cache/bb-corpus/`、`.cache/redeal/`（本地，不入库）。
- 关键测试：`bridge-engine/tests/{bb-parity,continuation,keycard,ladder,action-rules,legality,expanded}.test.ts`；`bridge-bench/tests/{flow,arbitration-integration,golden-prefix,formal}.test.ts`；`bridge-constraints/tests/redeal-parity.test.ts`；`bridge-deal/tests/redeal-parity.test.ts`；`tests-e2e/{practice,systems}.test.mjs`。
