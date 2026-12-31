---
id: PD-P03
title: 练习场详细设计 P03 — 页面、组件与交互
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# P03 页面、组件与交互

> 上位：`../02-architecture.md` §2.4–2.7、§2.9–2.10，`../05-release.md` §1，P02（接口）。本文定义页面路由、组件拆分、客户端状态机与关键交互（发牌设置、叫牌台、Alert、推断面板、推理链、双明手复盘、记录、体系浏览与编辑器、资料页、后台）。

## 1. 路由与访问

| 路由 | 页面 | 访问 | 阶段 |
| --- | --- | --- | --- |
| `/practice` | 练习台（设置 → 发牌 → 叫牌 → 双明手提示 → 复盘/保存） | **练习场准入**（服务端 403 友好页 / 未登录跳 `/login?next=`） | 1 |
| `/practice/records` | 我的练习记录（登录用户服务端；游客 IndexedDB） | 准入 | 1 |
| `/practice/records/[id]` | 记录回看（只读复盘，不重跑引擎） | 准入 + 所有者（游客用本地 id） | 1 |
| `/systems` | 公开体系列表（预置 + 公开） | 公开 | 1 |
| `/systems/[slug]` | 体系详情（规则概览 + 复制按钮） | 公开/所有者/管理员 | 1（详情可只读大纲） |
| `/systems/[id]/edit` | 可视化体系编辑器 | 所有者或管理员 | 3 |
| `/resources` | 资料索引 | 公开 | 4 |
| `/admin/settings`（既有后台新增卡片「练习场」） | 访问策略 / 白名单 / 引擎参数 / LLM 开关 | 管理员 | 1（LLM 项阶段 2 显示） |
| `/admin/systems`（既有后台新增页签「叫牌体系」） | 预置体系列表/编辑/公开体系下架 | 管理员 | 1（列表+只读预览）/ 3（编辑） |
| 导航 | 顶栏新增「练习场」「体系」「资料」（练习场入口按 `allowed` 显示；未开放时页面也做 403 兜底） | — | 1/1/4 |

- 页面访问判定统一在服务端组件里用 `requirePracticePage()`（P02 §2）：**未开放** → 渲染 403 友好页（文案「练习场暂未开放」，不暴露原因细节）；**`requireLogin` 且未登录** → `redirect('/login?next=/practice')`；`/systems` 公开页不受准入限制。
- 导航入口：`allowed=false` 时隐藏「练习场」链接（但直接访问仍走 403 页）；管理后台入口仍在。

## 2. 练习台 `/practice`

### 2.1 页面级状态机

```
setup ──发牌成功──▶ dealt ──开始叫牌──▶ auction ──叫牌结束──▶ auction_ended
                                               │                    │
                                               └──撤回(任意节点)──▶ auction
                                                                    ├─查看双明手──▶ review
                                                                    ├─不看──▶ setup(下一副)
                                                                    └─保存为牌局（可重复）
```
- 状态由客户端 Hook `usePracticeSession` 管理（`useReducer`，不引入状态库）。持久化：每次状态变化写本地草稿（IndexedDB `practice` store，游客即正式记录；登录用户草稿 + 结束时 POST 保存）。
- 刷新恢复：进入 `/practice` 时如发现未完成草稿 → 提示「继续上次练习 / 放弃」；`review` 的记录已保存则不恢复草稿。

### 2.2 Setup 面板（`DealSetupPanel` + `SystemSetupPanel`）

