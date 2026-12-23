import type { Denom, Side, Vulnerability } from './types';

export interface ScoreInput {
  level: number;
  denom: Denom;
  doubled?: 0 | 1 | 2;
  declarerSide: Side;
  vulnerable: Vulnerability;
  /** 庄家实际赢得的墩数 */
  tricks: number;
}

export interface ScoreBreakdown {
  /** 庄家方视角的最终分数（正数=做成，负数=宕） */
  declarerScore: number;
  /** 南北视角分数 */
  nsScore: number;
  made: boolean;
  /** 定约需要墩数 */
  target: number;
  /** 超墩 / 宕墩数（正数=超墩，负数=宕墩） */
  delta: number;
}

export function isSideVulnerable(vul: Vulnerability, side: Side): boolean {
  return vul === 'All' || vul === side;
}

export function trickValuePerTrick(denom: Denom): number {
  if (denom === 'C' || denom === 'D') return 20;
  return 30;
}

/** 定约的基础墩分（未加倍，含无将首墩 40） */
export function baseTrickScore(level: number, denom: Denom): number {
  if (denom === 'NT') return 40 + (level - 1) * 30;
  return level * trickValuePerTrick(denom);
}

/**
 * 计算一副牌在复式桥牌规则下的得分。
 * doubled: 0 未加倍，1 加倍，2 再加倍。
 */
export function scoreContract(input: ScoreInput): ScoreBreakdown {
  const { level, denom, declarerSide, tricks } = input;
  const doubled = input.doubled ?? 0;
  const vul = isSideVulnerable(input.vulnerable, declarerSide);
  const target = level + 6;
  const diff = tricks - target;
  const multiplier = doubled === 2 ? 4 : doubled === 1 ? 2 : 1;
  let declarerScore = 0;

  if (diff >= 0) {
    const trickPoints = baseTrickScore(level, denom) * multiplier;
    declarerScore += trickPoints;

    // 成局 / 部分定约奖分
    if (trickPoints >= 100) declarerScore += vul ? 500 : 300;
    else declarerScore += 50;

    // 满贯奖分
    if (level === 6) declarerScore += vul ? 750 : 500;
    if (level === 7) declarerScore += vul ? 1500 : 1000;

    // 加倍 / 再加倍羞辱分
    if (doubled === 1) declarerScore += 50;
    if (doubled === 2) declarerScore += 100;

    // 超墩奖分
    if (diff > 0) {
      if (doubled === 0) declarerScore += diff * trickValuePerTrick(denom);
      else if (doubled === 1) declarerScore += diff * (vul ? 200 : 100);
      else declarerScore += diff * (vul ? 400 : 200);
    }
  } else {
    const down = -diff;
    if (doubled === 0) {
      declarerScore = -down * (vul ? 100 : 50);
    } else {
      // 加倍宕分：首墩 100（有局 200），第 2-3 墩 200（有局 300），其后每墩 300（有局 300）
      let penalty = 0;
      for (let i = 1; i <= down; i += 1) {
        if (vul) {
          penalty += i === 1 ? 200 : 300;
        } else {
          penalty += i === 1 ? 100 : i <= 3 ? 200 : 300;
        }
      }
      declarerScore = -penalty * (doubled === 2 ? 2 : 1);
    }
  }

  return {
    declarerScore,
    nsScore: declarerSide === 'NS' ? declarerScore : -declarerScore,
    made: diff >= 0,
    target,
    delta: diff,
  };
}

/** 复式 IMP 换算表（分差 -> IMP） */
const IMP_THRESHOLDS = [20, 50, 90, 130, 170, 220, 270, 320, 370, 430, 500, 600, 750, 900, 1100, 1300, 1500, 1750, 2000, 2250, 2500, 3000, 3500, 4000];

export function scoreDiffToImps(diff: number): number {
  const abs = Math.abs(diff);
  let imps = 0;
  for (const threshold of IMP_THRESHOLDS) {
    if (abs >= threshold) imps += 1;
    else break;
  }
  return diff < 0 ? -imps : imps;
}

/** 分数格式化：NS 视角，如 "+620"、"-100"、"0" */
export function formatScore(score: number): string {
  if (score === 0) return '0';
  return score > 0 ? `+${score}` : `${score}`;
}

/** 南北视角分数格式化为带方位文本 */
export function formatNsScore(nsScore: number): string {
  if (nsScore === 0) return '0';
  return nsScore > 0 ? `NS +${nsScore}` : `EW +${-nsScore}`;
}

/** 已知定约与实际结果时，计算庄家方结果描述：如 "="、"=+1"、"-2" */
export function resultDeltaLabel(level: number, tricks: number): string {
  const diff = tricks - (level + 6);
  if (diff === 0) return '=';
  return diff > 0 ? `+${diff}` : `${diff}`;
}
