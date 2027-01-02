import { describe, expect, it } from 'vitest';
import { BUILTIN_SYSTEMS, normalizeSystemDoc, validateSystem, type SystemDoc } from '../src';

/**
 * 需求：D5 完整体系 / D31 完整体系清单 / D7 唯一叫品与冲突报错；形式化 L0（11 §2）。
 * 规则静态叫品必须高于其状态分支当前最高叫；否则必产生非法叫品。
 */
function tinyDoc(pattern: string, call: SystemDoc['trees'][number]['states'][number]['rules'][number]['call']): SystemDoc {
  return normalizeSystemDoc({
    schemaVersion: 1,
    id: 'legality-test',
    name: 'Legality Test',
    version: 1,
    config: {},
    conventions: {},
    trees: [{
      id: 't',
      states: [{
        id: 'st',
        pattern,
        coverage: 'partial',
        rules: [
          { id: 'r_bad', priority: 10, call, requires: { kind: 'hcp', min: 0, max: 37 }, explain: 'test' },
          { id: 'r_pass', priority: 1, call: 'P', requires: { kind: 'hcp', min: 0, max: 37 }, explain: 'pass' },
        ],
      }],
    }],
  });
}

describe('规则静态合法性（需求 D5/D31，形式化 L0）', () => {
  it('检出低于分支最高叫的静态叫品：1NT - 2H - ? 后叫 2D 必非法', () => {
    const report = validateSystem(tinyDoc('1NT - 2H - ?', '2D'));
    const bad = report.errors.filter((e) => e.code === 'RULE_CALL_ILLEGAL');
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.ruleId).toBe('r_bad');
    expect(bad[0]?.stateId).toBe('st');
  });

  it('同状态下合法叫品不误报：1NT - 2H - ? 后叫 2S 合法', () => {
    const report = validateSystem(tinyDoc('1NT - 2H - ?', '2S'));
    expect(report.errors.filter((e) => e.code === 'RULE_CALL_ILLEGAL')).toEqual([]);
  });

  it('后缀 / 通配分支无法证明时保守跳过；可确定的显式分支仍检查', () => {
    // `*` 之后最高叫未知 → 不报非法（无法证明）；1NT - P - ? 显式分支则能判定
    expect(validateSystem(tinyDoc('1S - * - ?', '1S')).errors.filter((e) => e.code === 'RULE_CALL_ILLEGAL')).toEqual([]);
    expect(validateSystem(tinyDoc('... 1NT - ?', '1S')).errors.filter((e) => e.code === 'RULE_CALL_ILLEGAL').length).toBeGreaterThan(0);
  });

  it('内置 2/1GF 体系没有非法静态规则（修复 comp_1nt_* 的 6 条后应为 0）', () => {
    const report = validateSystem(BUILTIN_SYSTEMS[0]!);
    const illegal = report.errors.filter((e) => e.code === 'RULE_CALL_ILLEGAL');
    expect(illegal).toEqual([]);
  });
});