| 区块 | 内容 | 要点 |
| --- | --- | --- |
| 模式与座位 | 模式：无对手 / 有敌手（radio）；我的座位：N/E/S/W（默认 **S**） | 换座位后 NS/EW 体系与“我方”概念随之切换：**NS 体系作用于南北两座，EW 体系作用于东西两座**；无对手模式仅用户所在侧的搭档由引擎代叫，另一侧不代叫 |
| 体系 | 我方侧体系下拉（预置 + 我的 + 公开）；对手侧体系下拉（同左，仅 `with-opponent` 可编辑）；每个体系下方展开「约定叫开关」（来自 `SystemDoc.conventions`，默认取体系值，改动即本局 `overrides`）；显示版本号与来源标签（预置/我的/公开·作者） | 体系列表：预置 + 公开通过 `GET /api/systems?scope=public`，我的通过 `scope=mine`（已登录）；游客只能选预置与公开 |
| 发牌条件 | ① 预置模板下拉（如「南家 15–17 均型」「弱二开叫示例」…来自 `deal-templates.ts`）；② 各座位折叠卡片：HCP 区间、各花色长度区间、牌型（pattern 输入，带语法提示 `(4333)` 等）、固定牌（点选牌张归属）；③ 种子输入框（可留空，显示将使用的随机字符串） | 条件 UI → `Constraint` JSON（L02）实时校验；固定牌生成 `predeal`/`fixedCards`；模板与手填可叠加 |
| 高级（折叠） | 引擎参数覆盖（软拟合权重/阈值/仲裁开关，显示当前值来源：默认/站点/本局），默认折叠 | 仅展示 `EngineConfig` 可用字段；不暴露内部实现名；提交为 `engineConfig` 覆盖 |
| 操作 | 「发牌」按钮（loading 显示尝试次数进度，上限 20 万次） | 失败：错误条 + `hint` 列表（`dealConstrained` 抛出 `DealUnsatisfiableError`，逐条展示 `hint`，提供「放宽约束」提示，不改条件重试） |

### 2.3 牌桌（`PracticeTable`）

- 四家方位环形/十字布局（沿用现有牌桌视觉与牌张组件）：用户座位手牌明牌（可点击排序：按花色/按点数；默认按花色降序）；其他座位显示牌背 + 张数（如「13」）；明手/搭档与对手在叫牌阶段均隐藏。
- 发牌后（`dealt`）用户可先看自己的牌确认，再点「开始叫牌」。
- 叫牌结束进入复盘后，可切换「查看双明手」展示四手牌。

### 2.4 叫牌进程条（`AuctionStrip`）

- 类似例牌的 4 列（W N E S）按轮次表格，使用现有 `auctionGridRows` 的呈现（迁移后取 `Call` 序列）。
- 每个叫品单元：
  - 显示叫品标签（`1♣`、`2NT`、`X`、`P`…）；
  - **Alert 徽标**：`decision.alert.required` 为真 → 显示红色「Alert」小徽标；桌面 hover / 移动端点按 → 浮层显示 `alert.text`（文案来自规则，缺少 text 时显示「约定叫」）；
  - **未讨论**：`mode === 'undiscussed'` → 虚线边框 + 角标「未讨论」；
  - **fallback/裁判**：`mode === 'fallback'` 或 `arbitrated` → 小图标（细分标记），点击进推理链查看；
  - 当前/历史节点可点击 → 打开 `ReasoningPanel`（只读该步）；节点右侧「撤回至此处」按钮（叫牌进行中或结束后均可，确认后 `undoTo(callIndex)` 并回到 `auction` 状态）。
- 顶部摘要：当前定约（实时 `deriveContract` 展示「当前：4♠ 南家」）、局况、发牌人、双方体系名（hover 显示版本与约定叫开关）。
- 引擎思考中：用户点击叫牌卡后若轮到引擎，显示非阻塞「引擎叫牌中…」；引擎 `NoMatchError` → 红色提示条「引擎无匹配规则（体系缺陷）：stateId=… 位置=…」，提供「手动代叫」（进入用户手动选择叫品，记录为 `source='user'`，不写推理）与「跳过本副」；`SystemConflictError` 类似并展示冲突规则 id。
- 结束判定：`auctionState.ended` 后停止叫牌卡，进入 `auction_ended`。

### 2.5 叫牌卡 `CallPad`

- 35 个叫品按阶×花色网格 + `Pass` / `X` / `XX` 按钮；用 `legalCalls(auction, seat)` 置灰非法叫品（不隐藏，符合真实叫牌卡）；只能点合法叫品。
- 用户叫牌后即追加 `CallDecision { mode: 'user', source: 'user', call, ... }`（用户在体系未定义叫品上叫牌 → `undiscussed` 规则由 L05 §6 处理，UI 标「未讨论」）；若用户选择的叫品有对应体系规则且引擎可判定，则在 `candidates/推理链` 中附带“符合/偏离规则”提示（`suggested()` 的对比，不阻断）。

