import { createHash } from 'node:crypto';
import { getDb, getSetting, setSetting, withTransaction } from './db';
import {
  AI_MODELS,
  providerRuntime,
  resolveAiKey,
  type AiAccessTier,
  type AiFeature,
  type AiProviderId,
} from './ai';
import type { SessionUser } from './users';

/* ------------------------------- 模型目录 ------------------------------- */

export interface AiModelOption {
  /** 前端选择值：provider:model */
  id: string;
  provider: AiProviderId;
  providerLabel: string;
  /** 展示名，例如 GLM-4.7-Flash */
  label: string;
  /** 传给模型接口的模型 ID */
  model: string;
  free: boolean;
  configured: boolean;
}

export function listModelsFor(feature: AiFeature, tier: AiAccessTier, settings: AiPolicySettings): AiModelOption[] {
  return AI_MODELS.filter((model) => model.features.includes(feature))
    .filter((model) => model.provider === 'zhipu' || canUseDeepseek(tier, feature, settings))
    .map((model) => ({
      id: `${model.provider}:${model.id}`,
      provider: model.provider,
      providerLabel: model.providerLabel,
      label: model.label,
      model: model.id,
      free: model.free,
      configured: Boolean(providerRuntime(model.provider, { feature, tier, model: model.id })),
    }));
}

export type ModelResolution =
  | { ok: true; option: AiModelOption }
  | { ok: false; code: 'MODEL_FORBIDDEN' | 'MODEL_INVALID' | 'NO_AI_CONFIG'; message: string; status: number };

/** 校验请求的模型是否在当前访问者权限内，并挑选一个已配置的可选模型 */
export function resolveAllowedModel(
  feature: AiFeature,
  tier: AiAccessTier,
  settings: AiPolicySettings,
  requested: { provider?: string; model?: string } = {},
): ModelResolution {
  const allowed = listModelsFor(feature, tier, settings);
  const provider = requested.provider?.trim();
  const model = requested.model?.trim();
  let candidates = allowed;
  if (provider) candidates = candidates.filter((m) => m.provider === provider);
  if (model) candidates = candidates.filter((m) => m.model === model);

  if (candidates.length === 0) {
    if (provider && provider !== 'zhipu' && provider !== 'deepseek') {
      return { ok: false, code: 'MODEL_INVALID', message: '不支持的 AI 提供方', status: 400 };
    }
    const known = AI_MODELS.find((m) => m.features.includes(feature) && (!model || m.id === model) && (!provider || m.provider === provider));
    if (!known && (model || provider)) {
      return { ok: false, code: 'MODEL_INVALID', message: '该模型不存在或暂不支持此功能', status: 400 };
    }
    if (tier === 'guest') {
      return {
        ok: false,
        code: 'MODEL_FORBIDDEN',
        message: '游客仅可使用智谱 GLM 免费模型；登录并升级为充值 / 创始版后可使用 DeepSeek 等更多模型。',
        status: 403,
      };
    }
    return {
      ok: false,
      code: 'MODEL_FORBIDDEN',
      message:
        tier === 'normal'
          ? '当前普通用户等级未开放 DeepSeek，可联系管理员开启或升级为充值 / 创始版用户。'
          : '当前账号暂不可使用所选模型。',
      status: 403,
    };
  }

  if (!provider && !model) {
    const configured = candidates.find((m) => m.configured);
    if (!configured) {
      return { ok: false, code: 'NO_AI_CONFIG', message: '服务端尚未配置可用的 AI API Key，请联系站点管理员。', status: 400 };
    }
    return { ok: true, option: configured };
  }

  const chosen = candidates.find((m) => m.configured) ?? candidates[0]!;
  if (!chosen.configured) {
    return {
      ok: false,
      code: 'NO_AI_CONFIG',
      message: `服务端尚未配置 ${chosen.providerLabel}（${chosen.label}）的 API Key，请联系站点管理员。`,
      status: 400,
    };
  }
  return { ok: true, option: chosen };
}

