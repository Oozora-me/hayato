import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetDbCache } from '@/lib/server/db';
import { resolveAiKey } from '@/lib/server/ai';
import {
  DEFAULT_AI_POLICY,
  aiTierForUser,
  aiUsageDay,
  getAiKeyStatuses,
  getAiPolicySettings,
  getQuotaView,
  listModelsFor,
  normalizeAiPolicy,
  releaseAiQuota,
  reserveAiQuota,
  resolveAiActor,
  resolveAllowedModel,
  saveAiPolicySettings,
  switchAiQuotaProvider,
} from '@/lib/server/ai-policy';
import type { SessionUser } from '@/lib/server/users';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;
const KEY_ENVS = [
  'ZHIPU_CHAT_API_KEY',
  'ZHIPU_VISION_API_KEY',
  'ZHIPU_API_KEY',
  'DEEPSEEK_CHAT_NORMAL_API_KEY',
  'DEEPSEEK_CHAT_VIP_API_KEY',
  'DEEPSEEK_VISION_NORMAL_API_KEY',
  'DEEPSEEK_VISION_VIP_API_KEY',
  'DEEPSEEK_API_KEY',
  'DEEPSEEK_MODEL',
  'ZHIPU_MODEL',
];
const originalEnv = new Map<string, string | undefined>();

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-ai-policy-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DATABASE_PATH = dbFile;
  for (const name of KEY_ENVS) {
    if (!originalEnv.has(name)) originalEnv.set(name, process.env[name]);
    delete process.env[name];
  }
  process.env.ZHIPU_CHAT_API_KEY = 'zhipu-chat-key';
  process.env.ZHIPU_VISION_API_KEY = 'zhipu-vision-key';
  process.env.DEEPSEEK_CHAT_NORMAL_API_KEY = 'ds-chat-normal';
  process.env.DEEPSEEK_CHAT_VIP_API_KEY = 'ds-chat-vip';
  process.env.DEEPSEEK_VISION_NORMAL_API_KEY = 'ds-vision-normal';
  process.env.DEEPSEEK_VISION_VIP_API_KEY = 'ds-vision-vip';
  resetDbCache();
});

