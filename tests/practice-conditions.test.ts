import { describe, expect, it } from 'vitest';
import { handViewFromCards, matches, type Constraint } from '@hayato/bridge-constraints';
import {
  applyConditionPreset, buildDealConditions, buildDealScript, CONDITION_PRESETS, emptyDealConditions, EVALUATOR_OPTIONS,
  filterPresets, PRESET_CATEGORIES,
} from '@/components/practice/deal-condition-model';

function build(overrides: Partial<ReturnType<typeof emptyDealConditions>> = {}) {
  return buildDealConditions({ ...emptyDealConditions(), ...overrides });
}

describe('发牌条件编译（练习场）', () => {
  it('空条件：无座位约束、无预置牌、无错误', () => {
    const built = build();
    expect(built.errors).toEqual([]);
    expect(built.seats).toEqual({});
    expect(built.predeal).toEqual([]);
    expect(built.summary).toEqual([]);
    expect(built.maxAttempts).toBeUndefined();
  });

  it('全部快捷模板均可编译、无错误，非随机模板有摘要', () => {
    expect(CONDITION_PRESETS.length).toBeGreaterThanOrEqual(30);
    for (const p of CONDITION_PRESETS) {
      const built = buildDealConditions(applyConditionPreset(p.value));
      expect(built.errors, p.label).toEqual([]);
      if (p.value !== 'random') expect(built.summary.length, p.label).toBeGreaterThan(0);
    }
  });

  it('弱二开叫模板与规则一致：6+ 红心、6-10 点；7 张也允许；5 张或 11 点拒绝', () => {
    const built = buildDealConditions(applyConditionPreset('s-weak-two-h'));
    expect(built.errors).toEqual([]);
    expect(built.summary.join(' ')).toContain('6 张以上');
    const c = built.seats.S as Constraint;
    const six = handViewFromCards(['SK', 'SQ', 'S2', 'HJ', 'H2', 'H3', 'H4', 'H5', 'H6', 'D2', 'D3', 'C2', 'C3'], 'S');
    expect(matches(c, six)).toBe(true);
    const seven = handViewFromCards(['SK', 'SQ', 'S2', 'HJ', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'D2', 'C2', 'C3'], 'S');
    expect(matches(c, seven)).toBe(true);
    const five = handViewFromCards(['SK', 'SQ', 'S3', 'S2', 'HJ', 'H2', 'H3', 'H4', 'H5', 'D2', 'D3', 'C2', 'C3'], 'S');
    expect(matches(c, five)).toBe(false);
  });

  it('预设南家 15-17 点均型：能匹配 16 点 4-3-3-3，拒绝 12 点', () => {
    const state = applyConditionPreset('s-15-17-balanced');
    const built = buildDealConditions(state);
    expect(built.errors).toEqual([]);
    const c = built.seats.S as Constraint;
    expect(c).toBeTruthy();
    expect(built.summary.join(' ')).toContain('15-17 点');
    expect(built.summary.join(' ')).toContain('(4333)');

    const good = handViewFromCards(
      ['SA', 'SK', 'SQ', 'S2', 'HA', 'H3', 'H2', 'DK', 'D3', 'D2', 'C4', 'C3', 'C2'],
      'S',
    );
    expect(matches(c, good)).toBe(true);

    const weak = handViewFromCards(
      ['SQ', 'SJ', 'S2', 'S3', 'HQ', 'H3', 'H2', 'DJ', 'D3', 'D2', 'C4', 'C3', 'C2'],
      'S',
    );
    expect(matches(c, weak)).toBe(false);
  });

  it('[D28] 牌型支持 Redeal 代数：balanced / semibalanced / 并集 / 差集', () => {
    const semi = emptyDealConditions();
    semi.seats.N.shape = 'semibalanced';
    const builtSemi = buildDealConditions(semi);
    expect(builtSemi.errors).toEqual([]);
    const hand5422 = handViewFromCards(
      ['SA', 'SK', 'S2', 'S3', 'S4', 'HA', 'H3', 'H4', 'H5', 'DK', 'D3', 'C4', 'C5'],
      'N',
    );
    expect(matches(builtSemi.seats.N as Constraint, hand5422)).toBe(true);
    const balanced = emptyDealConditions();
    balanced.seats.N.shape = 'balanced';
    const builtBalanced = buildDealConditions(balanced);
    expect(builtBalanced.errors).toEqual([]);
    const hand4333 = handViewFromCards(
      ['SA', 'SK', 'S2', 'HA', 'H3', 'H4', 'DK', 'D3', 'D4', 'C4', 'C3', 'C2', 'C5'],
      'N',
    );
    expect(matches(builtBalanced.seats.N as Constraint, hand4333)).toBe(true);

    const minus = emptyDealConditions();
    minus.seats.S.shape = '(54)xx-(54)(40)';
    const builtMinus = buildDealConditions(minus);
    expect(builtMinus.errors).toEqual([]);
    const fiveFour22 = handViewFromCards(
      ['SA', 'SK', 'S2', 'S3', 'S4', 'HA', 'HK', 'H3', 'H4', 'D2', 'D3', 'C4', 'C5'],
      'S',
    );
    const fiveFour40 = handViewFromCards(
      ['SA', 'SK', 'S2', 'S3', 'S4', 'HA', 'HK', 'H3', 'H4', 'D2', 'D3', 'D4', 'D5'],
      'S',
    );
    expect(matches(builtMinus.seats.S as Constraint, fiveFour22)).toBe(true);
    expect(matches(builtMinus.seats.S as Constraint, fiveFour40)).toBe(false);
  });

  it('牌型用 | 分隔多个模式（或关系）', () => {
    const state = emptyDealConditions();
    state.seats.N.shape = '4333 | x55x';
    const built = buildDealConditions(state);
    expect(built.errors).toEqual([]);
    expect(built.summary[0]).toContain('4333');
    expect(built.summary[0]).toContain('x55x');

    const semibalan = handViewFromCards(
      ['SA', 'SK', 'SQ', 'SJ', 'S2', 'HA', 'H3', 'DK', 'D3', 'C4', 'C3', 'C2', 'C5'],
      'N',
    );
    expect(matches(built.seats.N as Constraint, semibalan)).toBe(false);
    const x55x = handViewFromCards(
      ['SA', 'SK', 'S2', 'HA', 'HK', 'HQ', 'HJ', 'H2', 'D2', 'D3', 'D4', 'D5', 'D6'],
      'N',
    );
    expect(matches(built.seats.N as Constraint, x55x)).toBe(true);
  });

  it('必含牌标准化（S10→ST）、支持「任一」', () => {
    const state = emptyDealConditions();
    state.seats.E.holds = 'SA, s10  hk';
    state.seats.E.holdsAll = false;
    const built = buildDealConditions(state);
    expect(built.errors).toEqual([]);
    const c = built.seats.E as Constraint;
    expect(c.kind).toBe('holds');
    expect(c.kind === 'holds' && c.cards).toEqual(['SA', 'ST', 'HK']);
    expect(c.kind === 'holds' && c.all).toBe(false);
    const hasOne = handViewFromCards(
      ['SA', 'S2', 'S3', 'S4', 'S5', 'H3', 'H4', 'D2', 'D3', 'D4', 'C2', 'C3', 'C4'],
      'E',
    );
    expect(matches(c, hasOne)).toBe(true);
    const hasNone = handViewFromCards(
      ['SQ', 'S2', 'S3', 'S4', 'S5', 'H3', 'H4', 'D2', 'D3', 'D4', 'C2', 'C3', 'C4'],
      'E',
    );
    expect(matches(c, hasNone)).toBe(false);
  });

  it('预置牌解析并检测重复与非法格式', () => {
    const ok = build({ predeal: 'N: SA SK S10\n\nE：HA HK' });
    expect(ok.errors).toEqual([]);
    expect(ok.predeal).toEqual(['N: SA SK ST', 'E: HA HK']);

    const dup = build({ predeal: 'N: SA\nE: SA' });
    expect(dup.errors.join(' ')).toContain('SA 被重复指定');

    const badLine = build({ predeal: 'SA SK' });
    expect(badLine.errors.join(' ')).toContain('格式应为');

    const badCard = build({ predeal: 'N: SX' });
    expect(badCard.errors.join(' ')).toContain('不是合法牌张');
  });

  it('非法范围/牌型/指标/尝试次数给出中文错误', () => {
    const state = emptyDealConditions();
    state.seats.S.hcpMin = '20';
    state.seats.S.hcpMax = '10';
    state.seats.S.shape = '555';
    state.seats.S.evalName = 'ltc';
    state.maxAttempts = '0';
    const built = buildDealConditions(state);
    const text = built.errors.join('\n');
    expect(text).toContain('下限 20 大于上限 10');
    expect(text).toContain('牌型「555」非法');
    expect(text).toContain('请填写范围');
    expect(text).toContain('最大尝试次数需为 1–2000000 的整数');
  });

  it('D28/D36: 练习台可同时限制多个指标，并支持单套顶三张与自定义权重', () => {
    const names = EVALUATOR_OPTIONS.map((o) => o.value).filter(Boolean);
    expect(names).toContain('top3');
    const state = emptyDealConditions();
    state.seats.S.evalName = 'top3';
    state.seats.S.evalSuit = 'S';
    state.seats.S.evalMin = '2';
    state.seats.S.eval2Name = 'controls';
    state.seats.S.eval2Min = '3';
    state.seats.S.customWeights = '4,3,2,1';
    state.seats.S.customMin = '15';
    state.seats.S.customMax = '17';
    const built = buildDealConditions(state);
    expect(built.errors).toEqual([]);
    const text = JSON.stringify(built.seats.S);
    expect(text).toContain('"name":"top3"');
    expect(text).toContain('"suit":"S"');
    expect(text).toContain('"name":"controls"');
    expect(text).toContain('"name":"custom"');
  });

  it('D28/D36: 练习台可选指标覆盖 Redeal 的 HCP、控制数、顶三张和套质量，并包含挡张与关键张', () => {
    const names = EVALUATOR_OPTIONS.map((o) => o.value).filter(Boolean);
    for (const name of ['hcp', 'controls', 'top3', 'suitQuality', 'stoppers', 'keycards', 'suitHcp', 'semiBalanced', 'ruleOf15s', 'losers', 'newltc', 'qp', 'pt', 'freakness', 'l1', 'l2', 'l3', 'l4']) {
      expect(names, name).toContain(name);
    }
    const suitNames = EVALUATOR_OPTIONS.filter((o) => o.suit).map((o) => o.value);
    for (const name of ['qp', 'losers', 'newltc', 'pt', 'hcp']) {
      expect(suitNames, name).toContain(name);
    }
    const suitQp = emptyDealConditions();
    suitQp.seats.S.evalName = 'qp';
    suitQp.seats.S.evalSuit = 'S';
    suitQp.seats.S.evalMin = '5';
    const builtQp = buildDealConditions(suitQp);
    expect(builtQp.errors).toEqual([]);
    expect(builtQp.seats.S).toMatchObject({ kind: 'eval', name: 'qp', min: 5, args: { suit: 'S' } });
    const wholeQp = emptyDealConditions();
    wholeQp.seats.S.evalName = 'qp';
    wholeQp.seats.S.evalMin = '8';
    const builtWhole = buildDealConditions(wholeQp);
    expect(builtWhole.errors).toEqual([]);
    expect(builtWhole.seats.S).toMatchObject({ kind: 'eval', name: 'qp', min: 8 });
    expect((builtWhole.seats.S as { args?: unknown }).args).toBeUndefined();
    const state = emptyDealConditions();
    state.seats.S.evalName = 'stoppers';
    state.seats.S.evalSuit = 'H';
    state.seats.S.evalMin = '1';
    const built = buildDealConditions(state);
    expect(built.errors).toEqual([]);
    expect(built.seats.S).toMatchObject({ kind: 'eval', name: 'stoppers', min: 1, args: { suit: 'H' } });
  });

  it('其他指标（LTC）与花色长度组合成有效约束', () => {
    const state = emptyDealConditions();
    state.seats.W.hcpMin = '5';
    state.seats.W.hcpMax = '10';
    state.seats.W.suits.H.min = '6';
    state.seats.W.evalName = 'ltc';
    state.seats.W.evalMin = '5';
    state.seats.W.evalMax = '8';
    const built = buildDealConditions(state);
    expect(built.errors).toEqual([]);
    expect(built.summary.join(' ')).toContain('红心 6 张以上');
    expect(built.summary.join(' ')).toContain('输张数（LTC）');
    const hand = handViewFromCards(
      ['SQ', 'S3', 'S2', 'HQ', 'HJ', 'H2', 'H3', 'H4', 'H5', 'H6', 'D4', 'C3', 'C2'],
      'W',
    );
    expect(matches(built.seats.W as Constraint, hand)).toBe(true);
  });

  it('D28/D36: 快捷牌型可按类别和关键字筛选，指标类覆盖 QP / 输张 / 半均型', () => {
    expect(PRESET_CATEGORIES.some((c) => c.id === 'metrics')).toBe(true);
    expect(filterPresets('', 'metrics').map((p) => p.value)).toEqual(expect.arrayContaining(['s-qp-8', 's-losers-max-7', 's-semibalanced']));
    expect(filterPresets('弱二', 'all').some((p) => p.value === 's-weak-two-h')).toBe(true);
    expect(filterPresets('弱二', 'nt')).toEqual([]);
    const qp = buildDealConditions(applyConditionPreset('s-qp-8'));
    expect(qp.errors).toEqual([]);
    expect(qp.summary.join(' ')).toMatch(/QP|A=3/);
  });

  it('D28/D36: 练习台脚本覆盖 Redeal 的 initial / accept / do / final', () => {
    expect(buildDealScript({ accept: '', initial: '', do: '', final: '' })).toBeUndefined();
    expect(buildDealScript({ accept: 'd.S.hcp >= 12', initial: '', do: '', final: '' })).toBe('({accept: d => (d.S.hcp >= 12)})');
    const script = buildDealScript({
      accept: 'd.S.hcp >= 12',
      initial: 'state.n = 0',
      do: 'state.n = (state.n ?? 0) + 1',
      final: 'state.n',
    });
    expect(script).toContain('initial()');
    expect(script).toContain('accept:');
    expect(script).toContain('do(d)');
    expect(script).toContain('final(n)');
    expect(script).toContain('state.n');
  });
});