/* ------------------------------- 额度设置 ------------------------------- */

export interface AiPolicySettings {
  /** 游客（未登录，按 IP 哈希计数） */
  guest: { vision: number; chat: number };
  /** 普通注册用户 */
  normal: {
    vision: number;
    chat: number;
    allowDeepseekVision: boolean;
    allowDeepseekChat: boolean;
    deepseekVision: number;
    deepseekChat: number;
  };
  /** 充值打赏 / 创始版 / 管理员 */
  vip: { vision: number; chat: number; deepseekVision: number; deepseekChat: number };
  /** 全站 DeepSeek 每日分功能调用上限（截图识别 / AI 对话分别计数，防额度被刷干） */
  globalDeepseekVision: number;
  globalDeepseekChat: number;
  /** 全站 DeepSeek 每日总调用上限（跨截图识别与 AI 对话合计） */
  globalDeepseek: number;
}

export const AI_POLICY_SETTING_KEY = 'ai_policy';

export const DEFAULT_AI_POLICY: AiPolicySettings = {
  guest: { vision: 3, chat: 10 },
  normal: {
    vision: 10,
    chat: 30,
    allowDeepseekVision: false,
    allowDeepseekChat: false,
    deepseekVision: 3,
    deepseekChat: 10,
  },
  vip: { vision: 50, chat: 150, deepseekVision: 20, deepseekChat: 60 },
  globalDeepseekVision: 30,
  globalDeepseekChat: 70,
  globalDeepseek: 100,
};

function quotaNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100_000, Math.max(0, Math.floor(n)));
}

function boolValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/** 将任意输入规整为合法的额度设置，缺失字段按默认值补齐 */
export function normalizeAiPolicy(input: unknown): AiPolicySettings {
  const root = asRecord(input);
  const guest = asRecord(root.guest);
  const normal = asRecord(root.normal);
  const vip = asRecord(root.vip);
  const d = DEFAULT_AI_POLICY;
  // 旧配置只有 globalDeepseek 时，分功能上限按旧总上限补齐，避免升级后行为突然收紧
  const legacyTotal = root.globalDeepseek !== undefined ? quotaNumber(root.globalDeepseek, d.globalDeepseek) : undefined;
  return {
    guest: {
      vision: quotaNumber(guest.vision, d.guest.vision),
      chat: quotaNumber(guest.chat, d.guest.chat),
    },
    normal: {
      vision: quotaNumber(normal.vision, d.normal.vision),
      chat: quotaNumber(normal.chat, d.normal.chat),
      allowDeepseekVision: boolValue(normal.allowDeepseekVision, d.normal.allowDeepseekVision),
      allowDeepseekChat: boolValue(normal.allowDeepseekChat, d.normal.allowDeepseekChat),
      deepseekVision: quotaNumber(normal.deepseekVision, d.normal.deepseekVision),
      deepseekChat: quotaNumber(normal.deepseekChat, d.normal.deepseekChat),
    },
    vip: {
      vision: quotaNumber(vip.vision, d.vip.vision),
      chat: quotaNumber(vip.chat, d.vip.chat),
      deepseekVision: quotaNumber(vip.deepseekVision, d.vip.deepseekVision),
      deepseekChat: quotaNumber(vip.deepseekChat, d.vip.deepseekChat),
    },
    globalDeepseekVision: quotaNumber(root.globalDeepseekVision, legacyTotal ?? d.globalDeepseekVision),
    globalDeepseekChat: quotaNumber(root.globalDeepseekChat, legacyTotal ?? d.globalDeepseekChat),
    globalDeepseek: legacyTotal ?? d.globalDeepseek,
  };
}

export function getAiPolicySettings(): AiPolicySettings {
  const raw = getSetting(AI_POLICY_SETTING_KEY);
  if (!raw) return normalizeAiPolicy(DEFAULT_AI_POLICY);
  try {
    return normalizeAiPolicy(JSON.parse(raw));
  } catch {
    return normalizeAiPolicy(DEFAULT_AI_POLICY);
  }
}

