import type { Contract, Denom, Side, Vulnerability } from './types';

export function isSideVulnerable(vul: Vulnerability, side: Side): boolean {
  return vul === 'All' || vul === side;
}

export function trickValuePerTrick(denom: Denom): number {
  return denom === 'C' || denom === 'D' ? 20 : 30;
}

export function baseTrickScore(level: number, denom: Denom): number {
  if (denom === 'NT') return 40 + (level - 1) * 30;
  return level * trickValuePerTrick(denom);
}

export interface ScoreInput {
  contract: Contract;
  tricks: number;
  vulnerability: Vulnerability;
}

export interface ScoreParts {
  trickScore: number;
  contractBonus: number;
  insult: number;
  slamBonus: number;
  overtricks: number;
  undertricks: number;
}

export interface ScoreBreakdown {
  nsScore: number;
  declarerScore: number;
  declarerSide: Side;
  made: boolean;
  target: number;
  delta: number;
  parts: ScoreParts;
}

/** 复式桥牌计分（庄家方视角 + 南北视角） */
export function scoreContract(input: ScoreInput): ScoreBreakdown {
  const { contract, tricks, vulnerability } = input;
  const { level, denom, doubled, declarer } = contract;
  const declarerSide: Side = declarer === 'N' || declarer === 'S' ? 'NS' : 'EW';
  const vul = isSideVulnerable(vulnerability, declarerSide);
  const target = level + 6;
  const delta = tricks - target;
  const multiplier = doubled === 2 ? 4 : doubled === 1 ? 2 : 1;
  const parts: ScoreParts = { trickScore: 0, contractBonus: 0, insult: 0, slamBonus: 0, overtricks: 0, undertricks: 0 };
  let declarerScore = 0;

  if (delta >= 0) {
    parts.trickScore = baseTrickScore(level, denom) * multiplier;
    parts.contractBonus = parts.trickScore >= 100 ? (vul ? 500 : 300) : 50;
    if (level === 6) parts.slamBonus = vul ? 750 : 500;
    if (level === 7) parts.slamBonus = vul ? 1500 : 1000;
    if (doubled === 1) parts.insult = 50;
    if (doubled === 2) parts.insult = 100;
    if (delta > 0) {
      if (doubled === 0) parts.overtricks = delta * trickValuePerTrick(denom);
      else if (doubled === 1) parts.overtricks = delta * (vul ? 200 : 100);
      else parts.overtricks = delta * (vul ? 400 : 200);
    }
    declarerScore = parts.trickScore + parts.contractBonus + parts.slamBonus + parts.insult + parts.overtricks;
  } else {
    const down = -delta;
    if (doubled === 0) {
      parts.undertricks = down * (vul ? 100 : 50);
    } else {
      let penalty = 0;
      for (let i = 1; i <= down; i += 1) {
        if (vul) penalty += i === 1 ? 200 : 300;
        else penalty += i === 1 ? 100 : i <= 3 ? 200 : 300;
      }
      parts.undertricks = penalty * (doubled === 2 ? 2 : 1);
    }
    declarerScore = -parts.undertricks;
  }

  return {
    nsScore: declarerSide === 'NS' ? declarerScore : -declarerScore,
    declarerScore,
    declarerSide,
    made: delta >= 0,
    target,
    delta,
    parts,
  };
}

const IMP_THRESHOLDS = [20, 50, 90, 130, 170, 220, 270, 320, 370, 430, 500, 600, 750, 900, 1100, 1300, 1500, 1750, 2000, 2250, 2500, 3000, 3500, 4000];

/** 复式 IMP 换算表 */
export function impsForDiff(diff: number): number {
  const abs = Math.abs(diff);
  let imps = 0;
  for (const threshold of IMP_THRESHOLDS) {
    if (abs >= threshold) imps += 1;
    else break;
  }
  return diff < 0 ? -imps : imps;
}

export function formatScore(score: number): string {
  if (score === 0) return '0';
  return score > 0 ? `+${score}` : `${score}`;
}

export function formatNsScore(nsScore: number): string {
  if (nsScore === 0) return '0';
  return nsScore > 0 ? `NS +${nsScore}` : `EW +${-nsScore}`;
}

export function resultDeltaLabel(level: number, tricks: number): string {
  const diff = tricks - (level + 6);
  if (diff === 0) return '=';
  return diff > 0 ? `+${diff}` : `${diff}`;
}
