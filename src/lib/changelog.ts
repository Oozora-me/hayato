/**
 * 版本更新日志：每次发版更新 CURRENT_VERSION 与 CHANGELOG。
 * 用户首次打开新版本时会自动弹出更新内容；已读版本记在 localStorage。
 */
export interface ChangelogGroup {
  title: string;
  items: string[];
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  summary: string;
  groups: ChangelogGroup[];
}

export const CURRENT_VERSION = 'v0';

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: 'v0',
    date: '2026-12-25',
    title: 'Hayato v0 · 首个正式版本',
    summary:
      '从 PBN 解析、双明手分析到投屏演示与云端牌集，v0 把桥牌复盘与教学需要的核心链路全部打通。',
    groups: [
      {
        title: '牌谱与双明手',
        items: [
          'PBN 2.1 解析与导出：标签、叫牌、打牌、注释与诊断提示，兼容公开赛事牌谱格式。',
          '浏览器内双明手求解（DDS WASM）：4×5 定约墩数表、PAR 最佳定约、候选牌 ±墩徽标与推演。',
          '点双明手表任意格子即可按该定约直接开始出牌分析（如选 N · 13 墩即 7NT、庄家 N、首攻 E），无需先录叫牌。',
          '牌局编辑器聚焦「牌型」「叫牌」，自动避免与原始打牌记录、标签冲突。',
        ],
      },
      {
        title: '演示与教学',
        items: [
          '工作台与全屏投屏演示：逐张出牌、空格翻页、← → 切换牌局，适配大屏与小屏。',
          '按座位遮挡手牌（N/E/S/W），遮挡期间自动隐藏双明手结果与面板，取消遮挡后恢复。',
          '实时叫牌面板、牌局概览、AI 牌局助教（智谱 GLM / DeepSeek）与教学讲解视频。',
        ],
      },
      {
        title: '牌集与空间',
        items: [
          '空间 → 牌集两级组织：内置专业赛事空间、Oozora空间、合工之家空间，默认公开。',
          '本地牌库、截图识别导入与云端牌集上传；上传目标牌集可在后台按牌集开关。',
          '管理后台：牌集/阶段/轮次/牌局维护、批量导入 PBN、反馈与访问统计看板。',
        ],
      },
      {
        title: '体验与稳定性',
        items: [
          '手机端与字体放大保护：大字模式下牌桌自动适配，避免手牌被裁切。',
          '统一下拉选择器与全局悬浮提示；编辑器、后台分页与牌桌/侧栏等高布局优化。',
          '新增单元测试与浏览器 E2E 回归，持续覆盖关键交互。',
        ],
      },
    ],
  },
];