### 2.6 推断面板 `InferencePanel`（默认收起）

- 右侧/底部抽屉，默认关闭（点击「推断」展开）；标题显示每个座位的 shows/denies 条数摘要。
- 展开后按座位分栏（搭档 / 左敌 / 右敌），每座位列表：
  - 每条约束 = 中文 `describe(entry.constraint)` + 来源徽标：`显式` / `派生`（标注来源规则 id 与 strength）/ `自然`（对手叫品自然读法）；
  - 条目 hover/点击显示 `callIndex`（哪一声叫牌产生的）；
  - 分组：本步新增（高亮）vs 之前累积；
  - 顶部图例说明「派生」含义（被跳过的更高优先级规则取反）。
- 数据来自 `ConstraintContext`（会话内存），**不发额外请求**；用户自己手打叫牌不写推断上下文（L05 §6），面板顶部提示当前为「按引擎代叫的推理」。

### 2.7 复盘 `ReviewPanel`（`auction_ended` → `review`）

- 入口：叫牌结束提示卡 —— 显示最终定约/庄家/局况 + 两按钮`查看双明手`、`先不看，下一副`。
- 复盘内容（纵向可滚动，桌面两栏）：
  1. **结果条**：实际定约（若由 `deriveContract` 得）与实际应得墩数（来自双明手）/得分；未看双明手时提示「查看双明手后可对比」。
  2. **双明手面板**（复用现有 `DdPanel`）：4×5 表（首行 NT）、Par 定约与分数、最佳定约；标注当前实际定约所在格；数据来自 `bridge-solver`（浏览器 Worker + 缓存），加载期骨架屏；失败（solver 不可用/超时）显示降级说明并允许重试。
  3. **推理链时间轴 `ReasoningTimeline`**：按 `decisions` 每步一项（座位、叫品、规则 id、explain 摘要）；点击展开：
     - 命中规则与理由；`Alert` 文案；`establishes` 结果（逼叫/约定将牌）；
     - **候选表**：候选叫品、优先级、状态（选中/被排除/near-miss/仲裁落选）；被排除原因（`when` 失败原因 / `requires` 违例与差值 / 优先级低）；near-miss 的 `softScore`；
     - **本步新增约束**（shows/denies/派生否认）；
     - 仲裁 trace（如触发）：候选均值/标准误、采样数、是否推翻、耗时、是否降级；
     - 该步使用的 `EngineConfig` 摘要（来源标记）。
  4. **操作**：`保存为牌局`（见 §2.8）、`换对手体系重练这副`（打开 EW 体系/开关选择，用同 seed 同牌重开，新记录）、`同一副再练`、`重新发牌`。
- 推理链全部来自记录的 `decisions` JSON（不重算）；只有双明手表是本次点击时求解（写回 `dd`，之后从记录读取）。

### 2.8 保存为牌局

- 按钮态：未登录 → 置灰 + 提示「登录后可保存为牌局」；游客（允许游客练习时）许可提示；登录但 `pending` → 置灰 + 提示「账号待审核，暂不能保存」；已保存 → 显示「已保存 · 查看牌局」链接；保存中 loading；失败 toast（`NO_PERSONAL_COLLECTION` → 「没有个人牌集，请联系管理员」）。
- 成功后即 `PATCH`/`POST` 语义由服务端回填 `saved_board_id`，按钮切换为链接 `/collections/...`（现有牌局详情路由，按实际路由生成）。
- 保存内容：牌、dealer/vul、叫牌序列、定约（含庄家/加倍）、标签「练习场」、结果（若有双明手）。

## 3. 记录页 `/practice/records` 与回看 `/practice/records/[id]`

