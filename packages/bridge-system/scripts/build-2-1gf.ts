import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 2/1GF 体系生成器（设计 08 §7）。
 * 以入库 JSON 为基线，按声明式补丁生成下一版本（v23+）。
 * 幂等：重复执行输出一致；与入库 JSON 不一致时由 generator.test.ts 报错。
 */

type Any = Record<string, any>;

const and = (...xs: Any[]): Any => ({ kind: 'and', of: xs.flat().filter(Boolean) });
const or = (...xs: Any[]): Any => ({ kind: 'or', of: xs.flat().filter(Boolean) });
const not = (x: Any): Any => ({ kind: 'not', of: x });
const hcpC = (min?: number, max?: number): Any => ({ kind: 'hcp', ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) });
const lenC = (suit: string, min?: number, max?: number): Any => ({ kind: 'suitLength', suit, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) });
const shapeC = (pattern: string): Any => ({ kind: 'shape', pattern });
const evC = (name: string, min?: number, max?: number, args?: Any): Any => ({
  kind: 'eval', name, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(args ? { args } : {}),
});
const trueC = (): Any => ({ kind: 'true' });
const BAL = () => or(shapeC('(4333)'), shapeC('(4432)'), shapeC('(5332)'), shapeC('(5422)'));
const BAL_OPEN = () => or(shapeC('(4333)'), shapeC('(4432)'), shapeC('(5332)'));

/** 递归查找并替换指定 kind 的节点（克隆） */
function mapNode(node: Any, target: string, fn: (n: Any) => Any): Any {
  if (!node || typeof node !== 'object') return node;
  if (node.kind === target) return fn({ ...node });
  if (node.kind === 'and' || node.kind === 'or') return { ...node, of: (node.of as Any[]).map((x: Any) => mapNode(x, target, fn)) };
  if (node.kind === 'not' || node.kind === 'seat') return { ...node, of: mapNode(node.of, target, fn) };
  return node;
}

function setHcp(rule: Any, min?: number, max?: number): void {
  let found = false;
  const next = mapNode(rule.requires, 'hcp', (n) => {
    found = true;
    const out: Any = { ...n };
    if (min !== undefined) out.min = min;
    if (max !== undefined) out.max = max;
    return out;
  });
  if (!found) throw new Error(`setHcp: ${rule.id} 没有 hcp 节点`);
  rule.requires = next;
}

function setLen(rule: Any, suit: string, min?: number, max?: number): void {
  let found = false;
  const next = mapNode(rule.requires, 'suitLength', (n) => {
    if (n.suit !== suit) return n;
    found = true;
    const out: Any = { ...n };
    if (min !== undefined) out.min = min;
    if (max !== undefined) out.max = max;
    return out;
  });
  if (found) rule.requires = next;
  else rule.requires = and(rule.requires ?? trueC(), lenC(suit, min, max));
}

function addReq(rule: Any, extra: Any): void {
  rule.requires = and(rule.requires ?? trueC(), extra);
}

