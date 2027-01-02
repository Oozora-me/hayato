import { describe, expect, it } from 'vitest';
import { BUILTIN_SYSTEMS } from '@hayato/bridge-system';
import { conventionCatalog, ruleVisible, stateVisible, systemReviewIssues } from '@/components/systems/convention-path';

/**
 * 需求对应：D8/D9/D11（叫牌路径跟随启用约定叫；约定叫可查看定义与后续；体系审阅按约定叫汇总）。
 */
describe('convention path and review (D8/D9/D11)', () => {
  const doc = BUILTIN_SYSTEMS[0]!;

  it('关闭的约定叫不出现在默认路径里', () => {
    const rkcb = doc.trees[0]!.states.find((s) => s.id === 'rkcb_reply_1h');
    expect(rkcb).toBeTruthy();
    expect(stateVisible(rkcb!, doc.conventions)).toBe(false);
    const ogustReply = doc.trees[0]!.states.find((s) => s.id === 'ogust_reply');
    expect(stateVisible(ogustReply!, doc.conventions)).toBe(false);

    const resp2h = doc.trees[0]!.states.find((s) => s.id === 'resp_2h')!;
    const ogust = resp2h.rules.find((r) => r.id === 'r_2h_2nt_ogust')!;
    expect(ruleVisible(ogust, doc.conventions)).toBe(false);
    expect(stateVisible(resp2h, doc.conventions)).toBe(true);
  });

  it('约定叫目录列出定义、规则和后续局面', () => {
    const catalog = conventionCatalog(doc);
    const stayman = catalog.find((item) => item.id === 'stayman');
    expect(stayman?.name).toMatch(/Stayman/);
    expect(stayman?.description.length).toBeGreaterThan(4);
    expect(stayman?.rules.length).toBeGreaterThan(0);
    expect(stayman?.followUps.length).toBeGreaterThan(0);

    const forcing = catalog.find((item) => item.id === 'forcing_1nt');
    expect(forcing?.enabled).toBe(true);
    expect(forcing?.followUps.some((s) => s.id === 'rebid_1h_1nt' || s.pattern.includes('1NT'))).toBe(true);
  });

  it('审阅清单标出阻击开叫后续和关闭约定叫，不要求逐条翻 1600 条规则', () => {
    const issues = systemReviewIssues(doc);
    expect(issues.some((issue) => issue.kind === 'missing-follow-up' && /3H|4H|阻击/.test(issue.text))).toBe(false);
    expect(issues.some((issue) => issue.kind === 'disabled-on-path' && /rkcb|ogust|splinter|two_way/.test(issue.text))).toBe(false);
    expect(issues.some((issue) => issue.kind === 'forcing-pass')).toBe(false);
  });
});