- **列表**：登录用户走 `GET /api/practice/sessions`；游客/未登录读 IndexedDB。筛选/列：日期、模式、我的座位、定约、状态（已看双明手/已复盘）、是否已保存牌局；每项操作：`回看`、`重新打开`（重新进入叫牌状态并保留撤回/重练 — 阶段 1 至少支持回看 + 同一副重练）、`删除`（确认弹窗）；空态引导去 `/practice`。分页：服务端 cursor，本地全量。
- **回看**：渲染 `ReviewPanel` 只读模式（复用组件，禁用保存按钮以外的操作）；显示体系版本/覆盖（`ns/ew overrides`）、引擎配置摘要；返回列表。**不重新调用引擎**；若记录不完整（如保存失败）显示可读错误。
- 游客看到的记录标注「仅保存在此浏览器」；登录后不自动导入游客记录（阶段 1 不做迁移，注明）。

## 4. 体系浏览 `/systems`、`/systems/[slug]`

- 列表：搜索框（名称/作者，客户端过滤或 `?q=` 服务端扩展）、Tabs「预置体系 / 公开体系 / 我的体系（登录）」；卡片：名称、作者/预置、版本、更新时间、约定叫数量、公开状态；「新建体系」按钮（登录 + 准入 + active 才可用）→ 选择来源（预置/公开/我的）→ 填名称 → `POST /api/systems` → 跳编辑器（阶段 3）或只读详情。
- 详情：头部信息 + 约定叫开关状态表 + 「规则大纲」只读树（`SystemTreeView`，阶段 1 只读：树 → 状态 → 规则标题/叫品/alert；点击节点展开 shows/denies/explain 描述）；按钮：`复制为我的体系`（登录 + 准入 + active；成功后跳 `/systems/<newId>/edit` 或详情并提示）、所有者显示 `编辑`、管理员显示 `编辑（管理员）` 与 `下架`。
- 非法/不可见 slug → 404 页（沿用站点 404 样式）。

## 5. 体系编辑器 `/systems/[id]/edit`（阶段 3）

- 三栏布局：
  - 左：**规则森林树视图**（`SystemTreeView`）：树 → 状态 → 规则 → 子引用（`@模板` 分组）；节点徽标：告警（冲突红/覆盖缺口黄/不可达灰/缺 Alert 橙）、规则数；支持折叠、搜索定位、点击选中；新增状态/规则/模板；拖拽重排优先级（拖拽不可用时上/下移按钮）。
  - 中：**规则表单**（`RuleForm`）：id、priority、`when`（结构化字段编辑 + 原始 JSON 折叠）、`requires`（约束编辑器：HCP 区间、花色长度、牌型、holds、逻辑嵌套——用表单组件，底层生成 `Constraint`）、`call`、`shows`、`denies`（增删条目，可选“从派生否认提升为显式”）、`alert`（必填性随 convention 自动勾选）、`establishes`、`convention`、`explain`、`children`；底部只读预览 `describe` 中文。
  - 右：**校验 & 试叫面板**：`validateSystem` 实时结果（errors 置顶阻塞保存，warnings 可存）；`试叫`：输入（或随机生成）一手牌 + 叫牌序列 → 显示 `chooseBid` 决策（命中规则、候选、推理链）——直接在浏览器跑引擎，纯前端状态。
- 顶部：体系名称/描述、版本号、`保存`（errors 必须 0；`PATCH /api/systems/[id]`）、`公开/私有` 开关、`导入 YAML`/`导出 YAML`（弹窗，导入走 `importYaml` + `validateSystem` 后写入草稿）、`分析`（阶段 3：`POST .../analyze`，结果按 `nodeKey` 映射到树节点，点 finding 显示反例手牌与说明）。
- 预置体系编辑（管理员）：同界面 + 提示条「正在编辑预置体系，保存将生成新版本并影响后续新练习（历史记录用旧版本）」；普通用户打开只读预览 + 「复制为我的体系」。
- 退出未保存提示；保存冲突（版本过期）阶段 1 不做乐观锁（P02 §7）。

## 6. 资料页 `/resources`（阶段 4）

- 静态数据 `src/data/resources.ts`：分类（入门与规则 / 叫牌体系 / 约定叫 / 做庄 / 防守 / 工具与复盘 / 赛事与牌例 / 社区与视频……定稿时确认）；每项 `{ title, url, site, category, description, tags? }`。
- 页面：分类锚点/侧栏 + 卡片列表（标题、站点、说明、外链 `target="_blank" rel="noopener noreferrer"`）；站内搜索（标题/说明/标签简单 includes）；「提交补充」说明（阶段 1 不做表单，留联系/反馈入口）。