export function buildTwoOverOneGf(base: Any): Any {
  const doc: Any = JSON.parse(JSON.stringify(base));
  const main = doc.trees[0];
  const allStates = (): Any[] => [...main.states, ...Object.values(doc.sharedTrees as Record<string, Any>).flatMap((t: Any) => t.states as Any[])];
  const stateOf = (id: string): Any => {
    const s = allStates().find((x) => x.id === id);
    if (!s) throw new Error(`state not found: ${id}`);
    return s;
  };
  const patchRule = (stateId: string, ruleId: string, fields: Any): void => {
    const s = stateOf(stateId);
    const r = s.rules.find((x: Any) => x.id === ruleId);
    if (!r) throw new Error(`rule not found: ${stateId}/${ruleId}`);
    for (const [k, v] of Object.entries(fields)) {
      if (v === null) delete r[k];
      else r[k] = v;
    }
  };
  const touch = (stateId: string, ruleId: string, fn: (r: Any) => void): void => {
    const s = stateOf(stateId);
    const r = s.rules.find((x: Any) => x.id === ruleId);
    if (!r) throw new Error(`rule not found: ${stateId}/${ruleId}`);
    fn(r);
  };
  const addRule = (stateId: string, rule: Any): void => {
    const s = stateOf(stateId);
    const i = s.rules.findIndex((x: Any) => x.id === rule.id);
    if (i >= 0) s.rules[i] = rule;
    else s.rules.push(rule);
  };
  const upsertState = (state: Any, where: 'main' | { template: string } = 'main'): void => {
    const target = where === 'main' ? main.states : doc.sharedTrees[(where as Any).template].states;
    const i = target.findIndex((s: Any) => s.id === state.id);
    if (i >= 0) target[i] = state;
    else target.push(state);
  };
  const R = (id: string, priority: number, call: string | null, explain: string, requires: Any, extra: Any = {}): Any => ({
    id, priority, ...(call ? { call } : {}), explain, requires, ...extra,
  });

  // ===== conventions：显式声明无同叫品自然替代（约定关闭策略）=====
  for (const conv of Object.values(doc.conventions) as Any[]) conv.fallback = 'none';
  // Blackwood：RKCB 关闭时 4NT 问 A 的默认约定（用户要求 4NT 无论走哪个约定都应被识别）
  doc.conventions.blackwood = {
    name: 'Blackwood 4NT 问 A', description: 'RKCB 关闭时 4NT 按 Blackwood 问 A 处理（答叫 5♣=0/4、5♦=1、5♥=2、5♠=3）',
    enabled: true, fallback: 'none',
  };
  // 用户要求：Jacoby 2NT 默认启用；它是一阶高花开叫后的约定性进局加叫（4+ 将牌、13+ 点），不是“问叫”
  if (doc.conventions.jacoby_2nt) {
    doc.conventions.jacoby_2nt.enabled = true;
    doc.conventions.jacoby_2nt.description = '同伴一阶高花开叫后应叫 2NT：13 点以上、4 张以上将牌配合的约定性进局加叫（逼叫到局；开叫人按 3x 短套/3M/3NT/4M 答叫）';
  }

  // ===== st_opening =====
  patchRule('st_opening', 'r_open_1nt', { requires: and(hcpC(15, 17), BAL_OPEN(), lenC('H', undefined, 4), lenC('S', undefined, 4)) });
  patchRule('st_opening', 'r_open_1h', { priority: 172 });
  patchRule('st_opening', 'r_open_1s', { priority: 171 });
  addRule('st_opening', R('r_open_1d_4432', 163, '1D', '1♦ 开叫：4-4 高花 3-2 低花（♦3 ♣2）', and(hcpC(11, 21), lenC('D', 3, 3), lenC('S', 4, 13), lenC('H', 4, 13))));
  addRule('st_opening', R('r_open_2c_19', 201, '2C', '2♣ 强开叫（19-21 点且 6+ 长套；22+ 同见 2♣ 强开叫）', and(hcpC(19, 21), or(lenC('S', 6), lenC('H', 6), lenC('D', 6), lenC('C', 6))), {
    convention: 'strong_two_club', alert: { required: true, text: '2♣ 强开叫（19-21 点 6+ 长套）' }, establishes: { forcing: 'game', gameForce: true },
  }));
  patchRule('st_opening', 'r_open_2h_weak', { requires: and(hcpC(6, 10), lenC('H', 6, 13), lenC('S', undefined, 3)) });
  patchRule('st_opening', 'r_open_2s_weak', { requires: and(hcpC(6, 10), lenC('S', 6, 13), lenC('H', undefined, 3)) });
  patchRule('st_opening', 'r_open_3c_preempt', { priority: 158 });
  patchRule('st_opening', 'r_open_3d_preempt', { priority: 158 });
  patchRule('st_opening', 'r_open_3s_preempt', { priority: 158 });
  for (const s of ['C', 'D', 'H', 'S']) patchRule('st_opening', `r_open_4${s.toLowerCase()}_preempt`, { priority: 155 });
  addRule('st_opening', R('r_open_pass_rule15', 178, 'P', '第四家轻开叫不足时 Pass（不足 12 点，且 HCP + ♠ 长度 < 15）', and(hcpC(0, 11), evC('ruleOf15s', 0, 14)), {
    when: { last_call: 'P', partner_passed: true, rho_last_call: 'P', lho_last_call: 'P' },
  }));

  // ===== resp_1c =====
  patchRule('resp_1c', 'r_1c_1d', { requires: and(hcpC(6, 37), lenC('D', 4, 13), or(lenC('D', 5, 13), not(BAL()))) });
  addRule('resp_1c', R('r_1c_2nt_inv', 166, '2NT', '2NT 邀请：11-12 点均型且无 4 张高花', and(hcpC(11, 12), BAL(), lenC('H', undefined, 3), lenC('S', undefined, 3)), {
    shows: and(hcpC(11, 12), BAL(), lenC('H', undefined, 3), lenC('S', undefined, 3)), establishes: { forcing: 'none' },
  }));
  addRule('resp_1c', R('r_1c_3d_inv', 165, '3D', '3♦ 邀请：11-12 点、6 张以上方块、无 4 张高花', and(hcpC(11, 12), lenC('D', 6, 13), lenC('H', undefined, 3), lenC('S', undefined, 3)), {
    shows: and(hcpC(11, 12), lenC('D', 6, 13), lenC('H', undefined, 3), lenC('S', undefined, 3)), establishes: { forcing: 'none' },
  }));
  addRule('resp_1c', R('r_1c_3nt_bal', 167, '3NT', '3NT 应叫：13-17 点均型且无 4 张高花', and(hcpC(13, 17), BAL(), lenC('H', undefined, 3), lenC('S', undefined, 3))));

  // ===== resp_1d =====
  addRule('resp_1d', R('r_1d_3d_limit', 168, '3D', '3♦ 限制性加叫：10-12 点 5+ ♦', and(hcpC(10, 12), lenC('D', 5, 13)), {
    shows: and(hcpC(10, 12), lenC('D', 5, 13)), establishes: { forcing: 'none', agreedSuit: 'D' },
  }));
  addRule('resp_1d', R('r_1d_2nt_inv', 167, '2NT', '2NT 邀请：11-12 点均型且无 4 张高花', and(hcpC(11, 12), BAL(), lenC('H', undefined, 3), lenC('S', undefined, 3)), {
    shows: and(hcpC(11, 12), BAL(), lenC('H', undefined, 3), lenC('S', undefined, 3)), establishes: { forcing: 'none' },
  }));
  addRule('resp_1d', R('r_1d_3c_inv', 165, '3C', '3♣ 邀请：11-12 点、6 张以上梅花、无 4 张高花', and(hcpC(11, 12), lenC('C', 6, 13), lenC('H', undefined, 3), lenC('S', undefined, 3)), {
    shows: and(hcpC(11, 12), lenC('C', 6, 13), lenC('H', undefined, 3), lenC('S', undefined, 3)), establishes: { forcing: 'none' },
  }));
  addRule('resp_1d', R('r_1d_3nt_bal', 169, '3NT', '3NT 应叫：13-17 点均型且无 4 张高花', and(hcpC(13, 17), BAL(), lenC('H', undefined, 3), lenC('S', undefined, 3))));

  // ===== resp_1h / resp_1s =====
  addRule('resp_1h', R('r_1h_2d_good6', 185, '2D', '2♦ 二盖一逼局（好 6 张套，10-12 点）', and(hcpC(10, 12), lenC('D', 6, 13)), { convention: 'two_over_one_gf', alert: { required: true, text: '二盖一逼局' }, establishes: { forcing: 'game', gameForce: true } }));
  addRule('resp_1h', R('r_1h_2c_good6', 184, '2C', '2♣ 二盖一逼局（好 6 张套，10-12 点）', and(hcpC(10, 12), lenC('C', 6, 13)), { convention: 'two_over_one_gf', alert: { required: true, text: '二盖一逼局' }, establishes: { forcing: 'game', gameForce: true } }));
  addRule('resp_1s', R('r_1s_2d_good6', 185, '2D', '2♦ 二盖一逼局（好 6 张套，10-12 点）', and(hcpC(10, 12), lenC('D', 6, 13)), { convention: 'two_over_one_gf', alert: { required: true, text: '二盖一逼局' }, establishes: { forcing: 'game', gameForce: true } }));
  addRule('resp_1s', R('r_1s_2c_good6', 184, '2C', '2♣ 二盖一逼局（好 6 张套，10-12 点）', and(hcpC(10, 12), lenC('C', 6, 13)), { convention: 'two_over_one_gf', alert: { required: true, text: '二盖一逼局' }, establishes: { forcing: 'game', gameForce: true } }));
  for (const [st, v] of [['resp_1h', 'H'], ['resp_1s', 'S']] as const) {
    for (const r of stateOf(st).rules) {
      if (r.convention === 'splinter') r.priority = r.id === 'r_1h_splinter_4s' ? 194 : 195;
      if (r.convention === 'jacoby_2nt') r.priority = 196;
      if (r.convention === 'rkcb') r.priority = 197;
    }
    // splinter over 1H/1S use support of opener major
    void v;
  }

  // ===== resp_2s / resp_2h：2NT 问叫不依赖 ogust 开关（自然问叫），答叫仍受 ogust 控制 =====
  for (const [st, id] of [['resp_2s', 'r_2s_2nt_ogust'], ['resp_2h', 'r_2h_2nt_ogust']] as const) {
    touch(st, id, (r) => {
      delete r.convention;
      r.explain = '2NT 问叫：逼叫一轮，询问弱二开叫的单套特征/牌力（3♣/3♦/3♥ 按体系约定答叫）';
    });
  }

  // ===== overcall_1d / overcall_2d =====
  patchRule('overcall_1d', 'r_oc_1d_x', { priority: 176 });
  patchRule('overcall_1d', 'r_oc_1d_1nt', { priority: 177, requires: and(hcpC(15, 18), BAL()) });
  addRule('overcall_1h', R('r_oc_1h_pass', 10, 'P', 'Pass：0-11 点无 5 张套（含 4333 均型 11 点）', hcpC(0, 11)));
  patchRule('overcall_2d', 'r_oc_2d_2nt', { priority: 187 });
  patchRule('overcall_2d', 'r_oc_2d_h', { priority: 185 });
  patchRule('overcall_2d', 'r_oc_2d_s', { priority: 186 });

  // ===== bal_1h =====
  touch('bal_1h', 'r_bal_1h_x', (r) => {
    r.priority = 180;
    r.requires = and(hcpC(8, 18), lenC('H', undefined, 2));
  });
  addRule('bal_1h', R('r_bal_1h_2c', 171, '2C', '平衡 2♣：10-19 点 5+ ♣', and(hcpC(10, 19), lenC('C', 5, 13))));

  patchRule('bal_1d', 'r_bal_1d_1s', { priority: 181 });
  addRule('bal_1s', R('r_bal_1s_3d_7', 182, '3D', '平衡 3♦：8-14 点 6+ ♦（长套优先于加倍）', and(hcpC(8, 14), lenC('D', 6, 13))));
  // ===== comp_* 负加倍/新花 =====
  touch('comp_1h_1s', 'r_comp_1h_1s_negx', (r) => { r.requires = and(hcpC(8, 11), lenC('D', 4, 5), lenC('H', undefined, 3)); });
  patchRule('comp_1h_1s', 'r_comp_1h_1s_2d', { requires: and(hcpC(6, 37), lenC('D', 5, 13)), call: '2D' });
  patchRule('comp_1h_1s', 'r_comp_1h_1s_2c', { requires: and(hcpC(6, 37), lenC('C', 5, 13)), call: '2C' });
  touch('comp_1c_1s', 'r_comp_1c_1s_cue', (r) => { r.requires = and(hcpC(10, 37), lenC('C', 3, 13), lenC('H', undefined, 4), lenC('D', undefined, 4)); });
  patchRule('comp_1c_1h', 'r_comp_1c_1h_negx', { requires: and(hcpC(8, 11), lenC('S', 4, 4)) });
  patchRule('comp_1c_1h', 'r_comp_1c_1h_1nt', { requires: and(hcpC(8, 12), evC('suitHcp', 3, 13, { suit: 'H' }), lenC('H', undefined, 5)) });
  patchRule('comp_1c_1s', 'r_comp_1c_1s_negx', { requires: and(hcpC(8, 11), lenC('H', 4, 4)) });
  touch('comp_1c_1s', 'r_comp_1c_1s_2h', (r) => setHcp(r, 8, 37));
  patchRule('comp_1s_2c', 'r_comp_1s_2c_negx', { requires: and(hcpC(8, 11), lenC('H', 4, 4)) });
  touch('comp_1s_2c', 'r_comp_1s_2c_2h', (r) => setHcp(r, 8, 37));
  patchRule('comp_1c_1d', 'r_comp_1c_1d_1s', { requires: and(hcpC(5, 37), lenC('S', 5, 13)) });
  patchRule('comp_1c_1d', 'r_comp_1c_1d_1h', { requires: and(hcpC(5, 37), lenC('H', 5, 13)) });
  addRule('comp_1d_x', R('r_comp_1d_x_2s_weak', 176, '2S', '弱跳叫 2♠：4-9 点 6+ ♠', and(hcpC(4, 9), lenC('S', 6, 13))));
  addRule('comp_1s_x', R('r_comp_1s_x_raise3_preempt', 176, '3S', '阻击加叫 3♠：4 张支持弱牌', and(hcpC(0, 6), lenC('S', 4, 13))));
  for (const st of ['comp_1h_x', 'comp_1d_x', 'comp_1s_x']) {
    for (const r of stateOf(st).rules) {
      if (/^r_comp_.*_new_[shdc]$/.test(r.id)) setHcp(r, 6, 9);
    }
  }

  // ===== support_dbl_1d_1s_2c =====
  touch('support_dbl_1d_1s_2c', 'r_sd_1d_1s_2c_2nt', (r) => setHcp(r, 12, 17));

  // ===== accept_1nt_transfer_3h/3s =====
  touch('accept_1nt_transfer_3h', 'r_acc_1nt_2h_3h_4h', (r) => setLen(r, 'H', 2, 13));
  touch('accept_1nt_transfer_3s', 'r_acc_1nt_2s_3s_4s', (r) => setLen(r, 'S', 2, 13));

  // ===== checkback_1nt：4NT 定量邀请（不依赖 two_way_checkback 开关）=====
  addRule('checkback_1nt', R('r_checkback_4nt_quant', 171, '4NT', '4NT 定量邀请：18-19 点均型，邀请 6NT', hcpC(18, 19)));

  // ===== rebid_1c_1m =====
  patchRule('rebid_1c_1m', 'r_rebid_1c_1m_1nt', { requires: and(hcpC(11, 14), BAL()), priority: 168 });
  patchRule('rebid_1c_1m', 'r_rebid_1c_1m_2c', { requires: and(hcpC(11, 14), lenC('C', 5, 13)), priority: 160 });
  patchRule('rebid_1c_1m', 'r_rebid_1c_1m_2d', { priority: 158 });
  patchRule('rebid_1c_1m', 'r_rebid_1c_1m_1s', { requires: and(hcpC(10, 18), lenC('S', 4, 13)), priority: 173 });
  patchRule('rebid_1c_1m', 'r_rebid_1c_1m_2s_reverse', { requires: and(hcpC(16, 21), lenC('S', 4, 13), not(BAL_OPEN())), priority: 174 });
  touch('rebid_1c_1m', 'r_rebid_1c_1m_2h', (r) => {
    r.priority = 174;
    r.requires = and(hcpC(11, 14), lenC('H', 4, 13), BAL());
    r.explain = '2♥ 单加叫：4 张支持 11-14 点（均型）';
  });
  touch('rebid_1c_1m', 'r_rebid_1c_1m_2s', (r) => {
    r.priority = 174;
    r.requires = and(hcpC(11, 16), or(lenC('S', 4, 13), and(lenC('S', 3, 3), not(BAL()))));
    r.explain = '2♠ 加叫：4 张支持或 3 张支持的不均型';
  });
  addRule('rebid_1c_1m', R('r_rebid_1c_1m_1h', 173, '1H', '1♥ 顺叫：10-18 点 4+ ♥', and(hcpC(10, 18), lenC('H', 4, 13)), { when: { partner_last_call: '1D' } }));
  addRule('rebid_1c_1m', R('r_rebid_1c_1m_3h_jump', 174, '3H', '3♥ 跳加叫：4 张支持的不均型 12-15 点', and(hcpC(12, 15), lenC('H', 4, 13), not(BAL())), { when: { partner_last_call: '1H' } }));
  addRule('rebid_1c_1m', R('r_rebid_1c_1m_3c_jump', 176, '3C', '3♣ 跳再叫：10-14 点 8+ ♣（不逼叫）', and(hcpC(10, 14), lenC('C', 8, 13))));

  // ===== rebid_1d_1m =====
  patchRule('rebid_1d_1m', 'r_rebid_1d_1m_1nt', { requires: and(hcpC(11, 14), BAL()), priority: 168 });
  patchRule('rebid_1d_1m', 'r_rebid_1d_1m_2c', { priority: 160 });
  patchRule('rebid_1d_1m', 'r_rebid_1d_1m_1s', { requires: and(hcpC(10, 18), lenC('S', 4, 13)), priority: 173 });
  patchRule('rebid_1d_1m', 'r_rebid_1d_1m_2s_reverse', { requires: and(hcpC(16, 21), lenC('S', 4, 13), not(BAL_OPEN())), priority: 175 });
  patchRule('rebid_1d_1m', 'r_rebid_1d_1m_2h_reverse', { requires: and(hcpC(16, 21), lenC('H', 4, 13), not(BAL_OPEN())), priority: 174 });
  touch('rebid_1d_1m', 'r_rebid_1d_1m_2h', (r) => {
    r.priority = 174;
    r.requires = and(hcpC(11, 14), lenC('H', 4, 13), BAL());
    r.explain = '2♥ 单加叫：4 张支持 11-14 点（均型）';
  });
  touch('rebid_1d_1m', 'r_rebid_1d_1m_2s', (r) => {
    r.priority = 174;
    r.requires = and(hcpC(11, 16), or(lenC('S', 4, 13), and(lenC('S', 3, 3), not(BAL()))));
    r.explain = '2♠ 加叫：4 张支持或 3 张支持的不均型';
  });
  addRule('rebid_1d_1m', R('r_rebid_1d_1m_3h_jump', 174, '3H', '3♥ 跳加叫：4 张支持的不均型 12-15 点', and(hcpC(12, 15), lenC('H', 4, 13), not(BAL())), { when: { partner_last_call: '1H' } }));
  addRule('rebid_1d_1m', R('r_rebid_1d_1s_splinter_4c', 195, '4C', '4♣ 断层加叫（splinter）：13-17 点 4+ ♦ 4+ ♠ ♣ 单缺', and(hcpC(13, 17), lenC('D', 4, 13), lenC('S', 4, 13), lenC('C', undefined, 1)), {
    when: { partner_last_call: '1S' }, convention: 'splinter', alert: { required: true, text: 'splinter：♣ 单缺，♦♠ 配合，逼局' }, establishes: { forcing: 'game', gameForce: true, agreedSuit: 'S' },
  }));
  addRule('rebid_1d_1m', R('r_rebid_1d_1s_splinter_4h', 195, '4H', '4♥ 断层加叫（splinter）：13-17 点 4+ ♦ 4+ ♠ ♥ 单缺', and(hcpC(13, 17), lenC('D', 4, 13), lenC('S', 4, 13), lenC('H', undefined, 1)), {
    when: { partner_last_call: '1S' }, convention: 'splinter', alert: { required: true, text: 'splinter：♥ 单缺，♦♠ 配合，逼局' }, establishes: { forcing: 'game', gameForce: true, agreedSuit: 'S' },
  }));
  addRule('rebid_1d_1m', R('r_rebid_1d_1h_splinter_3s', 195, '3S', '3♠ 断层加叫（splinter）：13-17 点 4+ ♦ 4+ ♥ ♠ 单缺', and(hcpC(13, 17), lenC('D', 4, 13), lenC('H', 4, 13), lenC('S', undefined, 1)), {
    when: { partner_last_call: '1H' }, convention: 'splinter', alert: { required: true, text: 'splinter：♠ 单缺，♦♥ 配合，逼局' }, establishes: { forcing: 'game', gameForce: true, agreedSuit: 'H' },
  }));

  // ===== rebid_1d_1nt =====
  patchRule('rebid_1d_1nt', 'r_rebid_1d_1nt_2c', { requires: and(hcpC(11, 17), lenC('C', 4, 13)), priority: 164 });
  patchRule('rebid_1d_1nt', 'r_rebid_1d_1nt_2h', { requires: and(hcpC(11, 17), lenC('H', 4, 13)), priority: 166 });
  patchRule('rebid_1d_1nt', 'r_rebid_1d_1nt_2s', { requires: and(hcpC(11, 17), lenC('S', 4, 13)), priority: 163 });

  // ===== rebid_1h_1nt =====
  patchRule('rebid_1h_1nt', 'r_rebid_1h_1nt_2c', { requires: and(hcpC(11, 14), lenC('C', 4, 13)), priority: 160 });
  patchRule('rebid_1h_1nt', 'r_rebid_1h_1nt_2d', { requires: and(hcpC(11, 14), lenC('D', 4, 13)), priority: 158 });
  patchRule('rebid_1h_1nt', 'r_rebid_1h_1nt_2h', { requires: and(hcpC(11, 14), lenC('H', 6, 13)), priority: 174 });
  patchRule('rebid_1h_1nt', 'r_rebid_1h_1nt_2nt', { requires: and(hcpC(18, 19), BAL()), priority: 172 });
  addRule('rebid_1h_1nt', R('r_rebid_1h_1nt_pass', 150, 'P', '半逼叫 1NT 后 Pass：11-15 点均型 5 张 ♥', and(hcpC(11, 15), lenC('H', undefined, 5), BAL())));

  // ===== rebid_1s_1nt =====
  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2c', { requires: and(hcpC(11, 14), lenC('C', 4, 13)), priority: 170 });
  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2d', { requires: and(hcpC(11, 14), lenC('D', 4, 13)), priority: 160 });
  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2h', { requires: and(hcpC(11, 14), lenC('H', 4, 13)), priority: 164 });
  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2s', { requires: and(hcpC(10, 14), lenC('S', 6, 13)), priority: 174 });

  // ===== rebid_1h_1s =====
  patchRule('rebid_1h_1s', 'r_rebid_1h_1s_2h', { requires: and(hcpC(11, 14), lenC('H', 6, 13), lenC('D', undefined, 4), lenC('C', undefined, 4)), priority: 170 });
  patchRule('rebid_1h_1s', 'r_rebid_1h_1s_2c', { priority: 166 });
  patchRule('rebid_1h_1s', 'r_rebid_1h_1s_2d', { priority: 164 });
  addRule('rebid_1h_1s', R('r_rebid_1h_1s_3h_jump', 173, '3H', '3♥ 跳再叫：12-14 点 7+ ♥', and(hcpC(12, 14), lenC('H', 7, 13))));
  addRule('rebid_1h_1s', R('r_rebid_1h_1s_4h', 174, '4H', '4♥：15-21 点 6+ ♥（过强不宜邀请）', and(hcpC(15, 21), lenC('H', 6, 13))));

  // ===== rebid_1s_2x =====
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_2s', { requires: and(hcpC(11, 14), lenC('S', 6, 13)), priority: 172 });
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_2nt', { requires: and(hcpC(12, 14), BAL()), priority: 174 });
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_3nt', { requires: and(hcpC(15, 17), BAL()), priority: 176 });
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_4s', { requires: and(hcpC(18, 21), lenC('S', 5, 13)), priority: 178 });
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_3c', { requires: and(hcpC(12, 14), lenC('C', 4, 13)), priority: 175 });
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_3d', { requires: and(hcpC(12, 14), lenC('D', 4, 13)), priority: 175 });
  patchRule('rebid_1s_2x', 'r_rebid_1s_2x_3h', { requires: and(hcpC(12, 14), lenC('H', 3, 13), not(BAL())), priority: 168 });
  addRule('rebid_1s_2x', R('r_rebid_1s_2x_2s_unbal', 165, '2S', '2♠ 再叫：11-14 点 5 张 ♠ 的不均型', and(hcpC(11, 14), lenC('S', 5, 13), not(BAL())), { when: { partner_last_call: ['2C', '2D', '2H'] } }));

  // ===== resp_rebid_1s_1nt_2c =====
  addRule('resp_rebid_1s_1nt_2c', R('r_rr_1s_1nt_2c_2h', 164, '2H', '2♥：6-10 点 5+ ♥（示第二套/止叫）', and(hcpC(6, 10), lenC('H', 5, 13))));
  addRule('resp_rebid_1s_1nt_2c', R('r_rr_1s_1nt_2c_2d', 163, '2D', '2♦：6-10 点 5+ ♦', and(hcpC(6, 10), lenC('D', 5, 13))));

  // ===== Stayman 续叫：4NT 关键张问叫、6NT / 定量 =====
  addRule('stayman_after_2h_2s', R('r_stayman_cont_4nt_rkc_s', 182, '4NT', '4NT 关键张问叫：4 张 ♠ 支持且 16+ 点（满贯兴趣）', and(hcpC(16, 37), lenC('S', 4, 13)), {
    when: { partner_last_call: '2S' }, explain: '4NT 关键张问叫（将牌 ♠）', establishes: { asking: 'rkcb', forcing: 'game', gameForce: true, agreedSuit: 'S' },
  }));
  addRule('stayman_after_2h_2s', R('r_stayman_cont_4nt_rkc_h', 181, '4NT', '4NT 关键张问叫：4 张 ♥ 支持且 16+ 点（满贯兴趣）', and(hcpC(16, 37), lenC('H', 4, 13)), {
    when: { partner_last_call: '2H' }, explain: '4NT 关键张问叫（将牌 ♥）', establishes: { asking: 'rkcb', forcing: 'game', gameForce: true, agreedSuit: 'H' },
  }));
  // 2NT 开叫 / 2C-2NT 后续：3C Stayman 仅 4 张高花（5 张走转移）
  for (const [st, id] of [['resp_2nt_opening', 'r_2nt_3c_stayman'], ['resp_2c_2nt', 'r_2c_2nt_3c_stayman'], ['st_1nt_response', 'r_nt_2c_stayman']] as const) {
    touch(st, id, (r) => {
      r.requires = and(or(lenC('S', 4, 13), lenC('H', 4, 13)), lenC('S', undefined, 4), lenC('H', undefined, 4),
        ...(st === 'st_1nt_response' ? [or(hcpC(8, 37), and(lenC('S', 4, 13), lenC('H', 4, 13)))] : []));
    });
  }
  // 转移叫优先级高于 Stayman（当 5 张高花时）
  patchRule('resp_2nt_opening', 'r_2nt_3d_transfer', { priority: 172 });
  patchRule('resp_2nt_opening', 'r_2nt_3h_transfer', { priority: 171 });
  patchRule('resp_2c_2nt', 'r_2c_2nt_3d_transfer', { priority: 172 });
  patchRule('resp_2c_2nt', 'r_2c_2nt_3h_transfer', { priority: 171 });
  // 1NT-2D-2H 后续：3C 双套选择（5-5 低花/高花）
  addRule('transfer_1nt_2d_cont', R('r_t2d_3c', 169, '3C', '3♣：5-5 两套（♣+♥）进局选择，逼局', and(hcpC(10, 15), lenC('C', 5, 13), lenC('H', 5, 13), lenC('D', undefined, 1))));
  // ===== 简单加叫后邀请接受：1m - 1M - 2M - 3M - ? =====
  upsertState({
    id: 'gen_raise3_accept',
    pattern: '(1C|1D) - P - (1H|1S) - P - 2(H|S) - P - 3(H|S) - P - ?',
    description: '1m-1M-2M-3M 邀请后的开叫人决策（4M 接受 / Pass 拒绝）',
    rules: [
      R('r_raise3_accept_4m', 110, null, '接受邀请叫到 4 阶高花', hcpC(14, 37), {
        action: { kind: 'raise', target: 'partner_suit', level: 4 }, explain: '接受 3 阶高花邀请：4 阶进局 {call}', derivedDenies: 'off',
      }),
      R('r_raise3_decline_pass', 10, 'P', '拒绝邀请：低限 Pass', hcpC(0, 13)),
    ],
    coverage: 'partial',
  });

  // ===== 高阶阻击开叫后的争叫（3H+ / 4x 开叫）=====
  upsertState({
    id: 'gen_high_preempt',
    pattern: '(3H|3S|4C|4D|4H|4S|5C|5D|5H|5S) - ?',
    description: '对方高阶阻击开叫后的直接位置决策（加倍/Pass）',
    rules: [
      R('r_hp_bid_h_over_s', 195, null, '3♠/4♠ 阻击后叫 4♥：12-18 点 5+ ♥', and(hcpC(12, 18), lenC('H', 5, 13)), {
        when: { opp_suit: 'S' }, action: { kind: 'bid', suit: 'H' }, explain: '对方 ♠ 阻击后以 ♥ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_hp_bid_s_over_h', 195, null, '3♥/4♥ 阻击后叫 ♠：12-18 点 5+ ♠', and(hcpC(12, 18), lenC('S', 5, 13)), {
        when: { opp_suit: 'H' }, action: { kind: 'bid', suit: 'S' }, explain: '对方 ♥ 阻击后以 ♠ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_hp_x', 190, 'X', '高阶阻击后的加倍：14+ 点（惩罚或技术性）', hcpC(14, 37)),
      R('r_hp_pass', 10, 'P', '高阶阻击后 Pass：0-13 点', hcpC(0, 13)),
    ],
    coverage: 'partial',
  });

  // ===== 1NT 开叫后对方 3 阶阻击：3C/3D/3H/3S =====
  for (const s of ['C', 'D', 'H', 'S']) {
    upsertState({
      id: `comp_1nt_3${s.toLowerCase()}`,
      pattern: `1NT - 3${s} - ?`,
      description: `1NT 开叫后对方 3${s} 阻击：加倍（技术性）/ 3NT（有挡张）`,
      rules: [
        R(`r_c1nt3${s.toLowerCase()}_3nt`, 178, '3NT', `3${s} 阻击后 3NT：10-15 点均型且 ${s} 有挡张`, and(hcpC(10, 15), BAL(), evC('suitHcp', 4, 13, { suit: s }))),
        R(`r_c1nt3${s.toLowerCase()}_x`, 176, 'X', `3${s} 阻击后技术性加倍：12+ 点且 ${s} 不超 2 张`, and(hcpC(12, 37), lenC(s, undefined, 2))),
        R(`r_c1nt3${s.toLowerCase()}_pass`, 10, 'P', 'Pass', hcpC(0, 15)),
      ],
      coverage: 'partial',
    });
  }

  addRule('resp_rebid_1c_1h_2c', R('r_rr_1c_1h_2c_4h', 176, '4H', '4♥：10+ 点 7+ ♥（8 张套直接进局）', and(hcpC(10, 37), lenC('H', 7, 13))));
  addRule('resp_rebid_1d_1h_2nt', R('r_rr_1d_1h_2nt_3h', 170, '3H', '3♥：6+ 点 5+ ♥（示 5 张高花）', and(hcpC(6, 37), lenC('H', 5, 13))));
  // Quantitative 4NT is relative to the *shown* range, not a universal threshold.
  const noMajor = and(lenC('S', 0, 3), lenC('H', 0, 3));
  for (const [st, prefix, min, shape] of [
    ['resp_2nt_opening', 'r_2nt', 11, noMajor],
    ['resp_2c_2nt', 'r_2c_2nt', 9, noMajor],
    ['resp_2nt_stayman_cont_3d', 'r_2nt_stayman_3d', 11, BAL()],
    ['resp_2nt_stayman_cont', 'r_2nt_stayman', 11, BAL()],
  ] as const) {
    const afterStayman = st.includes('stayman');
    const when = st === 'resp_2nt_stayman_cont' ? { partner_suit: ['H', 'S'] } : {};
    const quantId = afterStayman ? `${prefix}_4nt` : `${prefix}_4nt_quant`;
    addRule(st, R(quantId, 165, '4NT', `${min}–${min + 1} 点，定量邀请小满贯`, and(hcpC(min, min + 1), shape), { when }));
    addRule(st, R(`${prefix}_6nt`, 166, '6NT', `${min + 2} 点以上，直接小满贯`, and(hcpC(min + 2, 37), shape), { when }));
  }
  patchRule('resp_2c_2nt', 'r_2c_2nt_3nt', { requires: hcpC(0, 8) });

  // ===== st_1nt_overcall（共享树）=====
  addRule('st_1nt_overcall', R('r_oc_1nt_2s_6', 172, '2S', '2♠ 自然争叫：6+ ♠', and(lenC('S', 6, 13), hcpC(7, 17))));
  addRule('st_1nt_overcall', R('r_oc_1nt_2h_6', 171, '2H', '2♥ 自然争叫：6+ ♥', and(lenC('H', 6, 13), hcpC(7, 17))));

  // ===== st_1nt_response（共享树）垃圾 Stayman =====
  touch('st_1nt_response', 'r_nt_2c_stayman', (r) => {
    r.requires = and(or(lenC('S', 4, 13), lenC('H', 4, 13)), or(hcpC(8, 37), and(lenC('S', 4, 13), lenC('H', 4, 13))));
    r.explain = '2♣ Stayman：8+ 点 4 张高花，或弱牌双高花（垃圾 Stayman）';
  });

  // ===== 新精确状态：2/1 逼局后开叫人再叫高花/低花后的应叫续叫 =====
  const contSpecs: Array<{ id: string; open: string; resp: string; rebid: string; suit: string }> = [
    { id: 'cont_1h_2c_2h', open: '1H', resp: '2C', rebid: '2H', suit: 'H' },
    { id: 'cont_1h_2d_2h', open: '1H', resp: '2D', rebid: '2H', suit: 'H' },
    { id: 'cont_1s_2c_2s', open: '1S', resp: '2C', rebid: '2S', suit: 'S' },
    { id: 'cont_1s_2d_2s', open: '1S', resp: '2D', rebid: '2S', suit: 'S' },
    { id: 'cont_1h_2c_2s', open: '1H', resp: '2C', rebid: '2S', suit: 'S' },
    { id: 'cont_1s_2c_2h', open: '1S', resp: '2C', rebid: '2H', suit: 'H' },
    { id: 'cont_1h_2d_2s', open: '1H', resp: '2D', rebid: '2S', suit: 'S' },
    { id: 'cont_1s_2d_2h', open: '1S', resp: '2D', rebid: '2H', suit: 'H' },
  ];
  for (const spec of contSpecs) {
    const rules: Any[] = [
      R(`r_${spec.id}_raise4`, 178, `4${spec.suit}`, `4${spec.suit}：5+ 张支持，直接进局（满贯兴趣按继续扣叫）`, and(hcpC(12, 37), lenC(spec.suit, 5, 13)), {
        explain: `4${spec.suit}：5 张以上支持，2/1 逼局后直接进局`, establishes: { forcing: 'game', gameForce: true, agreedSuit: spec.suit },
      }),
      R(`r_${spec.id}_raise3`, 174, `3${spec.suit}`, `3${spec.suit}：3 张以上支持，逼局（继续示强/满贯兴趣）`, and(hcpC(10, 37), lenC(spec.suit, 3, 13)), {
        explain: `3${spec.suit}：3 张以上支持，继续逼局（可能有满贯兴趣）`, establishes: { forcing: 'game', gameForce: true, agreedSuit: spec.suit },
      }),
    ];
    // 1S - 2C - 2H 后，2S 回到开叫高花（3 张支持示弱/等待，合法且自然）
    if (spec.open === '1S' && spec.rebid === '2H') {
      rules.push(R(`r_${spec.id}_support2`, 176, '2S', '回到开叫高花 2 阶：3 张支持，示弱/等待（2/1 已逼局）', and(hcpC(10, 37), lenC('S', 3, 13)), {
        explain: '2♠：对开叫高花的 3 张支持，逼局中示弱/等待', establishes: { forcing: 'game', gameForce: true, agreedSuit: 'S' },
      }));
    }
    rules.push(R(`r_${spec.id}_fourth_suit`, 173, null, '第四花色 / 未叫花色：逼叫（2/1 已逼局）', and(hcpC(12, 37), lenC(spec.open.slice(1), undefined, 2)), {
      action: { kind: 'bid', suit: 'unbid' }, explain: '逼局局面：叫出未叫花色（第四花色/新套）{call}', derivedDenies: 'off',
    }));
    rules.push(R(`r_${spec.id}_3nt`, 172, '3NT', '3NT：均型无 3 张支持，止叫（2/1 已逼局）', and(hcpC(12, 37), lenC(spec.suit, undefined, 2), BAL())));
    upsertState({
      id: spec.id,
      pattern: `${spec.open} - P - ${spec.resp} - P - ${spec.rebid} - P - ?`,
      description: `${spec.open} - ${spec.resp}（2/1 逼局）- ${spec.rebid} 后的应叫续叫`,
      rules,
      coverage: 'partial',
    });
  }

  // ===== 通用后缀：任意未覆盖局面的自然兜底（含默认 Pass，避免 (no state) 噪声）=====
  upsertState({
    id: 'gen_any',
    pattern: '... - ?',
    priority: 0,
    description: '通用后缀：无任何精确状态匹配时的自然兜底（非逼局）',
    rules: [
      R('r_gen_any_pass', 1, 'P', '通用兜底 Pass：无匹配状态/规则时的默认决策（显式规则，非 fallback）', trueC()),
    ],
    coverage: 'partial',
  });

  // 1S-P-2S-P-? 已有状态补长套进局试探（3H/3D/3C），优先于 3S 邀请；用户截图 1S-2S-3H）
  addRule('rebid_1s_2s', R('r_rebid_1s_2s_3h_try', 160, '3H', '3♥：长套进局试探（13-17 点、4+ 张 ♥，邀请进局并询问帮张）', and(hcpC(13, 17), lenC('H', 4, 13)), {
    explain: '简单加叫后 3♥：长套进局试探（13-17 点、4+ 张 ♥），邀请进局', establishes: { forcing: 'one_round', agreedSuit: 'S' },
  }));
  addRule('rebid_1s_2s', R('r_rebid_1s_2s_3d_try', 159, '3D', '3♦：长套进局试探（13-17 点、4+ 张 ♦）', and(hcpC(13, 17), lenC('D', 4, 13)), {
    explain: '简单加叫后 3♦：长套进局试探（13-17 点、4+ 张 ♦），邀请进局', establishes: { forcing: 'one_round', agreedSuit: 'S' },
  }));
  addRule('rebid_1s_2s', R('r_rebid_1s_2s_3c_try', 158, '3C', '3♣：长套进局试探（13-17 点、4+ 张 ♣）', and(hcpC(13, 17), lenC('C', 4, 13)), {
    explain: '简单加叫后 3♣：长套进局试探（13-17 点、4+ 张 ♣），邀请进局', establishes: { forcing: 'one_round', agreedSuit: 'S' },
  }));

  // 标准 2/1 约定 13+。同伴只看见叫品，shows/Alert 必须写体系含义，不能按叫牌人实际点数改口。
  // 1D-2C 允许 4+ C；其余 2/1 为 5+。10-12 点好 6 张套走单独的 good6 规则，不降低标准门槛。
  patchRule('resp_1d', 'r_1d_2c', { requires: and(hcpC(13, 37), lenC('C', 4, 13)) });
  patchRule('resp_1d', 'r_1d_2h', { requires: and(hcpC(13, 37), lenC('H', 5, 13)) });
  patchRule('resp_1d', 'r_1d_2s', { requires: and(hcpC(13, 37), lenC('S', 5, 13)) });
  patchRule('resp_1h', 'r_1h_2c', { requires: and(hcpC(13, 37), lenC('C', 5, 13)) });
  patchRule('resp_1h', 'r_1h_2d', { requires: and(hcpC(13, 37), lenC('D', 5, 13)) });
  patchRule('resp_1s', 'r_1s_2c', { requires: and(hcpC(13, 37), lenC('C', 5, 13)) });
  patchRule('resp_1s', 'r_1s_2d', { requires: and(hcpC(13, 37), lenC('D', 5, 13)) });
  patchRule('resp_1s', 'r_1s_2h', { requires: and(hcpC(13, 37), lenC('H', 5, 13)) });
  patchRule('resp_1c', 'r_1c_2d', { requires: and(hcpC(13, 37), lenC('D', 5, 13)) });
  patchRule('resp_1c', 'r_1c_2h', { requires: and(hcpC(13, 37), lenC('H', 5, 13)) });
  patchRule('resp_1c', 'r_1c_2s', { requires: and(hcpC(13, 37), lenC('S', 5, 13)) });

  // ===== 一阶高花开叫 - 简单加叫 - 开叫人续叫（1M-P-2M-P-?）：邀叫/进局试探 =====
  {
    const rules: Any[] = [];
    for (const [M, m] of [['H', 'h'], ['S', 's']] as const) {
      const when = { my_suit: M, partner_suit: M };
      rules.push(
        R(`r_simple_raise_${m}_4m`, 182, `4${M}`, `4${M}：强牌直接进局（18-21 点，或 7+ 张长套 14-17 点）`,
          or(hcpC(18, 21), and(hcpC(14, 17), lenC(M, 7, 13))), { when, explain: `简单加叫后 4${M}：直接进局`, establishes: { forcing: 'none', agreedSuit: M } }),
        R(`r_simple_raise_${m}_3m_invite`, 178, `3${M}`, `3${M}：15-17 点邀请进局（同伴 6-9 点简单加叫）`, hcpC(15, 17), {
          when, explain: `简单加叫后 3${M}：邀请进局（15-17 点）`, establishes: { forcing: 'one_round', agreedSuit: M },
        }),
        R(`r_simple_raise_${m}_3nt`, 177, '3NT', '3NT：15-17 点均型，拒绝高花进局改打 3NT', and(hcpC(15, 17), BAL()), {
          when, explain: '简单加叫后 3NT：15-17 点均型',
        }),
      );
      const sideSuits = M === 'S' ? ['H', 'D', 'C'] : ['S', 'D', 'C'];
      sideSuits.forEach((X, i) => {
        rules.push(R(`r_simple_raise_${m}_3${X.toLowerCase()}_try`, 176 - i, `3${X}`, `3${X}：长套进局试探（13-17 点、4+ 张 ${X}，邀请进局并询问帮张）`,
          and(hcpC(13, 17), lenC(X, 4, 13)), {
            when, explain: `简单加叫后 3${X}：长套进局试探（13-17 点、4+ 张 ${X}），邀请进局`, establishes: { forcing: 'one_round', agreedSuit: M },
          }));
      });
      rules.push(R(`r_simple_raise_${m}_pass`, 10, 'P', 'Pass：12-14 点低限，接受简单加叫', hcpC(0, 14), {
        when, explain: '简单加叫后 Pass：低限（12-14 点）',
      }));
    }
    upsertState({
      id: 'gen_simple_raise_cont',
      pattern: '(1H|1S) - P - (2H|2S) - P - ?',
      description: '一阶高花开叫 - 简单加叫 2M - 开叫人续叫：Pass 低限 / 3M 邀请 / 4M 进局 / 3x 长套进局试探 / 3NT',
      rules,
      coverage: 'partial',
    });
  }

  // ===== 新精确状态：1NT 开叫被放过后的平衡 =====
  upsertState({
    id: 'bal_1nt',
    pattern: '1NT - P - P - ?',
    description: '1NT 开叫被放过后的平衡叫牌（第四家）',
    rules: [
      R('r_bal_1nt_x', 180, 'X', '平衡加倍：13+ 点，惩罚/技术性（对 1NT 开叫）', hcpC(13, 37)),
      R('r_bal_1nt_2nt', 176, '2NT', '2NT：18-20 点均型自然争叫', and(hcpC(18, 20), BAL())),
      R('r_bal_1nt_2s', 173, '2S', '2♠ 平衡自然叫：10-16 点 5+ ♠', and(hcpC(10, 16), lenC('S', 5, 13))),
      R('r_bal_1nt_2h', 172, '2H', '2♥ 平衡自然叫：10-16 点 5+ ♥', and(hcpC(10, 16), lenC('H', 5, 13))),
      R('r_bal_1nt_2d', 171, '2D', '2♦ 平衡自然叫：10-16 点 5+ ♦', and(hcpC(10, 16), lenC('D', 5, 13))),
      R('r_bal_1nt_2c', 170, '2C', '2♣ 平衡自然叫：10-16 点 5+ ♣', and(hcpC(10, 16), lenC('C', 5, 13))),
      R('r_bal_1nt_pass', 10, 'P', '平衡 Pass：0-9 点', hcpC(0, 9)),
    ],
    coverage: 'partial',
  });

  // ===== 新精确状态：1x 开叫被争叫且同伴 Pass 后的重开叫（reopening）=====
  const openerCalls = ['1C', '1D', '1H', '1S'];
  const reopenRules: Any[] = [];
  const suitIds: Record<string, string> = { C: 'c', D: 'd', H: 'h', S: 's' };
  for (const s of ['C', 'D', 'H', 'S']) {
    reopenRules.push(R(`r_reopen_x_${suitIds[s]}`, 180, 'X', `重开叫加倍：13-17 点且对方套 ${s} 不超 3 张（技术性）`, and(hcpC(13, 17), lenC(s, undefined, 3)), {
      when: { opp_suit: s }, explain: `重开叫加倍：对手 ${s} 套短，13-17 点技术性加倍`,
    }));
  }
  reopenRules.push(R('r_reopen_x_strong', 181, 'X', '重开叫加倍：18+ 点（先加倍再出套/惩罚）', hcpC(18, 37)));
  reopenRules.push(R('r_reopen_my_suit', 170, null, '重开叫再叫自己套', and(hcpC(11, 16), not(BAL())), {
    action: { kind: 'bid', suit: 'my_suit' }, explain: '重开叫：再叫开叫套 {call}', derivedDenies: 'off',
  }));
  reopenRules.push(R('r_reopen_pass', 10, 'P', '重开叫 Pass：11-12 点均型或弱牌', hcpC(0, 12)));
  upsertState({
    id: 'gen_reopen_1x',
    pattern: `(${openerCalls.join('|')}) - * - P - P - ?`,
    description: '我方 1 阶开叫、对手争叫、同伴 Pass 后的开叫人重开叫（通用家族）',
    rules: reopenRules,
    coverage: 'partial',
  });

  // ===== Stayman 2M 后 4NT：关键张问叫（RKCB 开 / Blackwood 关）=====
  for (const [suit, call2] of [['H', '2H'], ['S', '2S']] as const) {
    const existingId = `r_stayman_cont_4nt_${suit === 'H' ? 'rkc_h' : 'rkc_s'}`;
    touch('stayman_after_2h_2s', existingId, (r) => {
      r.priority = 165;
      // 不再要求 16+ 点：只要 4 张配合，4NT 都按关键张问叫识别（8 点低限也可问）
      r.requires = lenC(suit, 4, 13);
      r.convention = 'rkcb';
      r.when = { partner_last_call: call2, convention_enabled: 'rkcb' };
      r.alert = { required: true, text: `RKCB 1430 关键张问叫（将牌 ${suit}）` };
      r.explain = `4NT 关键张问叫（RKCB 1430，将牌 ${suit}）：询问同伴关键张与将牌 Q`;
      r.establishes = { asking: 'rkcb', agreedSuit: suit, forcing: 'game', gameForce: true };
    });
    addRule('stayman_after_2h_2s', R(`r_stayman_cont_4nt_bw_${suit.toLowerCase()}`, 165, '4NT', `4NT Blackwood 问 A（将牌 ${suit}），RKCB 关闭时的默认解释`, lenC(suit, 4, 13), {
      when: { partner_last_call: call2, convention_disabled: 'rkcb' },
      alert: { required: true, text: `Blackwood 问 A（将牌 ${suit}）` },
      establishes: { asking: 'blackwood', agreedSuit: suit, forcing: 'game', gameForce: true },
    }));
  }

  // ===== 4NT 关键张/Blackwood 问叫的通用答叫（状态守卫 asking_pending）=====
  const keycardReplyRules: Any[] = [];
  for (const T of ['S', 'H', 'D', 'C'] as const) {
    const tq = `${T}Q`;
    const rkcbCommon = {
      convention: 'rkcb',
      when: { agreed_suit: T, convention_enabled: 'rkcb' },
      alert: { required: true, text: `RKCB 1430 答叫（将牌 ${T}）` },
      establishes: { answers: 'rkcb', agreedSuit: T },
    };
    keycardReplyRules.push(
      R(`r_kc_rkcb_${T}_5c`, 192, '5C', `RKCB 5♣：1 或 4 个关键张（将牌 ${T}）`, or(evC('keycards', 1, 1, { trump: T }), evC('keycards', 4, 4, { trump: T })), { ...rkcbCommon, explain: `RKCB 答叫 5♣：1 或 4 个关键张（将牌 ${T}）` }),
      R(`r_kc_rkcb_${T}_5d`, 191, '5D', `RKCB 5♦：0 或 3 个关键张（将牌 ${T}）`, or(evC('keycards', 0, 0, { trump: T }), evC('keycards', 3, 3, { trump: T })), { ...rkcbCommon, explain: `RKCB 答叫 5♦：0 或 3 个关键张（将牌 ${T}）` }),
      R(`r_kc_rkcb_${T}_5h`, 190, '5H', `RKCB 5♥：2 个关键张且无将牌 Q（将牌 ${T}）`, and(evC('keycards', 2, 2, { trump: T }), not({ kind: 'holds', cards: [tq] })), { ...rkcbCommon, explain: `RKCB 答叫 5♥：2 个关键张，无将牌 Q` }),
      R(`r_kc_rkcb_${T}_5s`, 189, '5S', `RKCB 5♠：2 个关键张且有将牌 Q（将牌 ${T}）`, and(evC('keycards', 2, 2, { trump: T }), { kind: 'holds', cards: [tq] }), { ...rkcbCommon, explain: `RKCB 答叫 5♠：2 个关键张，有将牌 Q` }),
    );
    const bwCommon = {
      when: { agreed_suit: T, convention_disabled: 'rkcb' },
      alert: { required: true, text: 'Blackwood 问 A 答叫' },
      establishes: { answers: 'blackwood', agreedSuit: T },
    };
    keycardReplyRules.push(
      R(`r_kc_bw_${T}_5c`, 192, '5C', `Blackwood 5♣：0 或 4 个 A`, or(evC('aces', 0, 0), evC('aces', 4, 4)), { ...bwCommon, explain: `Blackwood 答叫 5♣：0 或 4 个 A` }),
      R(`r_kc_bw_${T}_5d`, 191, '5D', `Blackwood 5♦：1 个 A`, evC('aces', 1, 1), { ...bwCommon, explain: `Blackwood 答叫 5♦：1 个 A` }),
      R(`r_kc_bw_${T}_5h`, 190, '5H', `Blackwood 5♥：2 个 A`, evC('aces', 2, 2), { ...bwCommon, explain: `Blackwood 答叫 5♥：2 个 A` }),
      R(`r_kc_bw_${T}_5s`, 189, '5S', `Blackwood 5♠：3 个 A`, evC('aces', 3, 3), { ...bwCommon, explain: `Blackwood 答叫 5♠：3 个 A` }),
    );
  }
  upsertState({
    id: 'gen_keycard_reply',
    pattern: '... - 4NT - P - ?',
    when: { asking_pending: true },
    priority: 7,
    description: '通用：同伴 4NT 关键张/Blackwood 问叫后的答叫（按已约定将牌与约定开关）',
    rules: keycardReplyRules,
    coverage: 'partial',
  });

  // ===== 4NT 答叫后的落位：按已约定将牌（5 阶止叫 / 6 阶小满贯 / 5M Pass）=====
  for (const x of ['c', 'd', 'h', 's'] as const) {
    const X = x.toUpperCase();
    const rules: Any[] = [];
    rules.push(
      R(`r_place_6_agreed_${x}`, 210, null, `答叫 5${X} 后：高限叫 6 阶小满贯到约定将牌`, hcpC(16, 37), {
        action: { kind: 'raise', target: 'agreed_suit', level: 6 }, explain: '6 阶小满贯：{call}（按已约定将牌）', derivedDenies: 'off',
      }),
    );
    if (x === 'h') rules.push(R('r_place_pass_5h', 200, 'P', '5♥ 止叫：Pass（约定将牌为 ♥）', trueC(), { when: { agreed_suit: 'H' } }));
    if (x === 's') rules.push(R('r_place_pass_5s', 200, 'P', '5♠ 止叫：Pass（约定将牌为 ♠）', trueC(), { when: { agreed_suit: 'S' } }));
    rules.push(
      R(`r_place_5_agreed_${x}`, 195, null, `答叫 5${X} 后：5 阶止叫到约定将牌`, trueC(), {
        action: { kind: 'raise', target: 'agreed_suit', level: 5 }, explain: '5 阶止叫：{call}（按已约定将牌）', derivedDenies: 'off',
      }),
    );
    const st = stateOf(`rkcb_place_after_5${x}`);
    st.rules = rules;
    st.description = `关键张答叫 5${X} 后的最终落位（按已约定将牌）`;
    delete st.when;
  }

  // ===== 1m-1M-1NT 后续（checkback_1nt）：同时保留自然叫，避免关闭双路重询时无规则 =====
  {
    const idx = main.states.findIndex((x: Any) => x.id === 'resp_rebid_1c_1h_1nt');
    if (idx >= 0) main.states.splice(idx, 1);
    const st = stateOf('checkback_1nt');
    st.description = '1♣/1♦ 开叫、一阶高花应叫、开叫人 1NT 后：双路重询（约定启用时 2♣ relay / 2♦ GF）与自然续叫（2M 止叫 / 3M 邀请 / 4M 进局 / 2NT 邀请 / 3NT）';
    st.coverage = 'partial';
    const base: Any[] = [];
    for (const M of ['H', 'S'] as const) {
      const m = M.toLowerCase();
      base.push(
        R(`r_checkback_4${m}_game`, 180, `4${M}`, `4${M}：13+ 点、6+ 张 ${M}，进局止叫（1NT 后跳叫到局）`, and(hcpC(13, 37), lenC(M, 6, 13)), {
          when: { my_suit: M },
          explain: `4${M}：6 张以上 ${M} 配合，进局止叫 {call}`, establishes: { forcing: 'game', gameForce: true, agreedSuit: M },
        }),
        R(`r_checkback_3${m}_invite`, 176, `3${M}`, `3${M}：10-12 点、6+ 张 ${M}，邀请进局`, and(hcpC(10, 12), lenC(M, 6, 13)), {
          when: { my_suit: M },
          explain: `3${M}：6 张以上 ${M} 配合，邀请进局 {call}`, establishes: { forcing: 'one_round', agreedSuit: M },
        }),
        R(`r_checkback_2${m}_signoff`, 170, `2${M}`, `2${M}：6-9 点、5+ 张 ${M}，止叫`, and(hcpC(6, 9), lenC(M, 5, 13)), {
          when: { my_suit: M },
          explain: `2${M}：5 张以上 ${M} 配合，止叫 {call}`, establishes: { forcing: 'none', agreedSuit: M },
        }),
      );
    }
    base.push(
      R('r_checkback_3nt_game', 182, '3NT', '3NT：13-19 点均型（5 张高花但无 6 张，跳叫 3NT 进局）', and(hcpC(13, 19), or(shapeC('(4333)'), shapeC('(4432)'), shapeC('(5332)'), shapeC('(5422)'))), {
        explain: '1m-1M-1NT 后 3NT：13-19 点均型，进局止叫',
      }),
      R('r_checkback_2nt_invite', 172, '2NT', '2NT：10-12 点均型，邀请 3NT', and(hcpC(10, 12), or(shapeC('(4333)'), shapeC('(4432)'), shapeC('(5332)'), shapeC('(5422)'))), {
        explain: '1m-1M-1NT 后 2NT：10-12 点均型，邀请进局',
      }),
      R('r_checkback_2s_natural', 168, '2S', '2♠：10-15 点、4+ 张 ♠（1♥ 应叫后叫 ♠ 示第二套/第四花色）', and(hcpC(10, 15), lenC('S', 4, 13)), {
        when: { my_suit: 'H' }, explain: '2♠：4 张以上 ♠，逼叫一轮（第四花色/第二套）', establishes: { forcing: 'one_round' },
      }),
      R('r_checkback_pass_min', 5, 'P', 'Pass：0-5 点或 6-9 点无 5 张高花的均型，接受 1NT', or(hcpC(0, 5), and(hcpC(6, 9), lenC('H', undefined, 4), lenC('S', undefined, 4))), {
        explain: 'Pass：接受 1NT 定约',
      }),
      R('r_checkback_2c_relay', 174, '2C', '双路重询 2♣：弱 relay（6-10 点），要求开叫人叫 2♦', hcpC(6, 10), {
        when: { convention_enabled: 'two_way_checkback' }, convention: 'two_way_checkback',
        alert: { required: true, text: '双路重询 2♣：弱 relay（要求 2♦）' }, explain: '双路重询：2♣ 弱 relay，要求开叫人叫 2♦', establishes: { forcing: 'one_round' },
      }),
      R('r_checkback_2d_gf', 176, '2D', '双路重询 2♦：进局逼叫重询（11+ 点），问开叫人高花配合/挡张', hcpC(11, 37), {
        when: { convention_enabled: 'two_way_checkback' }, convention: 'two_way_checkback',
        alert: { required: true, text: '双路重询 2♦：进局逼叫重询' }, explain: '双路重询：2♦ 进局逼叫重询，询问高花挡张/配合', establishes: { forcing: 'game', gameForce: true },
      }),
      R('r_checkback_4nt_quant', 171, '4NT', '4NT 定量邀请：18-19 点均型，邀请 6NT', hcpC(18, 19)),
    );
    st.rules = base;
  }

  // ===== 通用：对方开叫、同伴 Pass、右手加叫到 2 阶后的争叫 =====
  upsertState({
    id: 'gen_opp_raise',
    pattern: '(1C|1D|1H|1S) - P - (2C|2D|2H|2S) - ?',
    description: '对方一阶开叫、同伴 Pass、右手加叫到 2 阶：第四家争叫新花（5+ 张）/ Pass',
    rules: [
      R('r_opp_raise_h', 184, null, '对方加叫后：争叫 ♥（5+ 张，8-17 点）', and(hcpC(8, 17), lenC('H', 5, 13)), {
        action: { kind: 'bid', suit: 'H' }, explain: '对方加叫后以 ♥ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_opp_raise_s', 183, null, '对方加叫后：争叫 ♠（5+ 张，8-17 点）', and(hcpC(8, 17), lenC('S', 5, 13)), {
        action: { kind: 'bid', suit: 'S' }, explain: '对方加叫后以 ♠ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_opp_raise_d', 182, null, '对方加叫后：争叫 ♦（5+ 张，8-17 点）', and(hcpC(8, 17), lenC('D', 5, 13)), {
        action: { kind: 'bid', suit: 'D' }, explain: '对方加叫后以 ♦ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_opp_raise_c', 181, null, '对方加叫后：争叫 ♣（5+ 张，8-17 点）', and(hcpC(8, 17), lenC('C', 5, 13)), {
        action: { kind: 'bid', suit: 'C' }, explain: '对方加叫后以 ♣ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_opp_raise_pass', 5, 'P', '对方加叫后：Pass（无 5 张套/牌力不适争叫）', hcpC(0, 37)),
    ],
    coverage: 'partial',
  });

  // ===== 通用：同伴负加倍后开叫人再叫（1x - overcall - X - P - ?）=====
  upsertState({
    id: 'gen_after_negx',
    pattern: '(1C|1D|1H|1S) - * - X - P - ?',
    description: '开叫人面对同伴负加倍（对方争叫后 X）：不能 Pass 让对手低阶加倍成约；优先 4 张未叫高花/再叫自己套/无将',
    rules: [
      R('r_after_negx_h', 184, null, '同伴负加倍后：叫 ♥（4+ 张未叫高花）', and(hcpC(12, 17), lenC('H', 4, 13)), {
        action: { kind: 'bid', suit: 'H' }, explain: '同伴负加倍：开叫人叫 ♥ {call}（4 张以上）', derivedDenies: 'off',
      }),
      R('r_after_negx_s', 182, null, '同伴负加倍后：叫 ♠（4+ 张未叫高花）', and(hcpC(12, 17), lenC('S', 4, 13)), {
        action: { kind: 'bid', suit: 'S' }, explain: '同伴负加倍：开叫人叫 ♠ {call}（4 张以上）', derivedDenies: 'off',
      }),
      R('r_after_negx_d', 180, null, '同伴负加倍后：叫 ♦（4+ 张未叫低花）', and(hcpC(12, 17), lenC('D', 4, 13)), {
        action: { kind: 'bid', suit: 'D' }, explain: '同伴负加倍：开叫人叫 ♦ {call}（4 张以上）', derivedDenies: 'off',
      }),
      R('r_after_negx_c', 178, null, '同伴负加倍后：叫 ♣（4+ 张未叫低花）', and(hcpC(12, 17), lenC('C', 4, 13)), {
        action: { kind: 'bid', suit: 'C' }, explain: '同伴负加倍：开叫人叫 ♣ {call}（4 张以上）', derivedDenies: 'off',
      }),
      R('r_after_negx_my_suit', 174, null, '同伴负加倍后：再叫开叫套（5+ 张或低限无合适新花）', hcpC(12, 17), {
        action: { kind: 'bid', suit: 'my_suit' }, explain: '同伴负加倍：开叫人再叫自己套 {call}', derivedDenies: 'off',
      }),
      R('r_after_negx_nt', 170, null, '同伴负加倍后：叫无将（12-14 点，对方花色有挡张）', hcpC(12, 14), {
        action: { kind: 'bid', suit: 'NT' }, explain: '同伴负加倍：开叫人叫无将 {call}', derivedDenies: 'off',
      }),
      R('r_after_negx_pass', 5, 'P', '同伴负加倍后：Pass（强牌惩罚或无可叫，通常对方花色有长度/实力）', hcpC(15, 37), {
        explain: '同伴负加倍：Pass（惩罚性保留/无合适叫品，由体系按牌力选择）',
      }),
    ],
    coverage: 'partial',
  });

  // ===== 通用：开叫人重开叫加倍后应叫人逃叫（1x - overcall - P - P - X - P - ?）=====
  upsertState({
    id: 'gen_after_reopen_x',
    pattern: '(1C|1D|1H|1S) - * - P - P - X - P - ?',
    description: '开叫人重开叫加倍后应叫人决策：不能把低阶加倍轻易 Pass 成最终定约；叫未叫套/无将/罚放',
    rules: [
      R('r_after_reopen_nt', 178, null, '重开叫加倍后：10-12 点均型叫无将', and(hcpC(10, 12), BAL()), {
        action: { kind: 'bid', suit: 'NT' }, explain: '重开叫加倍后：叫无将 {call}', derivedDenies: 'off',
      }),
      R('r_after_reopen_unbid', 176, null, '重开叫加倍后：叫最便宜的未叫花色（逃叫/示弱）', hcpC(0, 37), {
        action: { kind: 'bid', suit: 'unbid' }, explain: '重开叫加倍后：应叫人叫未叫花色 {call}', derivedDenies: 'off',
      }),
      R('r_after_reopen_pass', 5, 'P', '重开叫加倍后：Pass（罚放，对方花色有长度/实力）', hcpC(0, 37)),
    ],
    coverage: 'partial',
  });

  // ===== 通用：开叫后对方 2/3 阶争叫时的应叫（负加倍/Pass 家族）=====
  upsertState({
    id: 'gen_negx_overcall',
    pattern: '(1C|1D|1H|1S) - (2C|2D|2H|2S|2NT|3C|3D|3H|3S) - ?',
    description: '开叫后对方 2/3 阶争叫的应叫（负加倍/Pass）',
    rules: [
      R('r_gen_negx_raise_s', 182, null, '加叫开叫高花到局：4+ ♠ 支持 8-15 点', and(hcpC(8, 15), lenC('S', 4, 13)), {
        when: { partner_suit: 'S' }, action: { kind: 'raise', target: 'partner_suit', level: 4 }, explain: '加叫同伴开叫的高花到局 {call}', derivedDenies: 'off',
      }),
      R('r_gen_negx_raise_h', 181, null, '加叫开叫高花到局：4+ ♥ 支持 8-15 点', and(hcpC(8, 15), lenC('H', 4, 13)), {
        when: { partner_suit: 'H' }, action: { kind: 'raise', target: 'partner_suit', level: 4 }, explain: '加叫同伴开叫的高花到局 {call}', derivedDenies: 'off',
      }),
      R('r_gen_negx', 180, 'X', '负加倍：10-16 点，未叫花色有支持（技术性）', and(hcpC(10, 16), trueC())),
      R('r_gen_negx_pass', 10, 'P', 'Pass：0-9 点', hcpC(0, 9)),
    ],
    coverage: 'partial',
  });

  // ===== 通用：1x 开叫 - P - P - 对手平衡后开叫人的再决策 =====
  upsertState({
    id: 'gen_opener_after_balance',
    pattern: '(1C|1D|1H|1S) - P - P - (2C|2D|2H|2S|2NT) - ?',
    description: '1x 开叫被放过、对手平衡叫牌后开叫人的决策（加倍/Pass）',
    rules: [
      R('r_gen_afterbal_x', 181, 'X', '开叫人惩罚性加倍：15+ 点（对手平衡叫牌）', hcpC(15, 37)),
      R('r_gen_afterbal_pass', 10, 'P', 'Pass：0-14 点', hcpC(0, 14)),
    ],
    coverage: 'partial',
  });

  // ===== 通用：1x - X - 1M - P 后开叫人加叫同伴高花 =====
  upsertState({
    id: 'gen_opener_raise_after_double',
    pattern: '(1C|1D|1H|1S) - X - (1H|1S) - P - ?',
    description: '开叫被加倍、同伴自由应叫 1 高花后开叫人的加叫',
    rules: [
      R('r_gen_oad_raise_s', 176, null, '2♠：4 张支持（或 3 张均型）12-16 点', and(hcpC(12, 16), lenC('S', 3, 13)), {
        when: { partner_suit: 'S' }, action: { kind: 'raise', target: 'partner_suit', level: 2 }, explain: '加叫同伴自由应叫的高花 {call}', derivedDenies: 'off',
      }),
      R('r_gen_oad_raise_h', 175, null, '2♥：4 张支持（或 3 张均型）12-16 点', and(hcpC(12, 16), lenC('H', 3, 13)), {
        when: { partner_suit: 'H' }, action: { kind: 'raise', target: 'partner_suit', level: 2 }, explain: '加叫同伴自由应叫的高花 {call}', derivedDenies: 'off',
      }),
      R('r_gen_oad_pass', 10, 'P', 'Pass：低限无支持', hcpC(0, 11)),
    ],
    coverage: 'partial',
  });

  // ===== 通用后缀状态：逼局局面兜底（不 Pass 出局）=====
  upsertState({
    id: 'gen_gf',
    pattern: '... - * - ?',
    when: { game_force_active: true },
    priority: 5,
    description: '通用后缀：逼局局面（我方已建立 game force）且无精确状态时的兜底',
    rules: [
      R('r_gen_gf_stop_pass', 130, 'P', '逼局已到局/满贯阶：无专门规则时 Pass 止叫（防止无限叫高）', trueC(), {
        when: { highest_bid_level: [4, 5, 6, 7] }, explain: '逼局已达 4 阶以上且无专门规则：Pass 止叫（不再无限加叫）',
      }),
      R('r_gen_gf_3nt', 100, null, '逼局兜底：无更精确规则时叫 3NT', and(hcpC(12, 37), trueC()), {
        when: { highest_bid_level: [0, 1, 2, 3] },
        action: { kind: 'bid', suit: 'NT', level: 3 }, explain: '逼局局面（通用后缀）：无专门规则时叫 3NT', derivedDenies: 'off',
      }),
      R('r_gen_gf_raise_partner_h4', 112, null, '逼局兜底：同伴 ♥ 套叫到 4♥', lenC('H', 3, 13), {
        when: { partner_suit: 'H', highest_bid_level: [0, 1, 2, 3] }, action: { kind: 'raise', target: 'partner_suit', level: 4 },
        explain: '逼局局面（通用后缀）：加叫同伴 ♥ 到 4 阶 {call}', derivedDenies: 'off', establishes: { forcing: 'game', gameForce: true },
      }),
      R('r_gen_gf_raise_partner_s4', 111, null, '逼局兜底：同伴 ♠ 套叫到 4♠', lenC('S', 3, 13), {
        when: { partner_suit: 'S', highest_bid_level: [0, 1, 2, 3] }, action: { kind: 'raise', target: 'partner_suit', level: 4 },
        explain: '逼局局面（通用后缀）：加叫同伴 ♠ 到 4 阶 {call}', derivedDenies: 'off', establishes: { forcing: 'game', gameForce: true },
      }),
      R('r_gen_gf_raise_partner4', 90, null, '逼局兜底：加叫同伴低花套到局（或 4NT）', or(and(lenC('C', 3, 13)), and(lenC('D', 3, 13))), {
        when: { partner_suit: ['C', 'D'], highest_bid_level: [0, 1, 2, 3] }, action: { kind: 'raise', target: 'partner_suit', level: 4 },
        explain: '逼局局面（通用后缀）：加叫同伴 {suit} 到 4 阶', derivedDenies: 'off', establishes: { forcing: 'game', gameForce: true },
      }),
      R('r_gen_gf_4nt_rkcb', 186, '4NT', '4NT 关键张问叫（RKCB 1430）：已配合（约定将牌或同伴高花）且 17+ 强牌，按 RKCB 问关键张', hcpC(17, 37), {
        when: { any: [{ agreed_suit: ['S', 'H', 'D', 'C'] }, { partner_suit: ['S', 'H'] }], convention_enabled: 'rkcb' },
        alert: { required: true, text: 'RKCB 1430 关键张问叫' },
        explain: '4NT 关键张问叫（RKCB 1430）：询问同伴关键张与将牌 Q', establishes: { asking: 'rkcb', forcing: 'game', gameForce: true },
      }),
      R('r_gen_gf_4nt_bw', 185, '4NT', '4NT Blackwood 问 A：已配合且 RKCB 关闭时的默认问叫（17+ 强牌）', hcpC(17, 37), {
        when: { any: [{ agreed_suit: ['S', 'H', 'D', 'C'] }, { partner_suit: ['S', 'H'] }], convention_disabled: 'rkcb' },
        alert: { required: true, text: 'Blackwood 4NT 问 A' },
        explain: '4NT Blackwood 问 A：询问同伴 A 的个数（答叫 5♣=0/4、5♦=1、5♥=2、5♠=3）', establishes: { asking: 'blackwood', forcing: 'game', gameForce: true },
      }),
      R('r_gen_gf_4nt', 80, null, '逼局兜底：叫 4NT（无配合时定量邀请）', trueC(), {
        when: { highest_bid_level: [0, 1, 2, 3] },
        action: { kind: 'bid', suit: 'NT', level: 4 }, explain: '逼局局面（通用后缀）：无配合时 4NT 定量邀请', derivedDenies: 'off',
      }),
      R('r_gen_gf_cheapest', 70, null, '逼局兜底：最便宜的合法叫品（高阶局面不再 Pass/悬空）', trueC(), {
        when: { highest_bid_level: [0, 1, 2, 3] },
        action: { kind: 'cheapest' }, explain: '逼局局面（通用后缀）：高阶无专门规则时取最便宜合法叫品 {call}', derivedDenies: 'off',
      }),
    ],
    coverage: 'partial',
  });

  // 1m 邀请应叫后的开叫人再叫：2NT / 3♣(对1♦) / 3♦(对1♣) / 3♦限制性加叫
  const inviteRebid = (id: string, pattern: string, acceptNt: string, extra: Any[] = []) => upsertState({
    id, pattern, priority: 0,
    description: `${pattern} 开叫人面对邀请`,
    rules: [
      R(`${id}_3nt`, 180, '3NT', '接受邀请：14 点以上叫 3NT', hcpC(14, 37), { explain: '同伴邀请后 14+ 点接受，叫 3NT' }),
      R(`${id}_game_minor`, 176, acceptNt, `接受邀请：16 点以上、长开叫套叫 ${acceptNt}`, and(hcpC(16, 37), lenC(acceptNt.slice(1) as 'C' | 'D', 6, 13)), {
        explain: `同伴邀请后长套进局 ${acceptNt}`,
      }),
      ...extra,
      R(`${id}_pass`, 20, 'P', '低限不接受邀请', hcpC(0, 13), { explain: '低限，不接受邀请' }),
    ],
    coverage: 'partial',
  });
  inviteRebid('rebid_1d_2nt', '1D - P - 2NT - P - ?', '5D');
  inviteRebid('rebid_1c_2nt', '1C - P - 2NT - P - ?', '5C');
  inviteRebid('rebid_1d_3c', '1D - P - 3C - P - ?', '5D', [
    R('rebid_1d_3c_3d', 100, '3D', '低限再叫方块', and(hcpC(11, 15), lenC('D', 5, 13)), { explain: '低限再叫 ♦，不接受梅花邀请' }),
  ]);
  inviteRebid('rebid_1c_3d', '1C - P - 3D - P - ?', '5C');
  inviteRebid('rebid_1d_3d', '1D - P - 3D - P - ?', '5D', [
    R('rebid_1d_3d_5d', 178, '5D', '接受限制性加叫：16 点以上或 6+ ♦ 高限', or(hcpC(16, 37), and(hcpC(14, 17), lenC('D', 6, 13))), {
      explain: '限制性加叫后进局 5♦', establishes: { agreedSuit: 'D' },
    }),
  ]);

  // ===== v29：争叫默认 Pass、阻击后续、1NT 争叫后续、竞争长尾兜底 =====
  for (const [stateId, ruleId] of [
    ['overcall_1c', 'r_oc_1c_pass'],
    ['overcall_1d', 'r_oc_1d_pass'],
    ['overcall_1s', 'r_oc_1s_pass'],
    ['overcall_2d', 'r_oc_2d_pass'],
    ['overcall_2h', 'r_oc_2h_pass'],
    ['overcall_2s', 'r_oc_2s_pass'],
  ] as const) {
    addRule(stateId, R(ruleId, 10, 'P', 'Pass：没有合适的争叫', trueC(), { explain: 'Pass：没有合适的争叫' }));
  }
  patchRule('overcall_1h', 'r_oc_1h_pass', { requires: trueC(), explain: 'Pass：没有合适的争叫' });
  addRule('st_1nt_overcall', R('r_oc_1nt_pass', 10, 'P', 'Pass：没有合适的 1NT 争叫', trueC(), { explain: 'Pass：没有合适的 1NT 争叫' }));

  const naturalCompetitiveRules = (prefix: string): Any[] => {
    const rules: Any[] = [];
    const belowGame = { highest_bid_level: [0, 1, 2, 3] };
    rules.push(
      R(`${prefix}_pass_ours`, 20, 'P', '己方持有最高叫且无逼叫：Pass 止叫', trueC(), {
        when: { highest_bid_by: 'ours', forcing_active: false, game_force_active: false },
        explain: '己方持有最高叫且无逼叫：Pass 止叫',
      }),
      R(`${prefix}_pass_high`, 188, 'P', '已到局阶且无逼叫：Pass 止叫', trueC(), {
        when: { highest_bid_level: [4, 5, 6, 7], game_force_active: false },
        explain: '已到局阶且无逼叫：Pass 止叫',
      }),
    );
    for (const [i, s] of (['S', 'H'] as const).entries()) {
      const sl = s.toLowerCase();
      rules.push(R(`${prefix}_raise_${sl}`, 182 - i, null, `加叫同伴高花 ${s}：6+ 点、3+ 张支持`, and(hcpC(6, 37), lenC(s, 3, 13)), {
        when: { partner_suit: s, partner_last_suit: s, ...belowGame }, action: { kind: 'raise', target: 'partner_suit' },
        explain: `加叫同伴 {suit} {call}`, derivedDenies: 'off',
      }));
    }
    for (const [i, s] of (['S', 'H', 'D', 'C'] as const).entries()) {
      const sl = s.toLowerCase();
      rules.push(R(`${prefix}_over_${sl}`, 175 - i, null, `自然争叫/再叫 ${s}：10-18 点、5+ 张`, and(hcpC(10, 18), lenC(s, 5, 13)), {
        when: { not: { opp_suit: s }, ...belowGame }, action: { kind: 'bid', suit: s }, explain: `自然叫 {call}：5 张以上 ${s}`, derivedDenies: 'off',
      }));
    }
    rules.push(
      R(`${prefix}_x`, 166, 'X', '加倍：12+ 点且对方有花色叫品', hcpC(12, 37), {
        when: { opponent_bid: true, last_call_is_double: false, ...belowGame }, explain: '竞争局面加倍：12 点以上',
      }),
      R(`${prefix}_nt`, 160, null, '无将：8-16 点均型', and(hcpC(8, 16), BAL()), {
        when: { ...belowGame }, action: { kind: 'bid', suit: 'NT' }, explain: '无将 {call}：均型', derivedDenies: 'off',
      }),
      R(`${prefix}_rebid`, 150, null, '再叫自己的套', and(hcpC(11, 18), not(BAL())), {
        when: { not: { my_suit: 'none' }, ...belowGame }, action: { kind: 'bid', suit: 'my_suit' },
        explain: '再叫自己的套 {call}', derivedDenies: 'off',
      }),
      R(`${prefix}_pass`, 10, 'P', 'Pass：没有合适的续叫', trueC(), { explain: 'Pass：没有合适的续叫' }),
    );
    return rules;
  };

  upsertState({
    id: 'gen_high_preempt',
    pattern: '(3C|3D|3H|3S|4C|4D|4H|4S|5C|5D|5H|5S) - ?',
    description: '对方高阶阻击开叫后的直接位置决策（自然争叫/加倍/3NT/Pass）',
    rules: [
      R('r_hp_3nt', 198, null, '阻击后无将：15-18 点均型', and(hcpC(15, 18), BAL()), {
        action: { kind: 'bid', suit: 'NT' }, explain: '阻击后无将 {call}：15-18 点均型', derivedDenies: 'off',
      }),
      R('r_hp_bid_h_over_s', 195, null, '对方 ♠ 阻击后以 ♥ 争叫：12-18 点 5+ ♥', and(hcpC(12, 18), lenC('H', 5, 13)), {
        when: { opp_suit: 'S' }, action: { kind: 'bid', suit: 'H' }, explain: '对方 ♠ 阻击后以 ♥ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_hp_bid_s_over_h', 195, null, '对方 ♥ 阻击后以 ♠ 争叫：12-18 点 5+ ♠', and(hcpC(12, 18), lenC('S', 5, 13)), {
        when: { opp_suit: 'H' }, action: { kind: 'bid', suit: 'S' }, explain: '对方 ♥ 阻击后以 ♠ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_hp_bid_s_over_m', 194, null, '对方低花阻击后以 ♠ 争叫：12-18 点 5+ ♠', and(hcpC(12, 18), lenC('S', 5, 13)), {
        when: { opp_suit: ['C', 'D'] }, action: { kind: 'bid', suit: 'S' }, explain: '对方低花阻击后以 ♠ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_hp_bid_h_over_m', 193, null, '对方低花阻击后以 ♥ 争叫：12-18 点 5+ ♥', and(hcpC(12, 18), lenC('H', 5, 13)), {
        when: { opp_suit: ['C', 'D'] }, action: { kind: 'bid', suit: 'H' }, explain: '对方低花阻击后以 ♥ 争叫 {call}', derivedDenies: 'off',
      }),
      R('r_hp_x', 190, 'X', '高阶阻击后的加倍：14+ 点（惩罚或技术性）', hcpC(14, 37)),
      R('r_hp_pass', 10, 'P', '高阶阻击后 Pass：没有合适争叫', trueC()),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'gen_preempt_advancer',
    pattern: '(3C|3D|3H|3S|4C|4D|4H|4S|5C|5D|5H|5S) - P - ?',
    description: '对方阻击、同伴 Pass 后应叫人的决策',
    rules: naturalCompetitiveRules('r_pre_adv'),
    coverage: 'partial',
  });
  upsertState({
    id: 'gen_preempt_balance',
    pattern: '(3C|3D|3H|3S|4C|4D|4H|4S|5C|5D|5H|5S) - P - P - ?',
    description: '对方阻击被两家 Pass 后的平衡叫',
    rules: naturalCompetitiveRules('r_pre_bal'),
    coverage: 'partial',
  });

  upsertState({
    id: 'gen_vs_1nt_overcall',
    pattern: '(1C|1D|1H|1S) - 1NT - ?',
    description: '我方一阶开叫、对方 1NT 争叫后的应叫',
    rules: [
      R('r_vs_1nt_x', 180, 'X', '惩罚性加倍：10+ 点', hcpC(10, 37)),
      R('r_vs_1nt_raise', 176, null, '加叫开叫高花', and(hcpC(6, 12), trueC()), {
        when: { partner_suit: ['H', 'S'] }, action: { kind: 'raise', target: 'partner_suit' },
        explain: '对方 1NT 后加叫同伴高花 {call}', derivedDenies: 'off',
      }),
      ...naturalCompetitiveRules('r_vs_1nt').filter((r) => r.id !== 'r_vs_1nt_x' && r.id !== 'r_vs_1nt_pass'),
      R('r_vs_1nt_pass', 10, 'P', 'Pass：弱牌', hcpC(0, 9)),
    ],
    coverage: 'partial',
  });
  upsertState({
    id: 'gen_1nt_overcall_rebid',
    pattern: '(1C|1D|1H|1S) - 1NT - * - ?',
    description: '1NT 争叫后对方再叫，争叫人同伴或开叫方的后续',
    rules: naturalCompetitiveRules('r_1nt_re'),
    coverage: 'partial',
  });

  upsertState({
    id: 'gen_competitive_tail',
    pattern: '... - ?',
    priority: 1,
    description: '通用后缀：无精确状态时的自然竞争/续叫兜底（加叫、自然叫、加倍、无将、Pass）',
    rules: naturalCompetitiveRules('r_tail'),
    coverage: 'partial',
  });

  // ===== v30：开叫口径、约定关闭替代、建设性续叫家族、竞争长尾收紧 =====
  patchRule('st_opening', 'r_open_1nt', {
    requires: and(hcpC(15, 17), BAL_OPEN()),
    shows: and(hcpC(15, 17), BAL_OPEN()),
    denies: [],
    explain: '均型 15-17 点开叫 1NT（允许 5332 的 5 张高花）',
  });
  patchRule('st_opening', 'r_open_1s', { priority: 173 });
  patchRule('st_opening', 'r_open_1h', { priority: 172 });
  addRule('st_opening', R('r_open_1h_longer', 174, '1H', '红心比黑桃更长时先开 1♥', and(hcpC(11, 21), lenC('H', 6, 13)), {
    explain: '6 张以上红心，开叫 1♥',
  }));
  for (const [st, id, suit] of [['resp_1h', 'r_1h_jacoby_2nt', 'H'], ['resp_1s', 'r_1s_jacoby_2nt', 'S']] as const) {
    patchRule(st, id, { establishes: { forcing: 'game', gameForce: true, agreedSuit: suit }, priority: 198 });
  }
  for (const st of ['resp_1h', 'resp_1s']) {
    for (const r of stateOf(st).rules) {
      if (r.convention === 'rkcb') r.priority = 190;
    }
  }
  patchRule('resp_1h', 'r_1h_splinter_4c', { priority: 195 });
  patchRule('resp_1h', 'r_1h_splinter_4d', { priority: 194 });
  patchRule('resp_1h', 'r_1h_splinter_3s', { priority: 193 });
  patchRule('resp_1h', 'r_1h_splinter_4s', { priority: 192 });
  patchRule('resp_1s', 'r_1s_splinter_4c', { priority: 195 });
  patchRule('resp_1s', 'r_1s_splinter_4d', { priority: 194 });
  patchRule('resp_1s', 'r_1s_splinter_4h', { priority: 193 });

  const ogustOff = { convention_disabled: 'ogust' };
  addRule('ogust_reply', R('r_ogust_nat_3nt', 120, '3NT', 'Ogust 关闭：高限好套自然叫 3NT', and(hcpC(8, 10), evC('top3', 5, 13)), {
    when: ogustOff, explain: '弱二 2NT 问叫后高限好套，自然叫 3NT',
  }));
  addRule('ogust_reply', R('r_ogust_nat_rebid', 110, null, 'Ogust 关闭：再叫弱二花色', hcpC(5, 10), {
    when: ogustOff, action: { kind: 'bid', suit: 'my_suit' }, explain: '弱二 2NT 问叫后自然再叫 {call}', derivedDenies: 'off',
  }));

  const resp2cMajor = (major: 'H' | 'S'): Any[] => {
    const m = major.toLowerCase();
    return [
      R(`r_2c_${m}_game`, 190, `4${major}`, `2♣ 后同伴叫 ${major}：4 张支持或 8 点以上进局`, or(lenC(major, 4, 13), and(lenC(major, 3, 13), hcpC(8, 37))), {
        explain: `支持同伴 ${major}，叫 4${major}`, establishes: { forcing: 'game', gameForce: true, agreedSuit: major },
      }),
      R(`r_2c_${m}_raise`, 180, `3${major}`, `2♣ 后同伴叫 ${major}：3 张支持`, lenC(major, 3, 13), {
        explain: `支持同伴 ${major}，叫 3${major}`, establishes: { forcing: 'game', gameForce: true, agreedSuit: major },
      }),
      R(`r_2c_${m}_clubs`, 170, '3C', '2♣ 后 6 张以上梅花', lenC('C', 6, 13), { explain: '6 张以上梅花，叫 3♣', establishes: { forcing: 'game', gameForce: true } }),
      R(`r_2c_${m}_nt`, 160, '3NT', '2♣ 后均型叫 3NT', and(hcpC(8, 37), BAL()), { explain: '均型，叫 3NT', establishes: { forcing: 'game', gameForce: true } }),
      R(`r_2c_${m}_wait`, 150, '2NT', '2♣ 后无配合的等待叫', hcpC(0, 7), { explain: '无配合，2NT 等待', establishes: { forcing: 'game', gameForce: true } }),
      R(`r_2c_${m}_pass_illegal_guard`, 10, '3NT', '2♣ 逼叫到局，不能 Pass', trueC(), { explain: '2♣ 逼叫到局，叫 3NT', establishes: { forcing: 'game', gameForce: true } }),
    ];
  };
  upsertState({
    id: 'resp_2c_2d_2h',
    pattern: '2C - P - 2D - P - 2H - P - ?',
    description: '2♣-2♦-2♥ 后应叫人：支持红心、显示长套或无将',
    rules: resp2cMajor('H'),
    coverage: 'partial',
  });
  upsertState({
    id: 'resp_2c_2d_2s',
    pattern: '2C - P - 2D - P - 2S - P - ?',
    description: '2♣-2♦-2♠ 后应叫人：支持黑桃、显示长套或无将',
    rules: resp2cMajor('S'),
    coverage: 'partial',
  });
  upsertState({
    id: 'resp_2c_2d_3c',
    pattern: '2C - P - 2D - P - 3C - P - ?',
    description: '2♣-2♦-3♣ 后应叫人显示高花或无将',
    rules: [
      R('r_2c_3c_3h', 180, '3H', '8 张以上红心先叫出', lenC('H', 8, 13), { explain: '8 张以上红心，叫 3♥' }),
      R('r_2c_3c_3s', 179, '3S', '8 张以上黑桃先叫出', lenC('S', 8, 13), { explain: '8 张以上黑桃，叫 3♠' }),
      R('r_2c_3c_3nt', 160, '3NT', '无长高花叫 3NT', trueC(), { explain: '叫 3NT' }),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'fsf_1d_1h_1s',
    pattern: '1D - P - 1H - P - 1S - P - ?',
    description: '1♦-1♥-1♠ 后第四花色 2♣ 逼叫，或自然再叫',
    rules: [
      R('r_fsf_2c', 190, '2C', '第四花色逼叫：12 点以上', hcpC(12, 37), {
        explain: '第四花色 2♣ 逼叫', alert: { required: true, text: '第四花色逼叫' }, establishes: { forcing: 'game', gameForce: true },
      }),
      R('r_fsf_2h', 170, '2H', '再叫红心', lenC('H', 5, 13), { explain: '再叫红心' }),
      R('r_fsf_1nt', 150, '1NT', '无将止叫倾向', and(hcpC(6, 11), BAL()), { explain: '叫 1NT' }),
      R('r_fsf_pass', 10, 'P', '低限 Pass', hcpC(0, 11), { explain: 'Pass' }),
    ],
    coverage: 'partial',
  });
  upsertState({
    id: 'fsf_answer_2c',
    pattern: '1D - P - 1H - P - 1S - P - 2C - P - ?',
    description: '第四花色逼叫后开叫人：有挡叫无将，否则延迟支持红心或再叫方块',
    rules: [
      R('r_fsf_ans_2nt', 186, '2NT', '梅花有挡叫 2NT', evC('stoppers', 1, 9, { suit: 'C' }), { explain: '梅花有挡，叫 2NT' }),
      R('r_fsf_ans_3h', 184, '3H', '无梅花挡且 4 张红心：延迟支持', lenC('H', 4, 13), { explain: '延迟支持红心，叫 3♥', establishes: { agreedSuit: 'H' } }),
      R('r_fsf_ans_2d', 160, '2D', '再叫方块', lenC('D', 5, 13), { explain: '再叫方块' }),
      R('r_fsf_ans_2h', 150, '2H', '两张红心支持', lenC('H', 2, 3), { explain: '支持红心' }),
      R('r_fsf_ans_3d', 140, '3D', '低限再叫方块', trueC(), { explain: '再叫方块' }),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'accept_jump_major',
    pattern: '(1H|1S) - P - (1S|1NT|2C|2D|2H) - P - (3H|3S) - P - ?',
    description: '高花跳再叫后应叫人有配合则进局',
    rules: [
      R('r_jump_m_4h', 180, '4H', '红心配合或有局力量进局', or(lenC('H', 3, 13), hcpC(8, 37)), { when: { partner_suit: 'H' }, explain: '接受跳再叫，叫 4♥', establishes: { agreedSuit: 'H' } }),
      R('r_jump_m_4s', 179, '4S', '黑桃配合或有局力量进局', or(lenC('S', 3, 13), hcpC(8, 37)), { when: { partner_suit: 'S' }, explain: '接受跳再叫，叫 4♠', establishes: { agreedSuit: 'S' } }),
      R('r_jump_m_pass', 10, 'P', '无配合低限 Pass', hcpC(0, 10), { explain: 'Pass' }),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'quant_after_3nt',
    pattern: '... - 3NT - P - 4NT - P - ?',
    priority: 8,
    description: '3NT 后 4NT 定量邀请：高限叫 6NT，低限 Pass',
    rules: [
      R('r_quant_6nt', 180, '6NT', '高限接受定量邀请', hcpC(15, 37), { explain: '接受定量，叫 6NT' }),
      R('r_quant_pass', 10, 'P', '低限不接受定量邀请', trueC(), { explain: 'Pass' }),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'invite_2nt_after_2c',
    pattern: '(1C|1D) - P - (1H|1S) - P - 2C - P - 2NT - P - ?',
    description: '低花开叫、高花应叫、再叫 2♣ 后同伴 2NT 邀请',
    rules: [
      R('r_inv_2nt_3nt', 180, '3NT', '14 点以上接受邀请', hcpC(14, 37), { explain: '接受邀请，叫 3NT' }),
      R('r_inv_2nt_pass', 10, 'P', '低限 Pass', trueC(), { explain: 'Pass' }),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'invite_3s_after_2c',
    pattern: '1D - P - 1S - P - 2C - P - 3S - P - ?',
    description: '1♦-1♠-2♣-3♠ 邀请后开叫人决定是否进局',
    rules: [
      R('r_inv_3s_4s', 180, '4S', '有配合或高限接受邀请', or(lenC('S', 3, 13), hcpC(13, 37)), { explain: '接受邀请，叫 4♠', establishes: { agreedSuit: 'S' } }),
      R('r_inv_3s_3nt', 160, '3NT', '无配合叫 3NT', trueC(), { explain: '叫 3NT' }),
    ],
    coverage: 'partial',
  });

  const resp1m2cInvite = (id: string, pattern: string): void => {
    upsertState({
      id,
      pattern,
      description: '1m-1M-2♣ 后应叫人邀请或进局',
      rules: [
        R(`${id}_4s`, 186, '4S', '6 张黑桃进局', and(lenC('S', 6, 13), hcpC(13, 37)), { when: { my_suit: 'S' }, explain: '6 张黑桃，叫 4♠' }),
        R(`${id}_3s`, 180, '3S', '6 张黑桃邀请', and(lenC('S', 6, 13), hcpC(10, 12)), { when: { my_suit: 'S' }, explain: '6 张黑桃邀请，叫 3♠' }),
        R(`${id}_4h`, 185, '4H', '6 张红心进局', and(lenC('H', 6, 13), hcpC(10, 37)), { when: { my_suit: 'H' }, explain: '6 张红心，叫 4♥' }),
        R(`${id}_2s`, 150, '2S', '再叫黑桃', lenC('S', 5, 13), { when: { my_suit: 'S' }, explain: '再叫黑桃' }),
        R(`${id}_2h`, 149, '2H', '再叫红心', lenC('H', 5, 13), { when: { my_suit: 'H' }, explain: '再叫红心' }),
        R(`${id}_pass`, 10, 'P', '低限 Pass', trueC(), { explain: 'Pass' }),
      ],
      coverage: 'partial',
    });
  };
  resp1m2cInvite('resp_1d_1s_2c', '1D - P - 1S - P - 2C - P - ?');
  resp1m2cInvite('resp_1c_1s_2c', '1C - P - 1S - P - 2C - P - ?');

  upsertState({
    id: 'sandwich_overcall',
    pattern: '(1C|1D|1H|1S) - P - (1H|1S|2C|2D) - ?',
    priority: 3,
    description: '对方开叫与应叫之间的三明治位置：默认 Pass，有实力才争叫',
    rules: [
      R('r_sand_nt', 180, null, '三明治无将：15-18 均型', and(hcpC(15, 18), BAL()), {
        when: { last_call: ['1H', '1S'] }, action: { kind: 'bid', suit: 'NT' }, explain: '三明治无将 {call}', derivedDenies: 'off',
      }),
      R('r_sand_2d', 176, null, '三明治方块：11+ 点、6+ 张', and(hcpC(11, 18), lenC('D', 6, 13)), {
        when: { not: { opp_suit: 'D' } }, action: { kind: 'bid', suit: 'D' }, explain: '三明治叫 {call}', derivedDenies: 'off',
      }),
      R('r_sand_s', 175, null, '三明治黑桃：11+ 点、5+ 张', and(hcpC(11, 18), lenC('S', 5, 13)), {
        when: { not: { opp_suit: 'S' } }, action: { kind: 'bid', suit: 'S' }, explain: '三明治叫 {call}', derivedDenies: 'off',
      }),
      R('r_sand_x', 170, 'X', '三明治加倍：12+ 且未叫高花', hcpC(12, 37), { when: { last_call: ['1H', '1S'] }, explain: '三明治加倍' }),
      R('r_sand_pass', 10, 'P', '三明治默认 Pass', trueC(), { explain: 'Pass' }),
    ],
    coverage: 'partial',
  });

  upsertState({
    id: 'runout_1nt_x',
    pattern: '1NT - X - ?',
    description: '1NT 被加倍后的逃叫：弱牌转移到长套，均型可 Pass',
    rules: [
      R('r_run_2s', 180, '2S', '4 张以上黑桃逃叫', and(hcpC(0, 7), lenC('S', 4, 13)), { explain: '逃叫 2♠' }),
      R('r_run_2h', 179, '2H', '4 张以上红心逃叫', and(hcpC(0, 7), lenC('H', 4, 13)), { explain: '逃叫 2♥' }),
      R('r_run_2d', 178, '2D', '4 张以上方块逃叫', and(hcpC(0, 7), lenC('D', 4, 13)), { explain: '逃叫 2♦' }),
      R('r_run_xx', 160, 'XX', '8 点以上再加倍', hcpC(8, 37), { explain: '再加倍' }),
      R('r_run_pass', 10, 'P', '均型或无长套 Pass', trueC(), { explain: 'Pass' }),
    ],
    coverage: 'partial',
  });

  // 负加倍：跳争叫需未叫高花；自由叫优先于 Pass
  addRule('gen_negx_overcall', R('r_gen_negx_free_s', 186, null, '对方阻击后自由叫黑桃：5+ 张、8+ 点', and(hcpC(8, 37), lenC('S', 5, 13)), {
    when: { not: { opp_suit: 'S' } }, action: { kind: 'bid', suit: 'S' }, explain: '自由叫 {call}', derivedDenies: 'off',
  }));
  addRule('gen_negx_overcall', R('r_gen_negx_free_h', 185, null, '对方阻击后自由叫红心：5+ 张、8+ 点', and(hcpC(8, 37), lenC('H', 5, 13)), {
    when: { not: { opp_suit: 'H' } }, action: { kind: 'bid', suit: 'H' }, explain: '自由叫 {call}', derivedDenies: 'off',
  }));
  patchRule('gen_negx_overcall', 'r_gen_negx', { requires: and(hcpC(8, 16), or(lenC('H', 4, 13), lenC('S', 4, 13))) });
  patchRule('gen_negx_overcall', 'r_gen_negx_pass', { requires: trueC() });

  // 负加倍后开叫人：先叫未叫高花，不要扣叫对方花色
  addRule('gen_after_negx', R('r_after_negx_1s', 190, '1S', '负加倍后叫未叫黑桃', and(hcpC(12, 21), lenC('S', 4, 13)), {
    when: { unbid_suits: ['S'] }, explain: '负加倍后叫 1♠',
  }));
  addRule('gen_after_negx', R('r_after_negx_1nt', 188, '1NT', '负加倍后 12-14 均型叫 1NT', and(hcpC(12, 14), BAL()), { explain: '负加倍后叫 1NT' }));
  patchRule('gen_after_negx', 'r_after_negx_h', { when: { unbid_suits: ['H'] } });

  // 重开叫加倍：有将牌长度则 Pass 转化
  for (const s of ['S', 'H', 'D', 'C'] as const) {
    addRule('gen_after_reopen_x', R(`r_after_reopen_pass_${s.toLowerCase()}`, 190, 'P', `同伴重开加倍且自己有 ${s}：Pass 转化`, lenC(s, 4, 13), {
      when: { opp_suit: s }, explain: 'Pass 转化同伴的重开加倍',
    }));
  }

  // In a competitive continuation, showing the same values twice is not a new bid.
  const tail = 'gen_competitive_tail';
  const majors = ['S', 'H'] as const;
  const jumpNT = { partner_opened: true, partner_last_call: '2NT', my_last_call: ['1H', '1S'], opponent_bid: false };
  for (const [st, prefix] of [[tail, 'r_jump_nt'], ['resp_rebid_1d_1h_2nt', 'r_rr_1d_1h_2nt']] as const) {
    addRule(st, R(`${prefix}_quant`, 252, '4NT', '面对 18–19 点跳再叫，均型 13–14 点定量邀贯', and(hcpC(13, 14), BAL()), { when: jumpNT }));
    addRule(st, R(`${prefix}_slam`, 253, '6NT', '面对 18–19 点跳再叫，均型 15+ 点小满贯', and(hcpC(15, 37), BAL()), { when: jumpNT }));
  }
  for (const st of ['cont_1c_1h_1s', 'fsf_1d_1h_1s']) {
    addRule(st, R(`r_${st}_fit_game`, 195, '4S', '确认四四黑桃配合，13–15 点直接进局', and(hcpC(13, 15), lenC('S', 4))));
  }
  for (const [st, first, max] of [[tail, ['1C', '1D', '1H', '1S'], 19], [tail, ['2NT'], 21], ['gen_gf', ['2C'], 23]] as const) {
    const when = { my_first_call: first, my_last_call: '2NT', i_opened: true, partner_last_call: '4NT', highest_bid: '4NT', opponent_bid: false };
    addRule(st, R(`r_accept_quant_${max}`, 255, '6NT', '2NT 高限接受定量邀请', hcpC(max, 37), { when }));
    addRule(st, R(`r_decline_quant_${max}`, 254, 'P', '2NT 低限拒绝定量邀请', hcpC(0, max - 1), { when }));
  }
  for (const st of [tail, 'gen_gf']) {
    const when = { my_last_call: '2NT', i_opened: true, my_first_call: ['2C', '2NT'], partner_last_call: '3C', last_call: 'X', convention_enabled: 'stayman' };
    for (const [i, s] of ['H', 'S', 'D'].entries()) {
      addRule(st, R(`r_${st}_doubled_stayman_${s}`, 261 - i, `3${s}`, 'Stayman 遭加倍，仍按约定回答四张高花，3♦ 否认高花',
        s === 'D' ? noMajor : lenC(s!, 4), { when }));
    }
  }
  for (const s of majors) {
    const sl = s.toLowerCase();
    const jacoby = `jacoby_1${sl}_reply`;
    for (const level of [3, 4]) {
      const explain = `Jacoby 2NT 答叫：${level === 4 ? '低限 11–14 点速达' : '15–21 点保留满贯空间'}，${level}${s}`;
      patchRule(jacoby, `r_jacoby_1${sl}_${level}${sl}`, {
        requires: level === 4 ? hcpC(11, 14) : hcpC(15, 21), explain, alert: { required: true, text: explain }, priority: level === 4 ? 156 : 157,
      });
    }
    addRule(tail, R(`r_jump_nt_no_fit_${sl}`, 204, '3NT', '同伴重示五张高花，无三张支持，回到 3NT', lenC(s, 0, 2), {
      when: { i_opened: true, my_last_call: '2NT', partner_last_call: `3${s}`, partner_first_call: `1${s}` },
    }));
    addRule(tail, R(`r_neg_x_long_${sl}`, 251, `4${s}`, '负加倍后同伴跳叫无将，六张高花进局', and(hcpC(7, 12), lenC(s, 6)), {
      when: { partner_opened: true, my_last_call: 'X', partner_last_call: '2NT', highest_bid: '2NT', not: { opp_suit: s } },
    }));
    addRule(tail, R(`r_delayed_fit_${sl}`, 250, `4${s}`, '开叫人再叫低花，三张支持原高花且有成局实力', and(hcpC(13, 15), lenC(s, 3)), {
      when: { partner_first_call: `1${s}`, partner_last_call: ['2C', '2D'], my_last_call: '1S', opponent_bid: false, partner_opened: true },
    }));
    addRule('gen_gf', R(`r_gf_six_${sl}`, 150, `3${s}`, '二盖一后同伴再叫无将，重示六张高花', lenC(s, 6), {
      when: { my_first_call: `1${s}`, my_last_call: `2${s}`, partner_last_call: '2NT', highest_bid: '2NT' },
    }));
    addRule('gen_gf', R(`r_gf_control_return_${sl}`, 165, `4${s}`, '同伴控制叫未到局，回到已确认高花', lenC(s, 3), {
      when: { my_last_call: `3${s}`, partner_first_call: `1${s}`, partner_last_call: ['4C', '4D'], highest_bid_by: 'ours' },
    }));
    addRule(tail, R(`r_cue_accept_${sl}`, 249, `4${s}`, '同伴扣叫显示限制性加叫以上，有额外实力接受', and(hcpC(15, 21), lenC(s, 5)), {
      when: { i_opened: true, my_last_call: `1${s}`, highest_bid_by: 'ours', highest_bid_level: [2, 3],
        any: ['S', 'H', 'D', 'C'].filter(x => x !== s).map(x => ({ partner_suit: x, opp_suit: x })) },
    }));
    addRule(tail, R(`r_preempt_game_${sl}`, 248, `4${s}`, '弱二遭干扰，持三张支持及成局实力', and(hcpC(14, 21), lenC(s, 3)), {
      when: { partner_first_call: `2${s}`, partner_opened: true, my_calls: 0, highest_bid_level: [2, 3], opponent_bid: true },
    }));
    addRule(tail, R(`r_overcall_game_${sl}`, 247, `4${s}`, '同伴高花争叫，强支持跳局', and(hcpC(15, 21), lenC(s, 4)), {
      when: { partner_last_call: [`1${s}`, `2${s}`], opening_side: 'theirs', partner_first_suit: s, my_calls: 0, highest_bid_level: [1, 2, 3] },
    }));
    addRule(tail, R(`r_long_game_${sl}`, 245, `4${s}`, '同伴重示争叫套，七张坚实高花独立进局', and(hcpC(10, 16), lenC(s, 7), evC('suitHcp', 7, 10, { suit: s })), {
      when: { my_last_call: `2${s}`, partner_last_call: ['3C', '3D'], opening_side: 'theirs', highest_bid_by: 'ours' },
    }));
  }
  for (const s of ['D', 'C']) {
    addRule('gen_after_negx', R(`r_negx_jump_${s}`, 191, `3${s}`, '负加倍后强牌跳再叫六张低花', and(hcpC(17, 21), lenC(s, 6)), {
      when: { my_first_call: `1${s}`, highest_bid_level: 1 },
    }));
  }
  addRule(tail, R('r_accept_comp_nt', 242, '3NT', '对方干扰后同伴自然 2NT，接受邀请', hcpC(15, 21), {
    when: { my_calls: 1, partner_first_call: '2NT', highest_bid: '2NT', opponent_bid: true, any: [{ i_opened: true, my_first_suit: ['C', 'D'] }, { my_first_call: 'X', opening_side: 'theirs' }] },
  }));
  addRule(tail, R('r_invite_comp_nt', 241, '2NT', '同伴竞争中自然 1NT，均型额外实力邀局', and(hcpC(15, 17), BAL()), {
    when: { my_calls: 1, partner_first_call: '1NT', highest_bid: '1NT', opponent_bid: true, any: [{ i_opened: true }, { my_first_call: 'X' }] },
  }));
  addRule(tail, R('r_fourth_suit_nt', 240, '3NT', '第四花色逼叫，有挡张且无三张支持，进局', and(hcpC(14, 19), lenC('H', 0, 2), evC('suitHcp', 3, 10, { suit: 'D' })), {
    when: { my_first_call: '1C', my_last_call: '1S', partner_first_call: '1H', partner_last_call: '2D', opponent_bid: false },
  }));
  addRule('gen_preempt_advancer', R('r_preempt_game_nt', 190, '3NT', '面对三阶低花阻击，均型强牌优先成局', and(hcpC(16, 22), BAL()), {
    when: { partner_opened: true, partner_last_call: ['3C', '3D'], my_calls: 0, opponent_bid: false },
  }));
  addRule('st_1nt_response', R('r_nt_invite_minors', 141, '2NT', '8–9 点，双低花且无四张高花，邀请成局', and(hcpC(8, 9), lenC('C', 4), lenC('D', 4), noMajor)));
  for (const st of allStates()) {
    for (const r of st.rules) {
      if (/^r_oc_1[cdhs]_jump_[hs]$/.test(r.id)) {
        const suit = r.call[1];
        r.requires = and(hcpC(6, 10), lenC(suit, 6), evC('suitHcp', 3, 10, { suit }));
        r.explain = `弱跳争叫 ${r.call}：6–10 点，六张以上，套内至少 3 点`;
      }
      if (/^r_oc_1nt_2[cdhs]$/.test(r.id)) {
        const suit = r.call[1];
        r.requires = and(hcpC(7, 17), or(lenC(suit, 6), and(lenC(suit, 5), evC('suitHcp', 5, 10, { suit }))));
        r.explain = '对 1NT 自然争叫：六张套或套内至少 5 点的五张套';
      }
      if (/^r_rebid_1[cd]_1m_3[hs]_jump$/.test(r.id)) {
        r.priority = 188;
        r.requires = and(hcpC(12, 15), lenC(r.call[1], 4), not(BAL_OPEN()));
      }
      if (/^r_jacoby_3[cdhs]_4nt$/.test(r.id)) {
        const trump = st.id.startsWith('jacoby_1s') ? 'S' : 'H';
        r.requires = and(lenC(trump, 4),
          or(hcpC(16, 37), and(hcpC(15, 15), evC('aces', 3, 4))));
        addRule(st.id, R(`${r.id}_bw`, 189, '4NT', 'Jacoby 配合后，Blackwood 问 A', r.requires, {
          convention: 'blackwood', when: { convention_disabled: 'rkcb' },
          alert: { required: true, text: 'Blackwood 问 A' },
          establishes: { asking: 'blackwood', agreedSuit: trump, forcing: 'game', gameForce: true },
        }));
      }
    }
  }
  // Match the strong distributional opening range as well as 22+ hands.
  for (const [i, s] of (['S', 'H', 'D', 'C'] as const).entries()) {
    addRule('rebid_2c', R(`r_strong_long_${s}`, 190 - i, `${i < 2 ? 2 : 3}${s}`, '19–21 点强开叫，示六张以上长套', and(hcpC(19, 21), lenC(s, 6)), {
      when: { partner_last_call: '2D' }, establishes: { forcing: 'game', gameForce: true },
    }));
    const bal = `bal_1${s.toLowerCase()}`;
    addRule(bal, R(`r_balance_power_${s}`, 192, 'X', '平衡位置 19 点以上，先加倍再示强牌', hcpC(19, 37)));
    addRule(bal, R(`r_balance_long_${s}`, 191, null, '平衡位置持长低花，不虚报敌套短门', and(hcpC(15, 18), lenC(s === 'C' ? 'D' : 'C', 6)), {
      action: { kind: 'bid', suit: s === 'C' ? 'D' : 'C' },
    }));
  }
  addRule('rebid_1c_1nt', R('r_club_strong_nt', 185, '3NT', '18–19 点均型，面对 1NT 应叫进局', and(hcpC(18, 19), BAL_OPEN())));
  addRule('stayman_after_2d', R('r_garbage_stop', 150, 'P', '弱牌 Stayman 找不到高花配合，低阶止叫', hcpC(0, 7)));
  patchRule('st_1nt_stayman_reply', 'r_stayman_2d', { shows: and(lenC('H', 0, 3), lenC('S', 0, 3)) });
  patchRule('stayman_after_2h_2s', 'r_stayman_cont_3s', { priority: 167 });
  addRule(tail, R('r_stayman_nt_accept', 246, '3NT', 'Stayman 后同伴邀请，高限接受', hcpC(16, 17), {
    when: { my_first_call: '1NT', my_last_call: ['2D', '2H', '2S'], partner_first_call: '2C', partner_last_call: '2NT', highest_bid: '2NT' },
  }));
  for (const s of majors) {
    const sl = s.toLowerCase();
    for (const opening of ['1c', '1d', ...(s === 'S' ? ['1h'] : [])]) {
      const st = opening === '1h' ? 'rebid_1h_1s' : `rebid_${opening}_1m`;
      const when = { partner_last_call: `1${s}` };
      addRule(st, R(`r_${opening}_strong_fit_${sl}`, 196, `4${s}`, '四张支持且 16 点以上，跳加成局', and(hcpC(16, 21), lenC(s, 4)), {
        when, establishes: { agreedSuit: s },
      }));
      addRule(st, R(`r_${opening}_invite_fit_${sl}`, 195, `3${s}`, '四张支持、14–15 点，邀请进局', and(hcpC(14, 15), lenC(s, 4)), {
        when, establishes: { agreedSuit: s },
      }));
    }
    addRule(tail, R(`r_accept_jump_${sl}`, 244, `4${s}`, '接受同伴跳加叫邀请', and(hcpC(8, 15), lenC(s, 4)), {
      when: { my_last_call: `1${s}`, partner_last_call: `3${s}`, highest_bid: `3${s}`, partner_opened: true },
    }));
    addRule(tail, R(`r_stayman_accept_${sl}`, 243, `4${s}`, 'Stayman 已找到配合，高限接受邀请', hcpC(16, 17), {
      when: { my_first_call: '1NT', my_last_call: `2${s}`, partner_first_call: '2C', partner_last_call: `3${s}`, highest_bid: `3${s}` },
    }));
    addRule(tail, R(`r_comp_accept_${sl}`, 242, `4${s}`, '竞争中同伴加叫，持额外实力接受进局', and(hcpC(16, 21), lenC(s, 5)), {
      when: { my_first_call: `1${s}`, my_calls: 1, i_opened: true, opponent_bid: true, partner_last_call: `2${s}`, highest_bid: `2${s}` },
    }));
    addRule(tail, R(`r_trial_accept_${sl}`, 241, `4${s}`, '高花配合后，同伴新花试局，持高限支持进局', and(hcpC(8, 10), lenC(s, 3)), {
      when: { partner_first_call: `1${s}`, my_last_call: `2${s}`, partner_last_call: ['3C', '3D', ...(s === 'S' ? ['3H'] : [])], highest_bid_by: 'ours' },
    }));
    const afterTransfer = { partner_first_call: '2NT', my_last_call: s === 'S' ? '3H' : '3D', partner_last_call: `3${s}`, highest_bid: `3${s}` };
    addRule(tail, R(`r_2nt_place_${sl}`, 240, `4${s}`, '2NT 转移后，六张高花进局', and(hcpC(4, 11), lenC(s, 6)), { when: afterTransfer }));
    addRule(tail, R(`r_2nt_place_nt_${sl}`, 239, '3NT', '2NT 转移后，五张高花给同伴选择成局定约', and(hcpC(4, 11), lenC(s, 5, 5)), { when: afterTransfer }));
    addRule(tail, R(`r_2nt_select_${sl}`, 238, `4${s}`, '2NT 转移后持三张支持选择高花成局', lenC(s, 3), {
      when: { my_first_call: '2NT', my_last_call: `3${s}`, partner_first_call: s === 'S' ? '3H' : '3D', partner_last_call: '3NT', highest_bid: '3NT' },
    }));
    addRule(tail, R(`r_delayed_${sl}`, s === 'S' ? 248 : 247, `2${s}`, '对方开叫后应叫无将，持优质六张未叫高花争叫', and(hcpC(10, 16), lenC(s, 6), evC('suitHcp', 5, 10, { suit: s })), {
      when: { opening_side: 'theirs', highest_bid: '1NT', my_calls: 0, partner_bid: false, unbid_suits: [s], last_call: '1NT' },
    }));
  }
  patchRule('rebid_1d_2x', 'r_rebid_1d_2x_3c', {
    requires: and(hcpC(12, 21), lenC('C', 4)), explain: '逼局中四张以上梅花支持，12–21 点',
    establishes: { agreedSuit: 'C', forcing: 'game', gameForce: true },
  });
  for (const [transfer, s] of [['3D', 'H'], ['3H', 'S']]) {
    upsertState({
      id: `strong_transfer_signoff_${s}`, pattern: `2C - P - 2D - P - 2NT - P - ${transfer} - P - 3${s} - P - 4${s} - P - ?`,
      description: '强梅花后完成转移，尊重同伴的成局止叫', coverage: 'partial',
      rules: [R(`r_transfer_stop_${s}`, 160, 'P', '同伴仅示弱牌转移止叫，不主动探索满贯', trueC())],
    });
  }
  addRule('gen_reopen_1x', R('r_reopen_nt_pass', 192, 'P', '对方自然 1NT 争叫，低限均型不重开', and(hcpC(11, 14), BAL()), {
    when: { highest_bid: '1NT' },
  }));
  addRule(tail, R('r_nt_overcall_accept', 229, '3NT', '1NT 争叫后，同伴 2NT 邀请，高限接受', hcpC(17, 18), {
    when: { my_last_call: '1NT', partner_last_call: '2NT', opening_side: 'theirs', highest_bid: '2NT' },
  }));
  for (const minor of ['c', 'd']) {
    addRule(minor === 'c' ? tail : 'cont_1d_1s_2h', R(`r_reverse_fit_${minor}`, 186, '3H', '逆叫后四张红心支持，逼局', and(hcpC(8, 37), lenC('H', 4)), {
      when: { partner_first_call: `1${minor.toUpperCase()}`, my_last_call: '1S', partner_last_call: '2H', highest_bid: '2H' },
      establishes: { agreedSuit: 'H', forcing: 'game', gameForce: true },
    }));
  }
  for (const s of majors) {
    const sl = s.toLowerCase();
    const transfer = s === 'H' ? '2D' : '2H';
    const invite = { my_first_call: '1NT', partner_first_call: transfer, partner_last_call: '2NT', my_last_call: `2${s}`, highest_bid: '2NT' };
    addRule(tail, R(`r_transfer_accept_${sl}`, 231, `4${s}`, '转移后同伴 2NT 邀请，高限且有配合进局', and(hcpC(16, 17), lenC(s, 3)), { when: invite }));
    addRule(tail, R(`r_transfer_nt_${sl}`, 230, '3NT', '转移后同伴 2NT 邀请，高限无配合进局', and(hcpC(16, 17), lenC(s, 2, 2)), { when: invite }));
    addRule(tail, R(`r_transfer_min_${sl}`, 228, `3${s}`, '转移后低限有配合，回到高花止叫', and(hcpC(15, 15), lenC(s, 3)), { when: invite }));
    addRule(tail, R(`r_super_accept_${sl}`, 227, `4${s}`, '同伴超级接受，邀请实力以上进局', hcpC(8, 15), {
      when: { partner_first_call: '1NT', my_last_call: transfer, partner_last_call: `3${s}`, highest_bid: `3${s}` },
    }));
    const support = { highest_bid_by: 'theirs', highest_bid_level: 2, i_opened: true, my_calls: 1,
      partner_last_call: `1${s}`, not: { opp_suit: s } };
    addRule(tail, R(`r_comp_game_${sl}`, 226, `4${s}`, '竞争中有四张支持和额外实力，进局', and(hcpC(17, 21), lenC(s, 4)), { when: support }));
    addRule(tail, R(`r_comp_fit_${sl}`, 225, null, '竞争中支持同伴自由叫的高花 {call}', and(hcpC(11, 16), lenC(s, 3)), {
      when: support, action: { kind: 'bid', suit: s },
    }));
    addRule(tail, R(`r_comp_neg_${sl}`, s === 'S' ? 224 : 223, null, '同伴负加倍后对方加叫，持四张未叫高花继续竞争 {call}', and(hcpC(13, 21), lenC(s, 4)), {
      when: { highest_bid_by: 'theirs', highest_bid_level: 2, i_opened: true, my_calls: 1, partner_last_call: 'X', unbid_suits: [s], last_call_is_pass: false },
      action: { kind: 'bid', suit: s, level: 3 },
    }));
    addRule(tail, R(`r_cue_fit_${sl}`, 232, `4${s}`, '扣叫支持后同伴回原高花，持成局实力补局', and(hcpC(13, 21), lenC(s, 3)), {
      when: { partner_first_call: `1${s}`, partner_last_call: `3${s}`, my_calls: 1, highest_bid: `3${s}`, opponent_bid: true },
    }));
    addRule(tail, R(`r_cue_compete_${sl}`, 233, `4${s}`, '同伴扣叫限制加叫，六张将牌继续竞争成局', and(hcpC(12, 21), lenC(s, 6)), {
      when: { i_opened: true, my_suit: s, my_calls: 1, highest_bid_by: 'theirs', highest_bid_level: 3,
        any: ['S', 'H', 'D', 'C'].filter(t => t !== s).map(t => ({ partner_suit: t, opp_suit: t })) },
    }));
  }
  for (const [i, s] of (['S', 'H', 'D', 'C'] as const).entries()) {
    const sl = s.toLowerCase();
    const stop = evC('suitHcp', 3, 10, { suit: s });
    const oc = stateOf(`overcall_1${sl}`).rules.find((r: Any) => r.id === `r_oc_1${sl}_1nt`);
    if (oc) {
      oc.priority = 186;
      oc.requires = and(hcpC(15, 18), BAL(), stop);
    }
    const bal = stateOf(`bal_1${sl}`);
    addRule(bal.id, R(`r_bal_strong_x_${sl}`, 189, 'X', '平衡位置强牌先加倍，敌套短', and(hcpC(15, 37), lenC(s, 0, 2), not(BAL_OPEN()))));
    for (const r of bal.rules) {
      if (r.call === '1NT') {
        r.priority = 186;
        r.requires = and(hcpC(11, 14), BAL(), stop);
      }
      if (r.call === '2NT') r.requires = and(hcpC(15, 18), BAL(), stop);
    }
    addRule(tail, R(`r_cue_game_nt_${sl}`, 222, '3NT', '扣叫支持低花后，同伴回原套，持敌套止张进局', and(hcpC(13, 21), stop), {
      when: { my_suit: s, opp_suit: s, my_calls: 1, partner_last_call: ['3C', '3D'], highest_bid_by: 'ours' },
    }));
    addRule(tail, R(`r_advance_x_${sl}`, 220 - i, null, '同伴技术加倍，应叫未叫套 {call}', lenC(s, 4), {
      when: { highest_bid_by: 'theirs', highest_bid_level: [1, 2, 3], partner_last_call: 'X', last_call: 'P', my_calls: 0, unbid_suits: [s] },
      action: { kind: 'bid', suit: s },
    }));
    addRule(tail, R(`r_nt_negative_x_${sl}`, 216 - i, null, '1NT 开叫后同伴技术加倍，叫未叫套 {call}', lenC(s, 4), {
      when: { my_last_call: '1NT', highest_bid_by: 'theirs', highest_bid_level: 2, partner_last_call: 'X', last_call: 'P', unbid_suits: [s] },
      action: { kind: 'bid', suit: s },
    }));
  }
  for (const [i, s] of majors.entries()) {
    const sl = s.toLowerCase();
    addRule(tail, R(`r_advance_long_${sl}`, 211 - i, null, '同伴争叫后，六张以上高花另叫 {call}', and(hcpC(9, 18), lenC(s, 6)), {
      when: { opening_side: 'theirs', my_calls: 0, partner_bid: true, highest_bid_by: 'ours', highest_bid_level: [1, 2], unbid_suits: [s] },
      action: { kind: 'bid', suit: s },
    }));
    addRule(tail, R(`r_free_raise_${sl}`, 209, null, '同伴自由叫高花，有三张以上支持，加叫 {call}', and(hcpC(11, 14), lenC(s, 3)), {
      when: { partner_last_call: [`1${s}`, `2${s}`], highest_bid_by: 'ours', my_calls: 1, opponent_bid: true, not: { any: [{ my_suit: [s, 'none'] }, { opp_suit: s }] }, partner_first_call: [`1${s}`, `2${s}`] },
      action: { kind: 'raise', target: 'partner_suit' },
    }));
    addRule(tail, R(`r_jump_nt_check_${sl}`, 205, `3${s}`, '同伴跳再叫 2NT，五张高花寻求三张支持', and(hcpC(6, 12), lenC(s, 5)), {
      when: { partner_opened: true, partner_last_call: '2NT', my_last_call: `1${s}`, opponent_bid: false },
      establishes: { forcing: 'game', gameForce: true },
    }));
    addRule(tail, R(`r_jump_nt_support_${sl}`, 204, `4${s}`, '跳再叫 2NT 后同伴重示五张高花，有支持进局', lenC(s, 3), {
      when: { i_opened: true, my_last_call: '2NT', partner_last_call: `3${s}`, partner_first_call: `1${s}` },
    }));
  }
  addRule(tail, R('r_free_rebid_nt', 165, '1NT', '对手干扰后同伴一阶新花，低限无支持再叫 1NT', and(hcpC(11, 14), BAL()), {
    when: { i_opened: true, my_calls: 1, highest_bid_by: 'ours', partner_last_call: ['1H', '1S'], opponent_bid: true, highest_bid_level: 1 },
  }));
  addRule(tail, R('r_two_majors_game', 208, '3H', '五五高花，跳叫第二套逼局', and(hcpC(13, 21), lenC('H', 5), lenC('S', 5)), {
    when: { my_last_call: '1S', partner_last_call: '1NT', partner_opened: true, highest_bid_by: 'ours', highest_bid_level: 1 },
    establishes: { forcing: 'game', gameForce: true },
  }));
  addRule(tail, R('r_jump_nt_game', 199, '3NT', '同伴跳再叫 2NT，合计有成局实力', hcpC(6, 12), {
    when: { partner_opened: true, partner_last_call: '2NT', my_last_call: ['1H', '1S'], opponent_bid: false },
  }));
  addRule(tail, R('r_free_game_nt', 198, '3NT', '自由叫后同伴低限无将再叫，均型进局', and(hcpC(13, 18), BAL()), {
    when: { partner_opened: true, partner_last_call: '1NT', my_last_call: ['1H', '1S'], opponent_bid: true, highest_bid_by: 'ours' },
  }));
  // Five-card majors can be shown directly; a negative double is not a
  // substitute for a free bid with sufficient strength at this level.
  for (const st of main.states) {
    for (const r of st.rules) {
      if (/^r_comp_1[hs]_[12][cdhs]_cue$/.test(r.id)) r.priority = 216;
      if (/^r_comp_1[hs]_[12][cdhs]_raise2$/.test(r.id)) r.priority = 215;
      if (/^r_1[cd]_3[cd]_limit$/.test(r.id)) {
        r.requires = and(hcpC(10, 12), lenC(r.call[1], 5), noMajor);
        r.shows = r.requires;
      }
      if (/^r_1nt_2[cdh]_resp_[hs]$/.test(r.id)) {
        const suit = r.call[1];
        // Jumping to game makes the responder declarer. Invite, and let the 1NT opener declare.
        addRule(st.id, R(`${r.id}_game`, suit === 'S' ? 182 : 181, `3${suit}`, '1NT 遭争叫，六张高花邀局，由开叫人主打', and(hcpC(10, 14), lenC(suit, 6))));
      }
      if (/^r_comp_1[cdhs]_[12][cdhs]_[12][hs]$/.test(r.id) && r.call === r.id.slice(-2).toUpperCase()) {
        r.priority = (r.call[0] === '1' ? 212 : 209) + Number(r.call[1] === 'S');
      }
    }
  }
  patchRule('gen_after_negx', 'r_after_negx_my_suit', { requires: hcpC(11, 21) });
  for (const [i, suit] of ['S', 'H', 'D', 'C'].entries()) {
    const sl = suit!.toLowerCase();
    patchRule('gen_after_negx', `r_after_negx_${sl}`, { when: { unbid_suits: [suit] } });
    addRule(tail, R(`r_tail_escape_xx_${sl}`, 198 - i, null, '同伴技术加倍遭再加倍，逃到未叫套 {call}', lenC(suit!, 4), {
      when: { partner_last_call: 'X', last_call: 'XX', unbid_suits: [suit] }, action: { kind: 'bid', suit },
    }));
    for (const opening of ['C', 'D', 'H', 'S']) {
      if (suit === opening) continue;
      const st = `adv_1${opening.toLowerCase()}_balx`;
      addRule(st, R(`r_${st}_constructive_${sl}`, 194 - i, null, '同伴平衡加倍，持牌应叫未叫套 {call}', and(hcpC(10, 37), lenC(suit!, 4)), {
        action: { kind: 'bid', suit, level: 2 },
      }));
      addRule(st, R(`r_${st}_minimum_${sl}`, 188 - i, null, '同伴平衡加倍，低限在最低阶应叫 {call}', and(hcpC(0, 9), lenC(suit!, 4)), {
        action: { kind: 'bid', suit },
      }));
    }
    const cue = { my_calls: 1, highest_bid_by: 'ours', partner_suit: suit, opp_suit: suit, not: { my_suit: ['none', suit] } };
    addRule(tail, R(`r_tail_cue_nt_${sl}`, 202, '3NT', '同伴扣叫支持，敌套有止进局', and(hcpC(15, 21), evC('suitHcp', 3, 10, { suit })), {
      when: { ...cue, my_suit: ['C', 'D'] },
    }));
    addRule(tail, R(`r_tail_cue_${sl}`, 200, null, '同伴扣叫支持，回到自己的花色 {call}', trueC(), {
      when: cue, action: { kind: 'bid', suit: 'my_suit' },
    }));
    if (i < 2) {
      addRule(tail, R(`r_tail_fit_game_${sl}`, 195, `4${suit}`, '同伴自由叫高花，持额外实力和支持进局', and(hcpC(15, 21), lenC(suit!, 3)), {
        when: { my_calls: 1, partner_suit: suit, not: { any: [{ my_suit: suit }, { opp_suit: suit }] }, highest_bid_by: 'ours', highest_bid_level: [1, 2], opponent_bid: true },
      }));
      addRule(`ogust_cont_2${sl}`, R(`r_ogust_signoff_${sl}`, 155, 'P', '同伴回到弱二原套，低限止叫', hcpC(0, 14), {
        when: { partner_last_call: `3${suit}`, convention_disabled: 'ogust' },
      }));
      patchRule('gen_gf', `r_gen_gf_raise_partner_${sl}4`, { requires: lenC(suit!, 3) });
    }
  }
  for (const id of ['r_gen_gf_4nt_bw', 'r_gen_gf_4nt_rkcb']) {
    touch('gen_gf', id, r => {
      delete r.when.any;
      r.when.agreed_suit = ['S', 'H', 'D', 'C'];
      r.when.highest_bid_level = [1, 2, 3, 4];
      r.requires = hcpC(17, 37);
      r.explain = `已明确配合且持 17+ 点：${id.endsWith('bw') ? 'Blackwood 问 A' : 'RKCB 问关键张'}`;
    });
  }
  addRule('gen_gf', R('r_gf_fast_arrival', 191, 'P', '同伴已速达高花局，没有额外满贯实力，止叫', hcpC(0, 18), {
    when: { highest_bid: ['4H', '4S'], partner_last_call: ['4H', '4S'], highest_bid_by: 'ours', not: { i_opened: true, my_first_call: '2C' } },
  }));
  addRule('resp_2nt_stayman_cont_3d', R('r_2nt_stayman_3d_min', 150, '3NT', 'Stayman 已启动，未找到高花配合，回到 3NT', hcpC(0, 3)));
  for (const suit of ['S', 'H']) {
    addRule('resp_2c_2nt_stayman_cont', R(`r_strong_stay_fit_${suit}`, 175, `4${suit}`, '强梅花后找到高花配合，先成局', and(hcpC(8, 10), lenC(suit, 4)), {
      when: { partner_suit: suit },
    }));
  }
  const low = { highest_bid_by: 'theirs', highest_bid_level: [1, 2] };
  for (const s of ['S', 'H', 'D', 'C']) {
    const sl = s.toLowerCase();
    patchRule(tail, `r_tail_over_${sl}`, {
      when: { ...low, my_calls: 0, passed_hand: false, not: { opp_suit: s }, partner_bid: true },
    });
    if (s === 'S' || s === 'H') {
      patchRule(tail, `r_tail_raise_${sl}`, {
        when: { partner_suit: s, my_calls: 0, highest_bid_level: [1, 2] },
      });
      addRule(tail, R(`r_accept_fit_${sl}`, 236, `4${s}`, '竞争中已确认高花配合，持足够实力进局', and(hcpC(11, 18), lenC(s, 5)), {
        when: { my_calls: 1, my_suit: s, partner_suit: s, highest_bid_by: 'ours', opponent_bid: true, highest_bid_level: [2, 3],
          any: [{ partner_opened: true }, { partner_first_suit: ['C', 'D'], partner_last_call: `3${s}` }] },
      }));
      addRule(tail, R(`r_neg_fit_${sl}`, 235, `4${s}`, '1NT 后技术加倍找到高花配合，进局', and(hcpC(9, 16), lenC(s, 4)), {
        when: { partner_first_call: '1NT', my_last_call: 'X', partner_last_call: [`2${s}`, `3${s}`], highest_bid_by: 'ours' },
      }));
      addRule(tail, R(`r_distribution_invite_${sl}`, 234, `3${s}`, '竞争中同伴简单加叫，持侧套及短门邀局', and(hcpC(11, 16), evC('distPoints', 2, 20), or(...['C', 'D', 'H', 'S'].filter(t => t !== s).map(t => lenC(t, 5)))), {
        when: { i_opened: true, my_calls: 1, my_suit: s, partner_last_call: `2${s}`, highest_bid: `2${s}`, opponent_bid: true },
      }));
      addRule(tail, R(`r_distribution_accept_${sl}`, 237, `4${s}`, '竞争中接受同伴三阶邀请，四张将且有短门', and(hcpC(6, 9), lenC(s, 4), evC('distPoints', 2, 20)), {
        when: { partner_first_call: `1${s}`, partner_last_call: `3${s}`, my_last_call: `2${s}`, highest_bid: `3${s}`, opponent_bid: true },
      }));
      addRule(tail, R(`r_tail_extra_${sl}`, 180, `3${s}`, '已有配合，六张将牌竞争到三阶', and(hcpC(10, 18), lenC(s, 6, 13)), {
        when: { highest_bid_by: 'theirs', highest_bid_level: [2, 3], my_suit: s, partner_suit: s, my_calls: 1 },
      }));
      addRule(tail, R(`r_tail_game_${sl}`, 187, `4${s}`, '同伴三阶自由叫，持支持及开叫实力进局', and(hcpC(13, 21), lenC(s, 3, 13)), {
        when: { highest_bid_by: 'ours', partner_last_call: `3${s}`, i_opened: true, my_calls: 1, not: { my_suit: s } },
      }));
    }
  }
  patchRule(tail, 'r_tail_x', {
    when: { ...low, my_calls: 0, passed_hand: false, partner_opened: true, last_call_is_double: false, partner_first_call: ['1C', '1D', '1H', '1S'] },
  });
  patchRule(tail, 'r_tail_nt', {
    when: { highest_bid_level: 1, my_calls: 0, partner_bid: true, not: { partner_last_call: 'X' } },
  });
  patchRule(tail, 'r_tail_rebid', {
    when: { ...low, my_calls: 1, partner_bid: true, not: { my_suit: 'none' } },
    requires: and(hcpC(14, 18), not(BAL())),
    explain: '14–18 点非均型，同伴已参与叫牌，再叫自己的套 {call}',
  });
  addRule('gen_gf', R('r_gen_gf_stop_nt', 190, 'P', '已达 3NT，止叫', trueC(), {
    when: { highest_bid: '3NT', highest_bid_by: 'ours' },
  }));
  addRule('gen_competitive_tail', R('r_tail_gf_raise_s', 186, null, '逼叫中加叫同伴黑桃', lenC('S', 3, 13), {
    when: { partner_suit: 'S', game_force_active: true, highest_bid_level: [0, 1, 2, 3] },
    action: { kind: 'raise', target: 'partner_suit' }, explain: '逼叫中加叫 {call}', derivedDenies: 'off',
  }));
  addRule('gen_competitive_tail', R('r_tail_gf_raise_h', 185, null, '逼叫中加叫同伴红心', lenC('H', 3, 13), {
    when: { partner_suit: 'H', game_force_active: true, highest_bid_level: [0, 1, 2, 3] },
    action: { kind: 'raise', target: 'partner_suit' }, explain: '逼叫中加叫 {call}', derivedDenies: 'off',
  }));
  addRule('gen_competitive_tail', R('r_tail_gf_3nt', 184, '3NT', '逼叫中均型叫 3NT', and(hcpC(12, 37), BAL()), {
    when: { game_force_active: true, highest_bid_level: [0, 1, 2] }, explain: '逼叫中叫 3NT',
  }));
  addRule('gen_competitive_tail', R('r_tail_no_pass_gf', 30, '3NT', '局况逼叫未成局不能 Pass', trueC(), {
    when: { game_force_active: true, highest_bid_level: [0, 1, 2] }, explain: '局况逼叫，叫 3NT',
  }));

  // 删除 gen_any：未覆盖局面交给引擎代码级自然 fallback（BB fallback 对照），不再用显式 Pass 掩盖
  main.states = main.states.filter((st: Any) => st.id !== 'gen_any');
  // 2/1 叫品的公开含义固定为体系约定（13+ 与套长），写入 shows 供同伴推理；与叫牌人是否刚好够点无关
  for (const st of main.states) {
    for (const r of st.rules ?? []) {
      if (/^r_1[cdhs]_2[cdhs]$/.test(r.id)) {
        if (typeof r.explain === 'string') r.explain = r.explain.replace('12 点以上', '13 点以上');
        if (r.alert && typeof r.alert.text === 'string') r.alert.text = r.alert.text.replace('12 点以上', '13 点以上');
        r.shows = JSON.parse(JSON.stringify(r.requires));
      }
    }
  }

  // Competitive and invitational continuations that previously sold out below game.
  patchRule('fsf_1d_1h_1s', 'r_fsf_2h', { requires: and(hcpC(6, 10), lenC('H', 5)) });
  addRule('fsf_1d_1h_1s', R('r_fsf_3h_invite', 180, '3H', '11–12 点、5 张以上红心，邀局', and(hcpC(11, 12), lenC('H', 5))));
  addRule('rebid_1h_1s', R('r_rebid_1h_1s_3h_extra', 198, '3H', '15 点以上、5 张红心且黑桃不足 3 张，跳再叫示强', and(hcpC(15, 21), lenC('H', 5), lenC('S', 0, 2))));
  addRule('rebid_1s_1nt', R('r_rebid_1s_extra', 198, '3S', '15–17 点再叫黑桃邀局', and(hcpC(15, 17), lenC('S', 5))));
  addRule('rebid_1s_1nt', R('r_rebid_1s_game', 199, '4S', '18 点以上、5 张以上黑桃，直接进局', and(hcpC(18, 21), lenC('S', 5))));
  addRule('rebid_1s_1nt', R('r_rebid_1s_1nt_3s_seven', 176, '3S', '11-14 点、7 张以上黑桃，再叫邀局', and(hcpC(11, 14), lenC('S', 7, 13))));
  addRule('rebid_1h_1nt', R('r_rebid_1h_1nt_3h_seven', 176, '3H', '11-14 点、7 张以上红心，再叫邀局', and(hcpC(11, 14), lenC('H', 7, 13))));
  patchRule('resp_2c', 'r_2c_resp_3c', { requires: and(hcpC(8, 37), lenC('C', 6, 13), or(hcpC(10, 37), evC('suitHcp', 6, 10, { suit: 'C' }))) });
  patchRule('resp_2c', 'r_2c_resp_3d', { requires: and(hcpC(8, 37), lenC('D', 6, 13), or(hcpC(10, 37), evC('suitHcp', 6, 10, { suit: 'D' }))) });
  upsertState({
    id: 'resp_1c_1d_2c',
    pattern: '1C - P - 1D - P - 2C - P - ?',
    description: '1♣ 开叫、1♦ 应叫、开叫人再叫 2♣ 后的应叫人续叫',
    coverage: 'partial',
    rules: [
      R('r_1c_1d_2c_3nt', 180, '3NT', '13 点以上均型进局', and(hcpC(13, 18), BAL())),
      R('r_1c_1d_2c_2s', 176, '2S', '11 点以上、4 张黑桃', and(hcpC(11, 18), lenC('S', 4, 13))),
      R('r_1c_1d_2c_2h', 175, '2H', '11 点以上、4 张红心', and(hcpC(11, 18), lenC('H', 4, 13))),
      R('r_1c_1d_2c_3c', 174, '3C', '10-12 点支持梅花', and(hcpC(10, 12), lenC('C', 3, 13))),
      R('r_1c_1d_2c_2nt', 172, '2NT', '11-12 点邀请', hcpC(11, 12)),
      R('r_1c_1d_2c_pass', 10, 'P', '低限 Pass', hcpC(0, 9)),
    ],
  });
  upsertState({
    id: 'resp_1c_1d_1h',
    pattern: '1C - P - 1D - P - 1H - P - ?',
    description: '1♣ 开叫、1♦ 应叫、开叫人逆叫 1♥ 后的应叫人续叫',
    coverage: 'partial',
    rules: [
      R('r_1c_1d_1h_3nt', 182, '3NT', '13 点以上进局', hcpC(13, 18)),
      R('r_1c_1d_1h_1s', 180, '1S', '6-12 点、4 张黑桃', and(hcpC(6, 12), lenC('S', 4, 13))),
      R('r_1c_1d_1h_2nt', 176, '2NT', '11-12 点邀请', and(hcpC(11, 12), BAL())),
      R('r_1c_1d_1h_2d', 170, '2D', '6 张以上方块再叫', and(hcpC(6, 12), lenC('D', 6, 13))),
      R('r_1c_1d_1h_2c', 160, '2C', '支持梅花', and(hcpC(6, 10), lenC('C', 3, 13))),
      R('r_1c_1d_1h_pass', 10, 'P', '低限 Pass', hcpC(0, 10)),
    ],
  });
  upsertState({
    id: 'accept_checkback_major',
    pattern: '(1C|1D) - P - (1H|1S) - P - 1NT - P - (3H|3S) - P - ?',
    description: '低花开叫、高花应叫、1NT 后再遇高花邀请，有配合则进局',
    coverage: 'partial',
    rules: [
      R('r_accept_cb_4h', 180, '4H', '红心邀请，3 张以上支持则进局', lenC('H', 3, 13), { when: { partner_last_call: '3H' } }),
      R('r_accept_cb_4s', 179, '4S', '黑桃邀请，3 张以上支持则进局', lenC('S', 3, 13), { when: { partner_last_call: '3S' } }),
      R('r_accept_cb_pass', 10, 'P', '无足够配合 Pass', trueC()),
    ],
  });
  patchRule('rebid_1h_2x', 'r_rebid_1h_2x_2s', { requires: and(hcpC(11, 17), lenC('S', 4), lenC('H', 0, 5)) });
  addRule('rebid_1h_2x', R('r_rebid_1h_2x_2h_six', 186, '2H', '二盖一后先再叫 6 张以上红心', and(hcpC(11, 14), lenC('H', 6))));
  addRule('rebid_1h_2x', R('r_rebid_1h_2x_3h_six', 187, '3H', '二盖一后 15 点以上跳再叫红心', and(hcpC(15, 21), lenC('H', 6))));
  for (const [i, s] of (['H', 'S', 'D', 'C'] as const).entries()) {
    addRule('gen_after_reopen_x', R(`r_after_reopen_long_${s}`, 188 - i, null, '重开叫加倍后叫出最长未叫套 {call}', lenC(s, 4), {
      when: { unbid_suits: [s], not: { opp_suit: s } }, action: { kind: 'bid', suit: s },
    }));
  }
  addRule(tail, R('r_nt_invite_accept_s', 230, '4S', '同伴六张高花邀局，1NT 开叫人接受并由自己主打', hcpC(15, 17), {
    when: { my_first_call: '1NT', partner_last_call: '3S', highest_bid: '3S', opponent_bid: true },
  }));
  addRule(tail, R('r_nt_invite_accept_h', 229, '4H', '同伴六张高花邀局，1NT 开叫人接受并由自己主打', hcpC(15, 17), {
    when: { my_first_call: '1NT', partner_last_call: '3H', highest_bid: '3H', opponent_bid: true },
  }));
  addRule(tail, R('r_responder_game_after_reverse', 227, '3NT', '开叫人逆叫或新花后，应叫人 13 点以上进局', and(hcpC(13, 18), BAL()), {
    when: { partner_opened: true, my_calls: 1, opponent_bid: false, highest_bid_by: 'ours', highest_bid_level: [1, 2] },
  }));
  addRule(tail, R('r_responder_game_unbalanced', 226, '3NT', '开叫人再叫后，应叫人 13 点以上且对方花色有挡则进局', hcpC(13, 18), {
    when: { partner_opened: true, my_calls: 1, opponent_bid: false, highest_bid_by: 'ours', highest_bid_level: [1, 2] },
  }));
  for (const s of majors) {
    const other = s === 'S' ? 'H' : 'S';
    addRule(tail, R(`r_overcall_second_${s}`, 224, `2${s}`, '争叫后对方加叫，改叫另一门 5 张高花', and(hcpC(10, 17), lenC(s, 5)), {
      when: { my_calls: 1, my_first_suit: other, highest_bid_by: 'theirs', highest_bid_level: 2, not: { opp_suit: s } },
    }));
    addRule(tail, R(`r_overcall_compete_${s}`, 223, `3${s}`, '争叫后对方叫到三阶，额外实力继续争叫', and(hcpC(14, 18), lenC(s, 5)), {
      when: { my_calls: 1, my_suit: s, highest_bid_by: 'theirs', highest_bid_level: 3 },
    }));
    addRule(tail, R(`r_opener_rebid_six_${s}`, 222, `2${s}`, '同伴在对方争叫后叫新花，开叫人再叫 6 张套', and(hcpC(11, 16), lenC(s, 6)), {
      when: { i_opened: true, my_first_suit: s, my_calls: 1, opponent_bid: true, highest_bid_by: 'theirs', highest_bid_level: 2 },
    }));
    for (const cue of ['C', 'D', 'H', 'S'].filter(x => x !== s)) {
      addRule(tail, R(`r_cue_game_${s}_${cue}`, 221, `4${s}`, '扣叫显示限制性加叫以上，开叫人 13 点以上进局', hcpC(13, 21), {
        when: { i_opened: true, my_suit: s, opp_suit: cue, partner_last_call: `3${cue}`, highest_bid_level: 3 },
      }));
    }
    addRule(tail, R(`r_weak_advance_${s}`, 220, `3${s}`, '弱二同伴遭争叫，应叫人有局力叫出自己的高花', and(hcpC(13, 18), lenC(s, 5)), {
      when: { partner_first_call: ['2C', '2D', '2H', '2S'], my_calls: 0, highest_bid_by: 'theirs', highest_bid_level: 3, not: { opp_suit: s } },
    }));
  }
  addRule('resp_1d_1s_2c', R('r_resp_1d_1s_2c_game', 200, '3NT', '开叫人再叫低花，应叫人 13 点以上进局', hcpC(13, 18)));

  // A help-suit try after a simple raise is forcing. Returning to the major declines; maximum raises to game.
  for (const major of ['S', 'H'] as const) {
    for (const side of ['C', 'D', 'H', 'S'] as const) {
      if (side === major) continue;
      addRule(tail, R(`r_try_decline_${major}_${side}`, 236, `3${major}`, '同伴长套试探，低限回到将牌', hcpC(0, 8), {
        when: { partner_last_call: `3${side}`, my_last_call: `2${major}`, agreed_suit: major },
      }));
      addRule(tail, R(`r_try_accept_${major}_${side}`, 237, `4${major}`, '同伴长套试探，高限进局', hcpC(9, 12), {
        when: { partner_last_call: `3${side}`, my_last_call: `2${major}`, agreed_suit: major },
      }));
    }
  }

  patchRule('resp_rebid_1h_3h_accept', 'r_rebid_1h_3h_4h', { requires: hcpC(12, 37) });
  patchRule('resp_rebid_1h_3h_accept', 'r_rebid_1h_3h_pass', { requires: hcpC(11, 11) });
  patchRule('accept_1s_3s', 'r_rebid_1s_3s_4s', { requires: hcpC(12, 37) });
  patchRule('accept_1s_3s', 'r_rebid_1s_3s_pass', { requires: hcpC(11, 11) });
  patchRule('st_opening', 'r_open_2c_19', { priority: 1 });
  touch('gen_gf', 'r_gen_gf_4nt_bw', (r) => { r.when = { ...(r.when ?? {}), highest_bid_level: [1, 2, 3] }; });
  touch('gen_gf', 'r_gen_gf_4nt_rkcb', (r) => { r.when = { ...(r.when ?? {}), highest_bid_level: [1, 2, 3] }; });
  addRule('gen_gf', R('r_gen_gf_4nt_bw_after_game', 185, '4NT', '成局后 21 点以上再问 A', hcpC(21, 37), {
    when: { any: [{ agreed_suit: ['S', 'H', 'D', 'C'] }, { partner_suit: ['S', 'H'] }], convention_disabled: 'rkcb', highest_bid_level: 4 },
    alert: { required: true, text: 'Blackwood 4NT 问 A' },
    establishes: { asking: 'blackwood', forcing: 'game', gameForce: true },
  }));
  addRule('gen_gf', R('r_gen_gf_4nt_rkcb_after_game', 186, '4NT', '成局后 21 点以上再问关键张', hcpC(21, 37), {
    when: { any: [{ agreed_suit: ['S', 'H', 'D', 'C'] }, { partner_suit: ['S', 'H'] }], convention_enabled: 'rkcb', highest_bid_level: 4 },
    alert: { required: true, text: 'RKCB 1430 关键张问叫' },
    establishes: { asking: 'rkcb', forcing: 'game', gameForce: true },
  }));
  upsertState({
    id: 'resp_1c_1d_1nt',
    pattern: '1C - P - 1D - P - 1NT - P - ?',
    description: '1♣-1♦-1NT 后应叫人续叫',
    coverage: 'partial',
    rules: [
      R('r_1c_1d_1nt_3nt', 180, '3NT', '13 点以上进局', hcpC(13, 18)),
      R('r_1c_1d_1nt_2s', 176, '2S', '10 点以上、4 张黑桃', and(hcpC(10, 12), lenC('S', 4, 13))),
      R('r_1c_1d_1nt_2h', 175, '2H', '10 点以上、4 张红心', and(hcpC(10, 12), lenC('H', 4, 13))),
      R('r_1c_1d_1nt_2nt', 172, '2NT', '11-12 点邀请', hcpC(11, 12)),
      R('r_1c_1d_1nt_2d', 160, '2D', '5 张以上方块再叫', and(hcpC(6, 10), lenC('D', 5, 13))),
      R('r_1c_1d_1nt_pass', 10, 'P', '低限 Pass', hcpC(0, 9)),
    ],
  });
  upsertState({
    id: 'rebid_2c_2d_2s_3c',
    pattern: '2C - P - 2D - P - 2S - P - 3C - P - ?',
    description: '2♣-2♦-2♠ 后同伴叫 3♣，开叫人再叫黑桃或无将，不直接问叫',
    coverage: 'partial',
    rules: [
      R('r_2c_2s_3c_3s', 180, '3S', '6 张以上黑桃再叫', lenC('S', 6, 13)),
      R('r_2c_2s_3c_3nt', 170, '3NT', '无更长黑桃时叫 3NT', trueC()),
    ],
  });
  upsertState({
    id: 'rebid_1d_1s_2c_2s',
    pattern: '1D - P - 1S - P - 2C - P - 2S - P - ?',
    description: '1♦-1♠-2♣ 后同伴回到 2♠，开叫人续叫',
    coverage: 'partial',
    rules: [
      R('r_1d_1s_2c_2s_4s', 180, '4S', '3 张以上黑桃且 13 点以上进局', and(hcpC(13, 21), lenC('S', 3, 13))),
      R('r_1d_1s_2c_2s_3d', 170, '3D', '12 点以上再叫方块', and(hcpC(12, 21), lenC('D', 5, 13))),
      R('r_1d_1s_2c_2s_2nt', 160, '2NT', '12-14 点均型', and(hcpC(12, 14), BAL())),
      R('r_1d_1s_2c_2s_pass', 10, 'P', '低限且无配合 Pass', hcpC(0, 11)),
    ],
  });
  upsertState({
    id: 'rebid_1c_1d_2c_3c',
    pattern: '1C - P - 1D - P - 2C - P - 3C - P - ?',
    description: '1♣-1♦-2♣ 后同伴邀请 3♣，开叫人决定是否进局',
    coverage: 'partial',
    rules: [
      R('r_1c_1d_2c_3c_3nt', 180, '3NT', '12 点以上且有止张进局', hcpC(12, 21)),
      R('r_1c_1d_2c_3c_5c', 170, '5C', '低限但有配合进局', and(hcpC(11, 14), lenC('C', 4, 13))),
      R('r_1c_1d_2c_3c_pass', 10, 'P', '低限 Pass', hcpC(0, 11)),
    ],
  });

  // v33：竞争续叫、邀请接受和满贯试探，避免停在成局或满贯之下
  addRule('comp_1s_2c', R('r_comp_1s_2c_2s', 175, '2S', '5-9 点、3 张黑桃弱加叫', and(hcpC(5, 9), lenC('S', 3, 13))));
  addRule('comp_1h_2d', R('r_comp_1h_2d_2nt', 168, '2NT', '7-9 点且方块有挡，叫 2NT', and(hcpC(7, 9), evC('stoppers', 1, 9, { suit: 'D' }))));
  addRule('comp_1h_2d', R('r_comp_1h_2d_2h', 167, '2H', '7-9 点、3 张红心加叫', and(hcpC(7, 9), lenC('H', 3, 13))));
  patchRule(tail, 'r_overcall_compete_S', { call: '4S', requires: and(hcpC(16, 18), lenC('S', 5)), explain: '争叫后对方叫到三阶，16 点以上进局' });
  patchRule(tail, 'r_overcall_compete_H', { call: '4H', requires: and(hcpC(16, 18), lenC('H', 5)), explain: '争叫后对方叫到三阶，16 点以上进局' });
  addRule(tail, R('r_overcall_compete_3s', 222, '3S', '争叫后对方叫到三阶，14-15 点继续争叫', and(hcpC(14, 15), lenC('S', 5)), {
    when: { my_calls: 1, my_suit: 'S', highest_bid_by: 'theirs', highest_bid_level: 3 },
  }));
  addRule(tail, R('r_overcall_compete_3h', 221, '3H', '争叫后对方叫到三阶，14-15 点继续争叫', and(hcpC(14, 15), lenC('H', 5)), {
    when: { my_calls: 1, my_suit: 'H', highest_bid_by: 'theirs', highest_bid_level: 3 },
  }));
  addRule(tail, R('r_overcall_rebid_4h', 225, '4H', '争叫后持 6 张以上红心、11 点以上进局', and(hcpC(11, 18), lenC('H', 6, 13)), {
    when: { my_suit: 'H', my_calls: 1, i_opened: false, highest_bid_by: 'theirs', highest_bid_level: 2 },
  }));
  addRule(tail, R('r_overcall_rebid_4s', 224, '4S', '争叫后持 6 张以上黑桃、11 点以上进局', and(hcpC(11, 18), lenC('S', 6, 13)), {
    when: { my_suit: 'S', my_calls: 1, i_opened: false, highest_bid_by: 'theirs', highest_bid_level: 2 },
  }));
  addRule(tail, R('r_opener_act_after_free', 228, '3NT', '开叫 18 点以上，同伴自由叫后不能 Pass', hcpC(18, 37), {
    when: { i_opened: true, my_calls: 1, partner_bid: true, highest_bid_by: 'ours', highest_bid_level: 2 },
  }));
  addRule(tail, R('r_raise_partner_major_2s', 219, '4S', '1NT 后再叫黑桃，4 张支持且 12 点以上进局', and(hcpC(12, 14), lenC('S', 4, 13)), {
    when: { my_last_call: '1NT', partner_last_call: '2S', highest_bid: '2S', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_raise_partner_major_2h', 218, '4H', '1NT 后再叫红心，4 张支持且 12 点以上进局', and(hcpC(12, 14), lenC('H', 4, 13)), {
    when: { my_last_call: '1NT', partner_last_call: '2H', highest_bid: '2H', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_raise_partner_major_2s_inv', 217, '3S', '1NT 后再叫黑桃，4 张支持且 11 点邀请', and(hcpC(11, 11), lenC('S', 4, 13)), {
    when: { my_last_call: '1NT', partner_last_call: '2S', highest_bid: '2S', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_two_suiter_game_h', 217, '4H', '两套高花 12 点以上，同伴加叫后进局', and(hcpC(12, 18), lenC('H', 5, 13), lenC('S', 4, 13)), {
    when: { partner_last_call: '3H', my_suit: 'H', highest_bid: '3H' },
  }));
  addRule(tail, R('r_two_suiter_game_s', 216, '4S', '两套高花 12 点以上，同伴加叫后进局', and(hcpC(12, 18), lenC('S', 5, 13), lenC('H', 4, 13)), {
    when: { partner_last_call: '3S', my_suit: 'S', highest_bid: '3S' },
  }));
  for (const major of ['S', 'H'] as const) {
    addRule(tail, R(`r_try_continue_${major}`, 235, `4${major}`, '长套试探被拒后，13 点以上且 5-5 继续进局', and(hcpC(13, 21), lenC(major, 5, 13)), {
      when: { partner_last_call: `3${major}`, my_last_call: [`3C`, `3D`, `3H`, `3S`].filter(c => c !== `3${major}`), agreed_suit: major },
    }));
  }
  addRule('gen_gf', R('r_gf_slam_try_jacoby', 192, '4NT', 'Jacoby 进局后 17 点以上问叫', hcpC(17, 37), {
    convention: 'blackwood',
    when: { highest_bid: ['4H', '4S'], partner_last_call: ['4H', '4S'], partner_first_call: '2NT', my_first_call: ['1H', '1S'], agreed_suit: ['S', 'H'], convention_disabled: 'rkcb' },
    alert: { required: true, text: 'Blackwood 4NT 问 A' },
    establishes: { asking: 'blackwood', forcing: 'game', gameForce: true },
  }));
  addRule('gen_gf', R('r_gf_slam_try_2over1', 192, '4NT', '二盖一进局后 15 点以上问叫', hcpC(15, 37), {
    convention: 'blackwood',
    when: { highest_bid: ['4H', '4S'], partner_last_call: ['4H', '4S'], my_first_call: ['2C', '2D', '2H'], i_opened: false, agreed_suit: ['S', 'H'], convention_disabled: 'rkcb' },
    alert: { required: true, text: 'Blackwood 4NT 问 A' },
    establishes: { asking: 'blackwood', forcing: 'game', gameForce: true },
  }));
  addRule('gen_gf', R('r_gf_slam_try_2over1_opener', 192, '4NT', '二盖一进局后开叫人 18 点以上问叫', hcpC(18, 37), {
    convention: 'blackwood',
    when: { highest_bid: ['4H', '4S'], partner_last_call: ['4H', '4S'], my_first_call: ['1H', '1S'], partner_first_call: ['2C', '2D', '2H'], i_opened: true, agreed_suit: ['S', 'H'], convention_disabled: 'rkcb' },
    alert: { required: true, text: 'Blackwood 4NT 问 A' },
    establishes: { asking: 'blackwood', forcing: 'game', gameForce: true },
  }));
  upsertState({
    id: 'accept_1d_1h_1s_3h',
    pattern: '1D - P - 1H - P - 1S - P - 3H - P - ?',
    description: '1♦-1♥-1♠ 后同伴邀请 3♥，开叫人决定是否进局',
    coverage: 'partial',
    rules: [
      R('r_accept_1d_1h_1s_3h_4h', 180, '4H', '3 张以上红心且 13 点以上接受邀请', and(hcpC(13, 21), lenC('H', 3, 13))),
      R('r_accept_1d_1h_1s_3h_3nt', 175, '3NT', '13 点以上、红心支持不足则叫 3NT', hcpC(13, 21)),
      R('r_accept_1d_1h_1s_3h_pass', 10, 'P', '低限 Pass', hcpC(0, 12)),
    ],
  });

  // v34：补上 400 副验证集里仍会停在局下或错阶的续叫
  addRule(tail, R('r_raise_partner_2nt_3nt', 230, '3NT', '无争叫时同伴 2NT 邀请，11 点以上进局', hcpC(11, 37), {
    when: { partner_last_call: '2NT', highest_bid: '2NT', highest_bid_by: 'ours', opponent_bid: false },
  }));
  addRule(tail, R('r_raise_partner_2nt_overcall_3nt', 230, '3NT', '同伴 2NT 争叫，8 点以上进局', hcpC(8, 37), {
    when: { partner_last_call: '2NT', highest_bid: '2NT', highest_bid_by: 'ours', opening_side: 'theirs' },
  }));
  addRule(tail, R('r_opener_after_2nt_4h', 232, '4H', '开叫后同伴 2NT，6 张以上红心且 14 点以上进局', and(hcpC(14, 37), lenC('H', 6, 13)), {
    when: { i_opened: true, partner_last_call: '2NT', highest_bid: '2NT' },
  }));
  addRule(tail, R('r_opener_after_2nt_4s', 231, '4S', '开叫后同伴 2NT，6 张以上黑桃且 14 点以上进局', and(hcpC(14, 37), lenC('S', 6, 13)), {
    when: { i_opened: true, partner_last_call: '2NT', highest_bid: '2NT' },
  }));
  addRule(tail, R('r_opener_18_after_2h_4h', 229, '4H', '开叫 16 点以上，同伴再叫红心且有支持则进局', and(hcpC(16, 37), lenC('H', 3, 13)), {
    when: { i_opened: true, partner_last_call: '2H', highest_bid: '2H', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_opener_18_after_2h_3nt', 228, '3NT', '开叫 16 点以上，同伴再叫红心后叫 3NT', hcpC(16, 37), {
    when: { i_opened: true, partner_last_call: '2H', highest_bid: '2H', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_1nt_partner_runout_3nt', 227, '3NT', '1NT 开叫后同伴逃叫，15 点以上改叫 3NT', hcpC(15, 37), {
    when: { i_opened: true, my_first_call: '1NT', partner_last_call: ['2C', '2D', '2H', '2S'], highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_1nt_partner_runout_2nt', 226, '2NT', '1NT 开叫后同伴逃叫，仍有余力叫 2NT', hcpC(14, 14), {
    when: { i_opened: true, my_first_call: '1NT', partner_last_call: ['2C', '2D', '2H', '2S'], highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_overcall_then_partner_1s_2h', 224, '2H', '争叫后同伴叫 1♠，自己仍有 6 张红心则再叫', and(hcpC(6, 37), lenC('H', 6, 13)), {
    when: { my_suit: 'H', partner_last_call: '1S', highest_bid: '1S', opponent_bid: true },
  }));
  addRule(tail, R('r_after_weak_two_raise_3s', 226, '3S', '同伴加倍弱二、对方加叫后，12 点以上 5 张黑桃继续争叫', and(hcpC(12, 37), lenC('S', 5, 13)), {
    when: { my_last_call: 'X', highest_bid_by: 'theirs', highest_bid: ['3H', '3S', '3D', '3C'] },
  }));
  addRule(tail, R('r_after_advance_1s_3nt', 225, '3NT', '同伴在争叫后叫 1♠，15 点以上进局', hcpC(15, 37), {
    when: { partner_last_call: '1S', opponent_bid: true, highest_bid: '1S', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_free_raise_s_jump', 214, '3S', '同伴自由叫黑桃，4 张支持且 13-15 点跳加叫', and(hcpC(13, 15), lenC('S', 4, 13)), {
    when: { partner_last_call: '1S', highest_bid: '1S', highest_bid_by: 'ours', opponent_bid: true, my_calls: 1 },
  }));
  addRule(tail, R('r_free_raise_s_game', 215, '4S', '同伴自由叫黑桃，3 张支持且 16 点以上进局', and(hcpC(16, 37), lenC('S', 3, 13)), {
    when: { partner_last_call: '1S', highest_bid: '1S', highest_bid_by: 'ours', opponent_bid: true, my_calls: 1 },
  }));
  addRule('comp_1c_1h', R('r_comp_1c_1h_raise_limit', 180, '3C', '限制性加叫 3♣：10-12 点、4 张以上梅花', and(hcpC(10, 12), lenC('C', 4, 13))));
  addRule('checkback_1nt', R('r_checkback_2s_four', 174, '2S', '2♠：4 张以上黑桃、6-12 点', and(hcpC(6, 12), lenC('S', 4, 13)), {
    when: { my_suit: 'S' },
  }));
  for (const [stateId, ruleId, call, explain] of [
    ['bal_1s', 'r_bal_1s_new_h', '2H', '平衡叫 2♥：5 张以上红心、10-14 点'],
    ['bal_1s', 'r_bal_1s_new_d', '2D', '平衡叫 2♦：5 张以上方块、10-14 点'],
    ['bal_1s', 'r_bal_1s_new_c', '2C', '平衡叫 2♣：5 张以上梅花、10-14 点'],
    ['bal_1h', 'r_bal_1h_new_d', '2D', '平衡叫 2♦：5 张以上方块、10-14 点'],
    ['bal_1h', 'r_bal_1h_new_c', '2C', '平衡叫 2♣：5 张以上梅花、10-14 点'],
    ['bal_1d', 'r_bal_1d_new_c', '2C', '平衡叫 2♣：5 张以上梅花、10-14 点'],
  ] as const) {
    patchRule(stateId, ruleId, { call, explain });
  }

  // 这些状态会在上面被整段重建，必须放在最后才能留下来
  touch('st_1nt_overcall', 'r_oc_1nt_2d', (r) => {
    r.requires = and(hcpC(8, 17), lenC('D', 6, 13));
    r.explain = '对 1NT 自然争叫：6 张以上方块';
  });
  addRule('fsf_1d_1h_1s', R('r_fsf_4h_55', 186, '4H', '逆叫后 13 点以上、5 张红心且 4 张以上方块进局', and(hcpC(13, 37), lenC('H', 5, 13), lenC('D', 4, 13))));
  patchRule('fsf_1d_1h_1s', 'r_fsf_2c', { requires: hcpC(11, 37) });
  patchRule('rebid_1d_2nt', 'rebid_1d_2nt_pass', { requires: hcpC(0, 11) });
  addRule('rebid_1d_2nt', R('r_1d_2nt_accept_12', 170, '3NT', '12 点以上接受 2NT 邀请', hcpC(12, 21)));
  for (const suit of ['c', 'd', 'h', 's'] as const) {
    patchRule(`cont_${suit}_1nt_2nt`, `r_c_${suit}_1nt_2nt_3nt`, { requires: hcpC(11, 37), explain: '3NT 进局：11 点以上' });
    patchRule(`cont_${suit}_1nt_2nt`, `r_c_${suit}_1nt_2nt_pass`, { requires: hcpC(0, 10), explain: '10 点以下不接受 2NT 邀请' });
  }

  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2c', { requires: and(hcpC(11, 17), lenC('C', 4, 13)), priority: 170 });
  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2d', { requires: and(hcpC(11, 17), lenC('D', 4, 13)), priority: 160 });
  patchRule('rebid_1s_1nt', 'r_rebid_1s_1nt_2h', { requires: and(hcpC(11, 17), lenC('H', 4, 13)), priority: 164 });
  patchRule('rebid_1h_1nt', 'r_rebid_1h_1nt_2c', { requires: and(hcpC(11, 17), lenC('C', 4, 13)), priority: 160 });
  patchRule('rebid_1h_1nt', 'r_rebid_1h_1nt_2d', { requires: and(hcpC(11, 17), lenC('D', 4, 13)), priority: 158 });
  patchRule('rebid_1s_1nt', 'r_rebid_1s_extra', { requires: and(hcpC(15, 17), lenC('S', 6, 13)), explain: '15–17 点、6 张以上黑桃再叫邀局' });
  addRule('rebid_1d_1m', R('r_rebid_1d_1h_2h_3', 173, '2H', '3 张红心支持、12-15 点不均型单加叫', and(hcpC(12, 15), lenC('H', 3, 3), not(BAL())), {
    when: { partner_last_call: '1H' },
  }));
  patchRule('stayman_after_2h_2s', 'r_stayman_cont_2nt', { requires: hcpC(9, 9), explain: 'Stayman 后无配合、9 点：邀请 2NT' });
  patchRule('stayman_after_2d', 'r_stayman_2d_2nt', { requires: hcpC(9, 9), explain: 'Stayman 无高花配合、9 点：邀请 2NT' });
  addRule('stayman_after_2h_2s', R('r_stayman_cont_pass_low', 10, 'P', 'Stayman 后低限 Pass', hcpC(0, 8)));
  addRule('stayman_after_2d', R('r_stayman_2d_pass_low', 10, 'P', 'Stayman 后低限 Pass', hcpC(0, 8)));
  addRule(tail, R('r_1nt_accept_2nt_17', 236, '3NT', '1NT 开叫、Stayman 后同伴 2NT 邀请，17 点接受', hcpC(17, 17), {
    when: { i_opened: true, my_first_call: '1NT', partner_first_call: '2C', partner_last_call: '2NT', highest_bid: '2NT', opponent_bid: false },
  }));
  addRule(tail, R('r_1nt_decline_2nt', 235, 'P', '1NT 开叫、Stayman 后同伴 2NT 邀请，低限不接受', hcpC(15, 16), {
    when: { i_opened: true, my_first_call: '1NT', partner_first_call: '2C', partner_last_call: '2NT', highest_bid: '2NT', opponent_bid: false },
  }));
  patchRule(tail, 'r_free_raise_s_game', { priority: 226 });
  patchRule(tail, 'r_after_advance_1s_3nt', { requires: and(hcpC(15, 37), lenC('S', 0, 2)) });
  addRule(tail, R('r_1nt_overcall_accept_2nt', 234, '3NT', '1NT 争叫后同伴 2NT 邀请，15 点以上接受', hcpC(15, 37), {
    when: { my_first_call: '1NT', partner_last_call: '2NT', highest_bid: '2NT', opening_side: 'theirs' },
  }));
  addRule(tail, R('r_1nt_overcall_decline_2nt', 233, 'P', '1NT 争叫或平衡后同伴 2NT 邀请，低限不接受', hcpC(0, 14), {
    when: { my_first_call: '1NT', partner_last_call: '2NT', highest_bid: '2NT', opening_side: 'theirs' },
  }));
  addRule(tail, R('r_advance_partner_1nt_3nt', 188, '3NT', '同伴 1NT 争叫或平衡，13 点以上均型进局', and(hcpC(13, 37), BAL()), {
    when: { partner_last_call: '1NT', highest_bid: '1NT', opening_side: 'theirs', my_calls: 0 },
  }));
  addRule(tail, R('r_after_comp_3c_5c', 220, '5C', '同伴竞争加叫 3♣，15 点以上且 3 张以上梅花进局', and(hcpC(15, 37), lenC('C', 3, 13)), {
    when: { partner_last_call: '3C', highest_bid: '3C', highest_bid_by: 'ours' },
  }));
  addRule(tail, R('r_after_comp_3d_5d', 220, '5D', '同伴竞争加叫 3♦，15 点以上且 3 张以上方块进局', and(hcpC(15, 37), lenC('D', 3, 13)), {
    when: { partner_last_call: '3D', highest_bid: '3D', highest_bid_by: 'ours' },
  }));
  patchRule(tail, 'r_after_advance_1s_3nt', { requires: and(hcpC(15, 37), lenC('S', 0, 2), lenC('H', 0, 3)) });
  patchRule('gen_vs_1nt_overcall', 'r_vs_1nt_nt', { requires: and(hcpC(11, 16), BAL()) });
  addRule('gen_gf', R('r_fsf_after_2nt_3d', 240, '3D', '第四花色后同伴 2NT，5 张以上方块再叫方块', and(hcpC(11, 37), lenC('D', 5, 13)), {
    when: { my_last_call: '2C', partner_last_call: '2NT', highest_bid: '2NT', opponent_bid: false },
  }));
  patchRule('rkcb_place_after_5c', 'r_place_6_agreed_c', { requires: hcpC(15, 37) });
  patchRule('rkcb_place_after_5h', 'r_place_6_agreed_h', { requires: hcpC(18, 37) });
  addRule('adv_1c_1h', R('r_adv_1c_1h_3nt', 190, '3NT', '同伴 1♥ 争叫后，15 点以上且梅花有挡叫 3NT', and(hcpC(15, 37), evC('stoppers', 1, 9, { suit: 'C' }))));
  addRule('gen_reopen_1x', R('r_reopen_3d_six', 190, '3D', '重开叫：15 点以上且 6 张以上方块', and(hcpC(15, 37), lenC('D', 6, 13)), {
    when: { opp_suit: 'H' },
  }));
  addRule(tail, R('r_after_xx_1h_1s', 210, '1S', '再加倍后对方 1♥，12 点以上 5 张以上黑桃争叫', and(hcpC(12, 37), lenC('S', 5, 13)), {
    when: { my_last_call: 'XX', highest_bid: '1H', highest_bid_by: 'theirs' },
  }));
  addRule('gen_gf', R('r_fsf_raise_3d', 230, '4D', '同伴再叫方块后，4 张以上方块加叫', lenC('D', 4, 13), {
    when: { partner_last_call: '3D', highest_bid: '3D', opponent_bid: false },
  }));
  addRule(tail, R('r_raise_partner_3s_game', 228, '4S', '同伴竞争叫 3♠，3 张支持且 8 点以上进局', and(hcpC(8, 37), lenC('S', 3, 13)), {
    when: { partner_last_call: '3S', highest_bid: '3S', highest_bid_by: 'ours', my_calls: 0 },
  }));
  patchRule('st_1nt_overcall', 'r_oc_1nt_2c', { requires: and(hcpC(11, 17), or(lenC('C', 6, 13), and(lenC('C', 5, 13), evC('suitHcp', 5, 13, { suit: 'C' })))) });
  patchRule('overcall_2s', 'r_oc_2s_c', { requires: and(hcpC(12, 17), lenC('C', 5, 13)) });
  patchRule('adv_1d_1s', 'r_adv_1d_1s_2h', { call: '2H', requires: and(hcpC(8, 11), lenC('H', 5, 13)), explain: '应叫 2♥：5 张以上红心、8-11 点' });
  addRule('adv_1d_1s', R('r_adv_1d_1s_3h_jump', 170, '3H', '跳叫 3♥：5 张以上红心、12 点以上', and(hcpC(12, 37), lenC('H', 5, 13))));
  addRule('resp_1c_1d_1h', R('r_1c_1d_1h_1nt', 170, '1NT', '8-10 点均型或半均型再叫 1NT', and(hcpC(8, 10), or(BAL(), shapeC('(5422)'), shapeC('(6322)')))));
  addRule('gen_gf', R('r_after_4d_slam_6d', 245, '6D', '同伴加叫 4♦ 后，5 张以上方块且 11 点以上叫 6♦', and(hcpC(11, 37), lenC('D', 5, 13)), {
    when: { partner_last_call: '4D', highest_bid: '4D', opponent_bid: false },
  }));
  patchRule('resp_rebid_1c_1h_3h', 'r_rr_1c_1h_3h_pass', { requires: hcpC(0, 7), explain: '6-7 点及以下不接受 3♥ 邀请：Pass' });
  addRule('rkcb_place_after_5d', R('r_place_6c_after_5d', 220, '6C', '关键张答叫 5♦ 后，约定梅花只能叫 6♣', trueC(), {
    when: { agreed_suit: 'C' },
  }));
  addRule('rkcb_place_after_5h', R('r_place_6c_after_5h', 220, '6C', '关键张答叫 5♥ 后，约定梅花只能叫 6♣', trueC(), {
    when: { agreed_suit: 'C' },
  }));
  addRule('rkcb_place_after_5h', R('r_place_6d_after_5h', 220, '6D', '关键张答叫 5♥ 后，约定方块只能叫 6♦', trueC(), {
    when: { agreed_suit: 'D' },
  }));
  addRule('rkcb_place_after_5s', R('r_place_6c_after_5s', 220, '6C', '关键张答叫 5♠ 后，约定梅花只能叫 6♣', trueC(), {
    when: { agreed_suit: 'C' },
  }));
  addRule('rkcb_place_after_5s', R('r_place_6d_after_5s', 220, '6D', '关键张答叫 5♠ 后，约定方块只能叫 6♦', trueC(), {
    when: { agreed_suit: 'D' },
  }));
  addRule('rkcb_place_after_5s', R('r_place_6h_after_5s', 220, '6H', '关键张答叫 5♠ 后，约定红心只能叫 6♥', trueC(), {
    when: { agreed_suit: 'H' },
  }));
  addRule('cont_1c_1h_1s', R('r_c_1c_1h_1s_4h', 180, '4H', '1♠ 后再叫：13 点以上且 6 张以上红心进局', and(hcpC(13, 37), lenC('H', 6, 13))));
  addRule('cont_1c_1h_1s', R('r_c_1c_1h_1s_3h', 176, '3H', '1♠ 后再叫：10-12 点且 6 张以上红心跳叫', and(hcpC(10, 12), lenC('H', 6, 13))));
  addRule('cont_1c_1h_1s', R('r_c_1c_1h_1s_2h', 166, '2H', '1♠ 后再叫：6-12 点且 6 张以上红心', and(hcpC(6, 12), lenC('H', 6, 13))));
  stateOf('transfer_1nt_2d_cont').pattern = '1NT - P - 2D - P - 2H - P - ?';
  stateOf('transfer_1nt_2h_cont').pattern = '1NT - P - 2H - P - 2S - P - ?';
  upsertState({
    id: 'transfer_1nt_2d_super_cont',
    pattern: '1NT - P - 2D - P - 3H - P - ?',
    coverage: 'partial',
    description: '转移红心后开叫人超级接受 3♥，应叫人再叫：弱牌 Pass，8 点以上进局',
    rules: [
      R('r_t2d_sa_4h', 180, '4H', '超级接受后进局 4♥：8 点以上、5 张以上红心', and(hcpC(8, 37), lenC('H', 5, 13))),
      R('r_t2d_sa_3nt', 160, '3NT', '超级接受后选择 3NT：8 点以上', hcpC(8, 37)),
      R('r_t2d_sa_pass', 190, 'P', '超级接受后弱牌：Pass', hcpC(0, 7)),
    ],
  });
  upsertState({
    id: 'transfer_1nt_2h_super_cont',
    pattern: '1NT - P - 2H - P - 3S - P - ?',
    coverage: 'partial',
    description: '转移黑桃后开叫人超级接受 3♠，应叫人再叫：弱牌 Pass，8 点以上进局',
    rules: [
      R('r_t2h_sa_4s', 180, '4S', '超级接受后进局 4♠：8 点以上、5 张以上黑桃', and(hcpC(8, 37), lenC('S', 5, 13))),
      R('r_t2h_sa_3nt', 160, '3NT', '超级接受后选择 3NT：8 点以上', hcpC(8, 37)),
      R('r_t2h_sa_pass', 190, 'P', '超级接受后弱牌：Pass', hcpC(0, 7)),
    ],
  });
  patchRule('st_1nt_transfer_2d_reply', 'r_nt_2d_3h_super', { children: ['transfer_1nt_2d_super_cont'] });
  patchRule('st_1nt_transfer_2h_reply', 'r_nt_2h_3s_super', { children: ['transfer_1nt_2h_super_cont'] });

  // 1♣-1♠-2♥ 是逆叫，逼叫一轮。原先没有这个局面，应叫人会落到通用后缀并 Pass。
  upsertState({
    id: 'cont_1c_1s_2h',
    pattern: '1C - P - 1S - P - 2H - P - ?',
    coverage: 'partial',
    description: '1♣ - 1♠ - 2♥（逆叫，逼叫一轮）后应叫人再叫：第四花色 3♦、红心支持、再叫黑桃、无将或梅花支持',
    rules: [
      R('r_c_1c_1s_2h_4h', 188, '4H', '逆叫后 13 点以上、4 张以上红心，进局', and(hcpC(13, 37), lenC('H', 4, 13)), {
        establishes: { agreedSuit: 'H', forcing: 'game', gameForce: true },
      }),
      R('r_c_1c_1s_2h_3nt', 184, '3NT', '逆叫后 13 点以上、红心不足 3 张，叫 3NT', and(hcpC(13, 18), lenC('H', 0, 2))),
      R('r_c_1c_1s_2h_3h', 180, '3H', '逆叫逼叫一轮：3 张以上红心支持', and(hcpC(6, 12), lenC('H', 3, 13)), {
        establishes: { agreedSuit: 'H', forcing: 'round' },
      }),
      R('r_c_1c_1s_2h_3d', 176, '3D', '第四花色逼叫：8 点以上，问开叫人进一步牌型', hcpC(8, 37), {
        alert: { required: true, text: '第四花色逼叫，逼叫一轮' },
        establishes: { forcing: 'round' },
      }),
      R('r_c_1c_1s_2h_3s', 174, '3S', '6 张以上黑桃再叫', and(hcpC(6, 12), lenC('S', 6, 13))),
      R('r_c_1c_1s_2h_2s', 170, '2S', '5 张以上黑桃、低限再叫', and(hcpC(6, 9), lenC('S', 5, 13))),
      R('r_c_1c_1s_2h_2nt', 168, '2NT', '逆叫后 10-12 点、无合适高花支持，叫 2NT', and(hcpC(10, 12), lenC('H', 0, 2))),
      R('r_c_1c_1s_2h_3c', 164, '3C', '4 张以上梅花支持', and(hcpC(6, 12), lenC('C', 4, 13))),
      R('r_c_1c_1s_2h_2nt_min', 40, '2NT', '逆叫逼叫一轮，低限也必须再叫，先叫 2NT', hcpC(0, 9)),
    ],
  });
  upsertState({
    id: 'cont_1c_1s_2h_3d',
    pattern: '1C - P - 1S - P - 2H - P - 3D - P - ?',
    coverage: 'partial',
    description: '1♣ - 1♠ - 2♥ - 3♦ 第四花色后，开叫人再叫',
    rules: [
      R('r_c_1c_1s_2h_3d_3s', 186, '3S', '三张以上黑桃支持', lenC('S', 3, 13)),
      R('r_c_1c_1s_2h_3d_3h', 182, '3H', '再叫红心', lenC('H', 5, 13)),
      R('r_c_1c_1s_2h_3d_3nt', 178, '3NT', '方块有挡，叫 3NT', and(hcpC(16, 21), evC('suitHcp', 3, 10, { suit: 'D' }))),
      R('r_c_1c_1s_2h_3d_4c', 174, '4C', '梅花长套再叫', lenC('C', 5, 13)),
      R('r_c_1c_1s_2h_3d_3nt_any', 40, '3NT', '第四花色后开叫人继续描述，无更贴切叫品时叫 3NT', trueC()),
    ],
  });
  touch('rebid_1c_1m', 'r_rebid_1c_1m_2h_reverse', (r) => {
    r.children = ['cont_1c_1s_2h'];
  });
  patchRule('cont_1c_1s_2d', 'r_c_1c_1s_2d_pass', {
    call: '2NT', explain: '逆叫逼叫一轮，低限也必须再叫，先叫 2NT', requires: hcpC(0, 9),
  });
  patchRule('cont_1d_1s_2h', 'r_c_1d_1s_2h_pass', {
    call: '2NT', explain: '逆叫逼叫一轮，低限也必须再叫，先叫 2NT', requires: hcpC(0, 9),
  });
  patchRule('cont_1d_1h_2s', 'r_c_1d_1h_2s_pass', {
    call: '2NT', explain: '逆叫逼叫一轮，低限也必须再叫，先叫 2NT', requires: hcpC(0, 9),
  });

  patchRule('resp_2h', 'r_2h_2nt_ogust', { convention: 'ogust' });
  patchRule('resp_2s', 'r_2s_2nt_ogust', { convention: 'ogust' });
  for (const [ruleId, child] of [
    ['r_open_3c_preempt', 'gen_preempt_advancer'],
    ['r_open_3d_preempt', 'gen_preempt_advancer'],
    ['r_open_3h_preempt', 'gen_preempt_advancer'],
    ['r_open_3s_preempt', 'gen_preempt_advancer'],
    ['r_open_4c_preempt', 'gen_preempt_advancer'],
    ['r_open_4d_preempt', 'gen_preempt_advancer'],
    ['r_open_4h_preempt', 'gen_preempt_advancer'],
    ['r_open_4s_preempt', 'gen_preempt_advancer'],
  ] as const) {
    patchRule('st_opening', ruleId, { children: [child] });
  }
  stateOf('gen_preempt_advancer').description = '三阶/四阶阻击开叫后的应叫，或对方阻击、同伴 Pass 后的应叫';
  for (const stateId of ['rebid_1h_1nt', 'rebid_1s_1nt'] as const) {
    const state = stateOf(stateId);
    state.rules = state.rules.filter((rule: Any) => rule.call !== 'P');
  }
  addRule('rebid_1h_1nt', R('r_rebid_1h_1nt_2h_force', 120, '2H', '逼叫性 1NT 后低限再叫红心', and(hcpC(11, 15), lenC('H', 5, 13))));
  addRule('rebid_1s_1nt', R('r_rebid_1s_1nt_2s_force', 120, '2S', '逼叫性 1NT 后低限再叫黑桃', and(hcpC(11, 15), lenC('S', 5, 13))));

  // ===== v44：一阶开叫 12+（2/1 应叫仍为 13+，同伴按叫品含义理解） =====
  patchRule('st_opening', 'r_open_1c', {
    requires: and(hcpC(12, 21), lenC('C', 3)), shows: and(hcpC(12, 21), lenC('C', 3)), explain: '12-21 点，3 张以上梅花，开叫 1♣',
  });
  patchRule('st_opening', 'r_open_1d', {
    requires: and(hcpC(12, 21), lenC('D', 4)), shows: and(hcpC(12, 21), lenC('D', 4)), explain: '12-21 点，4 张以上方块，开叫 1♦',
  });
  patchRule('st_opening', 'r_open_1h', {
    requires: and(hcpC(12, 21), lenC('H', 5)), shows: and(hcpC(12, 21), lenC('H', 5)), explain: '12-21 点，5 张以上红心，开叫 1♥',
  });
  patchRule('st_opening', 'r_open_1s', {
    requires: and(hcpC(12, 21), lenC('S', 5)), shows: and(hcpC(12, 21), lenC('S', 5)), explain: '12-21 点，5 张以上黑桃，开叫 1♠',
  });
  patchRule('st_opening', 'r_open_1h_longer', { requires: and(hcpC(12, 21), lenC('H', 6, 13)), explain: '12-21 点，6 张以上红心，开叫 1♥' });
  patchRule('st_opening', 'r_open_1d_4432', { requires: and(hcpC(12, 21), lenC('D', 3, 3), lenC('S', 4, 13), lenC('H', 4, 13)) });
  patchRule('st_opening', 'r_open_pass', { requires: hcpC(0, 11), shows: hcpC(0, 11), explain: '12 点以下，不足开叫实力，Pass' });

  doc.version = 44;
  return doc;
}

export function buildFromDisk(): Any {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(here, '../systems/two-over-one-gf.json');
  const base = JSON.parse(fs.readFileSync(file, 'utf8'));
  return buildTwoOverOneGf(base);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(here, '../systems/two-over-one-gf.json');
  const out = buildFromDisk();
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`wrote ${file} (v${out.version})`);
}
