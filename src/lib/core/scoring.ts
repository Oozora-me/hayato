import {
  scoreContract as coreScoreContract,
  impsForDiff,
  isSideVulnerable,
  trickValuePerTrick,
  baseTrickScore,
  formatScore,
  formatNsScore,
  resultDeltaLabel,
} from '@hayato/bridge-core';
import type { Denom, ScoreBreakdown as CoreScoreBreakdown, Side, Vulnerability } from '@hayato/bridge-core';

export { isSideVulnerable, trickValuePerTrick, baseTrickScore, formatScore, formatNsScore, resultDeltaLabel };

export interface ScoreInput {
  level: number;
  denom: Denom;
  doubled?: 0 | 1 | 2;
  declarerSide: Side;
  vulnerable: Vulnerability;
  tricks: number;
}

export interface ScoreBreakdown extends CoreScoreBreakdown {
  /** 兼容旧字段：定约所需墩数 */
  target: number;
  /** 兼容旧字段：超墩/宕墩 */
  delta: number;
}

/** 站点旧签名（平铺输入 + declarerSide）：委托给 @hayato/bridge-core 计分实现 */
export function scoreContract(input: ScoreInput): ScoreBreakdown {
  const declarer = input.declarerSide === 'NS' ? 'S' : 'W';
  const result = coreScoreContract({
    contract: {
      level: input.level as 1 | 2 | 3 | 4 | 5 | 6 | 7,
      denom: input.denom,
      doubled: input.doubled ?? 0,
      declarer: declarer as 'S' | 'W',
    },
    tricks: input.tricks,
    vulnerability: input.vulnerable,
  });
  return { ...result, declarerSide: input.declarerSide, target: result.target, delta: result.delta };
}

/** 兼容旧名 */
export function scoreDiffToImps(diff: number): number {
  return impsForDiff(diff);
}