afterEach(() => {
  resetDbCache();
  if (originalPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalPath;
  for (const [name, value] of originalEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  originalEnv.clear();
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${dbFile}${suffix}`, { force: true });
    } catch {
      /* ignore */
    }
  }
});

function user(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: 1,
    username: 'u1',
    phone: null,
    displayName: '测试用户',
    role: 'user',
    status: 'active',
    tier: 'normal',
    isFounder: false,
    createdAt: '2026-01-01 00:00:00',
    lastLoginAt: null,
    ...overrides,
  };
}

describe('ai-policy: 等级与 Key 解析', () => {
  it('游客 / 普通用户 / 充值 / 创始版 / 管理员 的等级映射', () => {
    expect(aiTierForUser(null)).toBe('guest');
    expect(aiTierForUser(user())).toBe('normal');
    expect(aiTierForUser(user({ tier: 'vip' }))).toBe('vip');
    expect(aiTierForUser(user({ isFounder: true }))).toBe('vip');
    expect(aiTierForUser(user({ role: 'admin' }))).toBe('vip');
  });

  it('按场景与等级选择对应的 DeepSeek Key', () => {
    expect(resolveAiKey('deepseek', 'chat', 'normal')).toEqual({ key: 'ds-chat-normal', envName: 'DEEPSEEK_CHAT_NORMAL_API_KEY' });
    expect(resolveAiKey('deepseek', 'chat', 'vip')).toEqual({ key: 'ds-chat-vip', envName: 'DEEPSEEK_CHAT_VIP_API_KEY' });
    expect(resolveAiKey('deepseek', 'vision', 'normal')).toEqual({ key: 'ds-vision-normal', envName: 'DEEPSEEK_VISION_NORMAL_API_KEY' });
    expect(resolveAiKey('deepseek', 'vision', 'vip')).toEqual({ key: 'ds-vision-vip', envName: 'DEEPSEEK_VISION_VIP_API_KEY' });
    expect(resolveAiKey('zhipu', 'chat', 'guest')).toEqual({ key: 'zhipu-chat-key', envName: 'ZHIPU_CHAT_API_KEY' });
    expect(resolveAiKey('zhipu', 'vision', 'vip')).toEqual({ key: 'zhipu-vision-key', envName: 'ZHIPU_VISION_API_KEY' });
  });

  it('后台 Key 状态只展示脱敏值，不泄露完整 Key', () => {
    const statuses = getAiKeyStatuses();
    expect(statuses).toHaveLength(6);
    expect(statuses.every((s) => s.configured)).toBe(true);
    for (const status of statuses) {
      expect(status.masked).not.toContain('normal');
      expect(status.masked).not.toContain('vision-vip');
      expect(status.masked).toContain('…');
    }
    const raw = JSON.stringify(statuses);
    expect(raw).not.toContain('ds-chat-normal');
    expect(raw).not.toContain('zhipu-chat-key');
  });
});

describe('ai-policy: 模型目录与权限', () => {
  it('游客只能看到智谱 GLM 免费模型', () => {
    const settings = getAiPolicySettings();
    const chat = listModelsFor('chat', 'guest', settings);
    const vision = listModelsFor('vision', 'guest', settings);
    expect(chat.length).toBeGreaterThan(0);
    expect(vision.length).toBeGreaterThan(0);
    expect(chat.every((m) => m.provider === 'zhipu' && m.free)).toBe(true);
    expect(vision.every((m) => m.provider === 'zhipu' && m.free)).toBe(true);
    // 默认视觉模型取列表首个：glm-4v-flash 更快；实测偏慢的 glm-4.6v-flash 排在最后
    expect(vision[0].model).toBe('glm-4v-flash');
    expect(vision[vision.length - 1].model).toBe('glm-4.6v-flash');
  });

  it('普通用户默认不开放 DeepSeek，后台开启后可选择', () => {
    const settings = getAiPolicySettings();
    expect(listModelsFor('chat', 'normal', settings).some((m) => m.provider === 'deepseek')).toBe(false);
    expect(listModelsFor('vision', 'normal', settings).some((m) => m.provider === 'deepseek')).toBe(false);

    const enabled = saveAiPolicySettings({
      ...settings,
      normal: { ...settings.normal, allowDeepseekChat: true, allowDeepseekVision: true },
    });
    expect(listModelsFor('chat', 'normal', enabled).some((m) => m.provider === 'deepseek')).toBe(true);
    expect(listModelsFor('vision', 'normal', enabled).some((m) => m.provider === 'deepseek')).toBe(true);
  });

  it('充值 / 创始版可选 DeepSeek，接口层拒绝越权模型', () => {
    const settings = getAiPolicySettings();
    expect(listModelsFor('chat', 'vip', settings).filter((m) => m.provider === 'deepseek')).toHaveLength(1);
    const forbidden = resolveAllowedModel('chat', 'guest', settings, { provider: 'deepseek', model: 'deepseek-flash' });
    expect(forbidden).toMatchObject({ ok: false, code: 'MODEL_FORBIDDEN', status: 403 });
    const invalid = resolveAllowedModel('chat', 'vip', settings, { provider: 'zhipu', model: 'not-a-model' });
    expect(invalid).toMatchObject({ ok: false, code: 'MODEL_INVALID', status: 400 });
    const ok = resolveAllowedModel('chat', 'vip', settings, { provider: 'deepseek', model: 'deepseek-flash' });
    expect(ok.ok).toBe(true);
  });

  it('普通用户开启 DeepSeek 后仍受 DeepSeek 单独额度限制', () => {
    saveAiPolicySettings({
      ...DEFAULT_AI_POLICY,
      normal: { ...DEFAULT_AI_POLICY.normal, allowDeepseekChat: true, deepseekChat: 1 },
    });
    const settings = getAiPolicySettings();
    const actor = resolveAiActor(user(), '10.0.0.1');
    const first = reserveAiQuota({ actor, feature: 'chat', provider: 'deepseek', settings });
    expect(first.ok).toBe(true);
    const second = reserveAiQuota({ actor, feature: 'chat', provider: 'deepseek', settings });
    expect(second).toMatchObject({ ok: false, code: 'AI_DEEPSEEK_QUOTA_EXCEEDED', status: 429 });
  });
});

describe('ai-policy: 每日额度', () => {
  it('游客默认截图 3 次 / 对话 10 次，超出返回额度用完，失败回滚可继续使用', () => {
    const settings = getAiPolicySettings();
    const actor = resolveAiActor(null, '203.0.113.9');
    const tickets = [];
    for (let i = 0; i < 3; i += 1) {
      const res = reserveAiQuota({ actor, feature: 'vision', provider: 'zhipu', settings });
      expect(res.ok).toBe(true);
      if (res.ok) tickets.push(res.ticket);
    }
    const fourth = reserveAiQuota({ actor, feature: 'vision', provider: 'zhipu', settings });
    expect(fourth).toMatchObject({ ok: false, code: 'AI_QUOTA_EXCEEDED', status: 429 });
    if (tickets[0]) releaseAiQuota(tickets[0]);
    const afterRelease = reserveAiQuota({ actor, feature: 'vision', provider: 'zhipu', settings });
    expect(afterRelease.ok).toBe(true);
    expect(getQuotaView(actor, 'vision', settings)).toMatchObject({ used: 3, limit: 3, remaining: 0 });
  });

  it('普通用户默认 10 图 / 30 句，DeepSeek 未开启时被拒绝且不扣次数', () => {
    const settings = getAiPolicySettings();
    const actor = resolveAiActor(user(), '203.0.113.10');
    const denied = reserveAiQuota({ actor, feature: 'chat', provider: 'deepseek', settings });
    expect(denied).toMatchObject({ ok: false, code: 'MODEL_FORBIDDEN', status: 403 });
    expect(getQuotaView(actor, 'chat', settings).used).toBe(0);
    for (let i = 0; i < 30; i += 1) {
      expect(reserveAiQuota({ actor, feature: 'chat', provider: 'zhipu', settings }).ok).toBe(true);
    }
    expect(reserveAiQuota({ actor, feature: 'chat', provider: 'zhipu', settings })).toMatchObject({
      ok: false,
      code: 'AI_QUOTA_EXCEEDED',
    });
  });

  it('充值用户有更高额度，并受全站 DeepSeek 兜底上限约束', () => {
    saveAiPolicySettings({ ...DEFAULT_AI_POLICY, globalDeepseek: 1 });
    const settings = getAiPolicySettings();
    const vip = resolveAiActor(user({ tier: 'vip' }), '203.0.113.11');
    expect(getQuotaView(vip, 'vision', settings)).toMatchObject({ limit: 50, deepseekLimit: 20 });
    const first = reserveAiQuota({ actor: vip, feature: 'vision', provider: 'deepseek', settings });
    expect(first.ok).toBe(true);
    const otherVip = resolveAiActor(user({ id: 2, tier: 'vip' }), '203.0.113.12');
    const second = reserveAiQuota({ actor: otherVip, feature: 'vision', provider: 'deepseek', settings });
    expect(second).toMatchObject({ ok: false, code: 'AI_GLOBAL_QUOTA_EXCEEDED', status: 429, fallbackTo: 'zhipu' });
  });

  it('全站上限区分截图识别与 AI 对话，并受跨功能总上限约束', () => {
    saveAiPolicySettings({
      ...DEFAULT_AI_POLICY,
      globalDeepseekVision: 1,
      globalDeepseekChat: 2,
      globalDeepseek: 10,
    });
    const settings = getAiPolicySettings();
    expect(settings).toMatchObject({ globalDeepseekVision: 1, globalDeepseekChat: 2, globalDeepseek: 10 });
    const vip = resolveAiActor(user({ tier: 'vip' }), '203.0.113.21');

    // 截图识别：用完 1 次后触发降级标记，但不影响 AI 对话
    expect(reserveAiQuota({ actor: vip, feature: 'vision', provider: 'deepseek', settings }).ok).toBe(true);
    expect(reserveAiQuota({ actor: vip, feature: 'vision', provider: 'deepseek', settings })).toMatchObject({
      ok: false,
      code: 'AI_GLOBAL_QUOTA_EXCEEDED',
      fallbackTo: 'zhipu',
    });
    expect(reserveAiQuota({ actor: vip, feature: 'chat', provider: 'deepseek', settings }).ok).toBe(true);

    // 总上限：跨功能合计达到后，即使分功能未满也触发降级
    saveAiPolicySettings({ ...settings, globalDeepseekVision: 5, globalDeepseekChat: 5, globalDeepseek: 2 });
    const lean = getAiPolicySettings();
    const other = resolveAiActor(user({ id: 2, tier: 'vip' }), '203.0.113.22');
    // 当前已用 2（1 识别 + 1 对话），总上限 2 已满
    expect(reserveAiQuota({ actor: other, feature: 'vision', provider: 'deepseek', settings: lean })).toMatchObject({
      ok: false,
      code: 'AI_GLOBAL_QUOTA_EXCEEDED',
      fallbackTo: 'zhipu',
    });
    expect(reserveAiQuota({ actor: other, feature: 'chat', provider: 'deepseek', settings: lean })).toMatchObject({
      ok: false,
      code: 'AI_GLOBAL_QUOTA_EXCEEDED',
      fallbackTo: 'zhipu',
    });
  });

  it('自动回退到其他提供方时把计数从原提供方移到实际提供方', () => {
    const settings = getAiPolicySettings();
    const actor = resolveAiActor(user({ tier: 'vip' }), '203.0.113.13');
    const res = reserveAiQuota({ actor, feature: 'chat', provider: 'deepseek', settings });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    switchAiQuotaProvider(res.ticket, 'zhipu');
    const quota = getQuotaView(actor, 'chat', settings);
    expect(quota).toMatchObject({ used: 1, deepseekUsed: 0 });
  });

  it('按北京时间自然日计算日期', () => {
    expect(aiUsageDay(new Date('2026-12-31T15:59:59Z'))).toBe('2026-12-31');
    expect(aiUsageDay(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
  });

  it('后台额度设置规整并对非法值兜底', () => {
    const normalized = normalizeAiPolicy({
      guest: { vision: -5, chat: 'abc' },
      normal: { vision: 12.9, allowDeepseekChat: 'yes' },
      globalDeepseek: 999999,
    });
    expect(normalized.guest.vision).toBe(0);
    expect(normalized.guest.chat).toBe(DEFAULT_AI_POLICY.guest.chat);
    expect(normalized.normal.vision).toBe(12);
    expect(normalized.normal.allowDeepseekChat).toBe(false);
    expect(normalized.globalDeepseek).toBe(100_000);
    expect(normalized.globalDeepseekVision).toBe(100_000);
    expect(normalized.globalDeepseekChat).toBe(100_000);
  });
});