## 7. 管理后台

- **站点设置 → 练习场**（`/admin/settings` 新卡片，阶段 1 做前三项）：
  - 访问策略：三档 radio（仅管理员 / 白名单 / 所有人）；白名单模式显示用户搜索框（复用现有用户搜索接口）+ 已选用户列表（移除）；`需要登录才能使用` 开关；保存按钮（`PUT /api/admin/practice/settings`），显示当前生效状态与默认值提示；
  - 引擎参数：表单/JSON 编辑（字段分组：软拟合权重、快速路径、仲裁），按钮「恢复内置默认」「保存」，保存后提示「对之后的新叫牌生效，历史记录不受影响」；
  - LLM 开关（阶段 2 起显示）：总开关 + 说明「关闭时练习场所有功能仍然可用」。
- **叫牌体系管理**（后台新页签，阶段 1 列表 + 只读，阶段 3 编辑）：预置体系列表（名称/版本/更新时间/操作：编辑、查看版本）；公开体系列表（名称/作者/状态/操作：下架、删除）；管理员编辑跳 `/systems/[id]/edit`。

## 8. 共享组件与 Hook（`src/components/practice/*`）

| 组件 / Hook | 职责 |
| --- | --- |
| `usePracticeSession` | 状态机、`AuctionSession` 包装、localStorage/IndexedDB 草稿、自动代叫调度、保存/复盘数据 |
| `PracticeSetup`（含 `DealSetupPanel`、`SystemSetupPanel`） | 设置面板与校验 |
| `PracticeTable` / `HandView` | 牌桌与手牌（复用现有牌张渲染） |
| `AuctionStrip` / `CallPad` | 进程条与叫牌卡 |
| `InferencePanel` | 推断抽屉 |
| `ReasoningPanel` / `ReasoningTimeline` | 单步推理与整副回放 |
| `DdReviewPanel` | 双明手 4×5 表 + Par + 对比（复用现有 `dd-panel` 能力） |
| `SaveBoardButton` | 保存为牌局各状态 |
| `SystemTreeView` / `RuleForm` / `TryCallPanel` / `AnalysisPanel` | 体系浏览/编辑器（阶段 3） |
| `practice-access` 服务端组件辅助 | 403 页/登录跳转 |

## 9. 响应式、可访问性与状态处理

- 断点：桌面（≥1024px）牌桌 + 侧栏（推断/推理）；平板/手机单列：牌桌在上、进程条横向滚动、叫牌卡折叠为底部抽屉、推断面板全屏抽屉；Alert 用点按浮层（移动端无 hover）。
- 牌张与 Alert 徽标有 `aria-label`；按钮可键盘操作；颜色不作为唯一信息载体（Alert 有文字“Alert”，未讨论有文字角标）。
- 统一状态组件：加载骨架（DD 计算/发牌/引擎思考）、空态（无记录/无公开体系）、错误条（可重试）、403 页、404 页、离线（纯前端叫牌仍可用，保存失败进队列提示重试——阶段 1 仅提示，不做离线队列）。
- 性能：引擎调用在主线程（无仲裁 <20ms/步，可接受）；仲裁/DD 在 Worker；避免整页 re-render（决策数组不可变、memo 分解）。

## 10. E2E 钩子与测试锚点

`data-testid` 统一前缀：`practice-setup-*`、`practice-table`、`auction-strip`、`call-pad`、`inference-panel`、`reasoning-timeline`、`dd-review`、`save-board`、`system-tree`、`rule-form`。核心 E2E 场景（与 `../04-testing.md` §1 G 对应）：游客发牌→无对手叫牌→Alert 提示→推断面板→撤回→结束看双明手→登录后保存记录/保存为牌局；有敌手模式（阶段 2）；体系复制/编辑/校验/公开浏览（阶段 3）；白名单三档正反路径；403/未登录跳转；资料页（阶段 4）。