export function saveAiPolicySettings(patch: unknown): AiPolicySettings {
  const next = normalizeAiPolicy(patch);
  setSetting(AI_POLICY_SETTING_KEY, JSON.stringify(next));
  return next;
}

/* ------------------------------- 等级映射 ------------------------------- */

export function aiTierForUser(user: Pick<SessionUser, 'tier' | 'isFounder' | 'role'> | null): AiAccessTier {
  if (!user) return 'guest';
  if (user.role === 'admin' || user.isFounder || user.tier === 'vip') return 'vip';
  return 'normal';
}

export function aiTierLabel(tier: AiAccessTier): string {
  if (tier === 'vip') return '充值 / 创始版';
  if (tier === 'normal') return '普通用户';
  return '游客';
}

export function canUseDeepseek(tier: AiAccessTier, feature: AiFeature, settings: AiPolicySettings): boolean {
  if (tier === 'vip') return true;
  if (tier === 'normal') return feature === 'vision' ? settings.normal.allowDeepseekVision : settings.normal.allowDeepseekChat;
  return false;
}

/* ------------------------------- 访问者与范围 ------------------------------- */

export interface AiActor {
  tier: AiAccessTier;
  userId: number | null;
  /** 仅游客使用：IP 哈希，避免明文存储 IP */
  guestKey: string | null;
}

export function hashClientIp(ip: string): string {
  return createHash('sha256').update(`hayato-ai:${ip.trim() || 'unknown'}`).digest('hex').slice(0, 16);
}

export function resolveAiActor(user: SessionUser | null, ip: string): AiActor {
  const tier = aiTierForUser(user);
  return {
    tier,
    userId: user?.id ?? null,
    guestKey: tier === 'guest' ? hashClientIp(ip) : null,
  };
}

function scopeOf(actor: AiActor): { scope: 'user' | 'guest'; scopeKey: string } {
  if (actor.tier === 'guest' || actor.userId === null) {
    return { scope: 'guest', scopeKey: actor.guestKey ?? hashClientIp('unknown') };
  }
  return { scope: 'user', scopeKey: String(actor.userId) };
}

/* ------------------------------- 自然日与计数 ------------------------------- */

