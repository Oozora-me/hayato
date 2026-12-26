# ADR-0003 标准化文档与版本溯源体系

- 状态：accepted
- 日期：2026-12-26
- 关联功能：全站；F-011 起强制执行

## 背景

项目迭代速度快、功能跨前后端/存储/运维，之前只有 README 与面向用户的更新日志，缺少每个功能的范围、验收口径、数据变化与决策记录，后续迭代和问题排查难以溯源。

## 决策

- 建立 `docs/` 作为系统说明与溯源中心：`architecture.md`、`features/F-xxx`、`releases/vX`、`adr/`、`operations/`、`postmortems/`、`templates/`。
- 所有功能使用统一头信息（id、status、introduced、last_updated、code、tests、related_decisions）和固定正文章节。
- 流程：动手前建/改 feature 草稿 → 涉及取舍写 ADR → 发布前写 release 记录并与 `src/lib/changelog.ts` 对齐 → 线上问题写 postmortem。
- v0 历史功能按 git 历史、README、代码与测试回溯补齐（见 `releases/v0.md`）。

## 理由

- 文档与代码同仓库、同提交，成本低、可版本对照；
- 后续用户体系等涉及权限/数据的改动需要先评审再实现。

## 影响与代价

- 每次迭代需投入少量时间维护文档；
- 依赖人工遵守，暂未加 CI 校验（后续可在 PR/提交检查中增加 docs 存在性校验）。

## 重新评估条件

团队规模扩大或引入独立文档站点/知识库时，可考虑静态站点生成或迁移。