/** 按北京时间（Asia/Shanghai）计算自然日 YYYY-MM-DD */
export function aiUsageDay(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

function featureLabel(feature: AiFeature): string {
  return feature === 'vision' ? '截图识别' : 'AI 对话';
}

function baseLimitFor(settings: AiPolicySettings, tier: AiAccessTier, feature: AiFeature): number {
  if (tier === 'guest') return feature === 'vision' ? settings.guest.vision : settings.guest.chat;
  if (tier === 'normal') return feature === 'vision' ? settings.normal.vision : settings.normal.chat;
  return feature === 'vision' ? settings.vip.vision : settings.vip.chat;
}

function deepseekLimitFor(settings: AiPolicySettings, tier: AiAccessTier, feature: AiFeature): number {
  if (tier === 'vip') return feature === 'vision' ? settings.vip.deepseekVision : settings.vip.deepseekChat;
  if (tier === 'normal') {
    if (feature === 'vision') return settings.normal.allowDeepseekVision ? settings.normal.deepseekVision : 0;
    return settings.normal.allowDeepseekChat ? settings.normal.deepseekChat : 0;
  }
  return 0;
}

type Db = ReturnType<typeof getDb>;

function readUsage(db: Db, day: string, scope: string, scopeKey: string, feature: AiFeature): { total: number; deepseek: number } {
  const rows = db
    .prepare('SELECT provider, count FROM ai_usage WHERE day = ? AND scope = ? AND scope_key = ? AND feature = ?')
    .all(day, scope, scopeKey, feature) as unknown as { provider: string; count: number }[];
  let total = 0;
  let deepseek = 0;
  for (const row of rows) {
    const n = Number(row.count) || 0;
    total += n;
    if (row.provider === 'deepseek') deepseek += n;
  }
  return { total, deepseek };
}

function readGlobalDeepseek(db: Db, day: string, feature?: AiFeature): number {
  const row = feature
    ? (db
        .prepare("SELECT COALESCE(SUM(count), 0) AS n FROM ai_usage WHERE day = ? AND scope = 'global' AND provider = 'deepseek' AND feature = ?")
        .get(day, feature) as { n: number } | undefined)
    : (db
        .prepare("SELECT COALESCE(SUM(count), 0) AS n FROM ai_usage WHERE day = ? AND scope = 'global' AND provider = 'deepseek'")
        .get(day) as { n: number } | undefined);
  return Number(row?.n ?? 0);
}

function globalDeepseekLimitFor(settings: AiPolicySettings, feature: AiFeature): number {
  return feature === 'vision' ? settings.globalDeepseekVision : settings.globalDeepseekChat;
}

function upsertUsage(tx: Db, day: string, scope: string, scopeKey: string, feature: AiFeature, provider: AiProviderId, delta: number): void {
  tx.prepare(
    `INSERT INTO ai_usage (day, scope, scope_key, feature, provider, count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(day, scope, scope_key, feature, provider)
     DO UPDATE SET count = count + excluded.count, updated_at = datetime('now')`,
  ).run(day, scope, scopeKey, feature, provider, delta);
}

function decrementUsage(tx: Db, day: string, scope: string, scopeKey: string, feature: AiFeature, provider: AiProviderId, delta = 1): void {
  tx.prepare(
    `UPDATE ai_usage SET count = MAX(count - ?, 0), updated_at = datetime('now')
     WHERE day = ? AND scope = ? AND scope_key = ? AND feature = ? AND provider = ?`,
  ).run(delta, day, scope, scopeKey, feature, provider);
  tx.prepare(
    `DELETE FROM ai_usage WHERE day = ? AND scope = ? AND scope_key = ? AND feature = ? AND provider = ? AND count <= 0`,
  ).run(day, scope, scopeKey, feature, provider);
}

/* ------------------------------- 额度查询 ------------------------------- */

export interface AiQuotaView {
  feature: AiFeature;
  tier: AiAccessTier;
  used: number;
  limit: number;
  remaining: number;
  deepseekEnabled: boolean;
  deepseekUsed: number;
  deepseekLimit: number;
  deepseekRemaining: number;
  globalDeepseekUsed: number;
  globalDeepseekLimit: number;
}

export function getQuotaView(actor: AiActor, feature: AiFeature, settings: AiPolicySettings = getAiPolicySettings()): AiQuotaView {
  const day = aiUsageDay();
  const { scope, scopeKey } = scopeOf(actor);
  const db = getDb();
  const { total, deepseek } = readUsage(db, day, scope, scopeKey, feature);
  const limit = baseLimitFor(settings, actor.tier, feature);
  const deepseekLimit = deepseekLimitFor(settings, actor.tier, feature);
  const globalUsed = readGlobalDeepseek(db, day);
  return {
    feature,
    tier: actor.tier,
    used: total,
    limit,
    remaining: Math.max(0, limit - total),
    deepseekEnabled: actor.tier === 'vip' || deepseekLimit > 0,
    deepseekUsed: deepseek,
    deepseekLimit,
    deepseekRemaining: Math.max(0, deepseekLimit - deepseek),
    globalDeepseekUsed: globalUsed,
    globalDeepseekLimit: settings.globalDeepseek,
  };
}

/* ------------------------------- 配额预占/回滚 ------------------------------- */

export interface QuotaTicket {
  day: string;
  scope: 'user' | 'guest';
  scopeKey: string;
  feature: AiFeature;
  provider: AiProviderId;
  tier: AiAccessTier;
}

export type QuotaReserveResult =
  | { ok: true; ticket: QuotaTicket; quota: AiQuotaView }
  | { ok: false; code: string; message: string; status: number; fallbackTo?: 'zhipu' };

/**
 * 调用模型前预占一次额度（同步写库，避免并发超发）；
 * 模型调用失败时调用 releaseAiQuota 归还，实际成功时保留。
 */
export function reserveAiQuota(input: {
  actor: AiActor;
  feature: AiFeature;
  provider: AiProviderId;
  settings?: AiPolicySettings;
}): QuotaReserveResult {
  const settings = input.settings ?? getAiPolicySettings();
  const { actor, feature, provider } = input;
  const day = aiUsageDay();
  const { scope, scopeKey } = scopeOf(actor);

  return withTransaction((tx) => {
    const { total, deepseek } = readUsage(tx, day, scope, scopeKey, feature);
    const limit = baseLimitFor(settings, actor.tier, feature);
    if (total >= limit) {
      return {
        ok: false as const,
        code: 'AI_QUOTA_EXCEEDED',
        status: 429,
        message: `今日${featureLabel(feature)}次数已用完（${limit} 次/天，每日北京时间 0 点重置）。充值 / 打赏或成为创始版用户可获得更高额度。`,
      };
    }
    if (provider === 'deepseek') {
      if (!canUseDeepseek(actor.tier, feature, settings)) {
        return {
          ok: false as const,
          code: 'MODEL_FORBIDDEN',
          status: 403,
          message: '当前账号等级暂未开放 DeepSeek 模型，请改用智谱 GLM 免费模型。',
        };
      }
      const dsLimit = deepseekLimitFor(settings, actor.tier, feature);
      if (dsLimit <= 0) {
        return {
          ok: false as const,
          code: 'MODEL_FORBIDDEN',
          status: 403,
          message: '当前账号等级暂未开放 DeepSeek 模型，请改用智谱 GLM 免费模型。',
        };
      }
      if (deepseek >= dsLimit) {
        return {
          ok: false as const,
          code: 'AI_DEEPSEEK_QUOTA_EXCEEDED',
          status: 429,
          message: `今日 DeepSeek ${featureLabel(feature)}额度已用完（${dsLimit} 次/天），请改用智谱 GLM 模型或明天再试。`,
        };
      }
      const featureGlobalLimit = globalDeepseekLimitFor(settings, feature);
      const featureGlobalUsed = readGlobalDeepseek(tx, day, feature);
      if (featureGlobalUsed >= featureGlobalLimit) {
        return {
          ok: false as const,
          code: 'AI_GLOBAL_QUOTA_EXCEEDED',
          status: 429,
          message: `今日全站 DeepSeek ${featureLabel(feature)}调用已达上限（${featureGlobalLimit} 次/天），已统一降级到智谱 GLM。`,
          fallbackTo: 'zhipu' as const,
        };
      }
      const globalUsed = readGlobalDeepseek(tx, day);
      if (globalUsed >= settings.globalDeepseek) {
        return {
          ok: false as const,
          code: 'AI_GLOBAL_QUOTA_EXCEEDED',
          status: 429,
          message: `今日全站 DeepSeek 调用总上限已用完（${settings.globalDeepseek} 次/天），已统一降级到智谱 GLM。`,
          fallbackTo: 'zhipu' as const,
        };
      }
    }

    upsertUsage(tx, day, scope, scopeKey, feature, provider, 1);
    if (provider === 'deepseek') upsertUsage(tx, day, 'global', 'all', feature, 'deepseek', 1);

    const ticket: QuotaTicket = { day, scope, scopeKey, feature, provider, tier: actor.tier };
    const quota = getQuotaView(actor, feature, settings);
    return { ok: true as const, ticket, quota };
  });
}

/** 模型调用失败时归还预占的额度 */
export function releaseAiQuota(ticket: QuotaTicket): void {
  try {
    withTransaction((tx) => {
      decrementUsage(tx, ticket.day, ticket.scope, ticket.scopeKey, ticket.feature, ticket.provider, 1);
      if (ticket.provider === 'deepseek') decrementUsage(tx, ticket.day, 'global', 'all', ticket.feature, 'deepseek', 1);
    });
  } catch (error) {
    console.warn('[ai] 归还额度失败', error instanceof Error ? error.message : error);
  }
}

/** 自动回退到另一个提供方后，把本次计数从原提供方移到实际提供方 */
export function switchAiQuotaProvider(ticket: QuotaTicket, toProvider: AiProviderId): void {
  if (ticket.provider === toProvider) return;
  try {
    withTransaction((tx) => {
      decrementUsage(tx, ticket.day, ticket.scope, ticket.scopeKey, ticket.feature, ticket.provider, 1);
      upsertUsage(tx, ticket.day, ticket.scope, ticket.scopeKey, ticket.feature, toProvider, 1);
      if (ticket.provider === 'deepseek') decrementUsage(tx, ticket.day, 'global', 'all', ticket.feature, 'deepseek', 1);
      if (toProvider === 'deepseek') upsertUsage(tx, ticket.day, 'global', 'all', ticket.feature, 'deepseek', 1);
    });
  } catch (error) {
    console.warn('[ai] 切换提供方计数失败', error instanceof Error ? error.message : error);
  }
}

/* ------------------------------- 后台观测：Key 状态与今日用量 ------------------------------- */

export function maskSecret(value: string): string {
  const v = value.trim();
  if (!v) return '';
  if (v.length <= 8) return '••••••••';
  return `${v.slice(0, 5)}…${v.slice(-4)}`;
}

export interface AiKeyStatusRow {
  envVar: string;
  label: string;
  provider: AiProviderId;
  feature: AiFeature;
  tier: 'all' | 'normal' | 'vip';
  configured: boolean;
  /** 实际生效的环境变量名（可能来自兜底变量） */
  activeEnv: string | null;
  masked: string;
  fallback: boolean;
}

interface KeySpec {
  envVar: string;
  label: string;
  provider: AiProviderId;
  feature: AiFeature;
  tier: 'all' | 'normal' | 'vip';
  /** 该变量用于解析时刻的等级（all 用 normal 代表） */
  resolveTier: AiAccessTier;
}

const KEY_SPECS: KeySpec[] = [
  { envVar: 'ZHIPU_VISION_API_KEY', label: '智谱 GLM · 截图识别', provider: 'zhipu', feature: 'vision', tier: 'all', resolveTier: 'normal' },
  { envVar: 'ZHIPU_CHAT_API_KEY', label: '智谱 GLM · AI 对话', provider: 'zhipu', feature: 'chat', tier: 'all', resolveTier: 'normal' },
  { envVar: 'DEEPSEEK_VISION_NORMAL_API_KEY', label: 'DeepSeek · 截图识别（普通用户）', provider: 'deepseek', feature: 'vision', tier: 'normal', resolveTier: 'normal' },
  { envVar: 'DEEPSEEK_VISION_VIP_API_KEY', label: 'DeepSeek · 截图识别（充值 / 创始版）', provider: 'deepseek', feature: 'vision', tier: 'vip', resolveTier: 'vip' },
  { envVar: 'DEEPSEEK_CHAT_NORMAL_API_KEY', label: 'DeepSeek · AI 对话（普通用户）', provider: 'deepseek', feature: 'chat', tier: 'normal', resolveTier: 'normal' },
  { envVar: 'DEEPSEEK_CHAT_VIP_API_KEY', label: 'DeepSeek · AI 对话（充值 / 创始版）', provider: 'deepseek', feature: 'chat', tier: 'vip', resolveTier: 'vip' },
];

/** 后台展示各 Key 的配置状态与脱敏值（绝不返回完整 Key） */
export function getAiKeyStatuses(): AiKeyStatusRow[] {
  return KEY_SPECS.map((spec) => {
    const active = resolveAiKey(spec.provider, spec.feature, spec.resolveTier);
    const fallback = Boolean(active && active.envName !== spec.envVar);
    return {
      envVar: spec.envVar,
      label: spec.label,
      provider: spec.provider,
      feature: spec.feature,
      tier: spec.tier,
      configured: Boolean(active),
      activeEnv: active?.envName ?? null,
      masked: active ? maskSecret(active.key) : '',
      fallback,
    };
  });
}

export interface AiUsageSummary {
  day: string;
  chatTotal: number;
  visionTotal: number;
  zhipuChat: number;
  zhipuVision: number;
  deepseekChat: number;
  deepseekVision: number;
  globalDeepseekUsed: number;
  globalDeepseekLimit: number;
  globalDeepseekVisionUsed: number;
  globalDeepseekVisionLimit: number;
  globalDeepseekChatUsed: number;
  globalDeepseekChatLimit: number;
}

export function getTodayUsageSummary(settings: AiPolicySettings = getAiPolicySettings()): AiUsageSummary {
  const day = aiUsageDay();
  const db = getDb();
  const rows = db
    .prepare("SELECT feature, provider, SUM(count) AS n FROM ai_usage WHERE day = ? AND scope IN ('user', 'guest') GROUP BY feature, provider")
    .all(day) as unknown as { feature: string; provider: string; n: number }[];
  const summary: AiUsageSummary = {
    day,
    chatTotal: 0,
    visionTotal: 0,
    zhipuChat: 0,
    zhipuVision: 0,
    deepseekChat: 0,
    deepseekVision: 0,
    globalDeepseekUsed: readGlobalDeepseek(db, day),
    globalDeepseekLimit: settings.globalDeepseek,
    globalDeepseekVisionUsed: readGlobalDeepseek(db, day, 'vision'),
    globalDeepseekVisionLimit: settings.globalDeepseekVision,
    globalDeepseekChatUsed: readGlobalDeepseek(db, day, 'chat'),
    globalDeepseekChatLimit: settings.globalDeepseekChat,
  };
  for (const row of rows) {
    const n = Number(row.n) || 0;
    if (row.feature === 'vision') {
      summary.visionTotal += n;
      if (row.provider === 'deepseek') summary.deepseekVision += n;
      else summary.zhipuVision += n;
    } else {
      summary.chatTotal += n;
      if (row.provider === 'deepseek') summary.deepseekChat += n;
      else summary.zhipuChat += n;
    }
  }
  return summary;
}

export interface AiUsageRow {
  scope: 'user' | 'guest';
  scopeKey: string;
  label: string;
  feature: AiFeature;
  provider: AiProviderId;
  count: number;
}

export function listTodayUsage(limit = 30): AiUsageRow[] {
  const day = aiUsageDay();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT scope, scope_key, feature, provider, count
       FROM ai_usage
       WHERE day = ? AND scope IN ('user', 'guest')
       ORDER BY count DESC
       LIMIT ?`,
    )
    .all(day, Math.max(1, Math.min(200, limit))) as unknown as {
    scope: 'user' | 'guest';
    scope_key: string;
    feature: string;
    provider: string;
    count: number;
  }[];
  const userIds = [...new Set(rows.filter((r) => r.scope === 'user').map((r) => Number(r.scope_key)).filter((n) => Number.isFinite(n) && n > 0))];
  const nameById = new Map<number, string>();
  if (userIds.length > 0) {
    const placeholders = userIds.map(() => '?').join(', ');
    const users = db
      .prepare(`SELECT id, username, display_name FROM users WHERE id IN (${placeholders})`)
      .all(...userIds) as unknown as { id: number; username: string; display_name: string }[];
    for (const u of users) nameById.set(Number(u.id), u.display_name || u.username);
  }
  return rows.map((r) => {
    const scope = r.scope === 'user' ? 'user' : 'guest';
    const label =
      scope === 'user' ? nameById.get(Number(r.scope_key)) || `用户#${r.scope_key}` : `游客 ${r.scope_key.slice(0, 6)}…`;
    return {
      scope,
      scopeKey: r.scope_key,
      label,
      feature: r.feature === 'vision' ? 'vision' : 'chat',
      provider: r.provider === 'deepseek' ? 'deepseek' : 'zhipu',
      count: Number(r.count) || 0,
    };
  });
}
