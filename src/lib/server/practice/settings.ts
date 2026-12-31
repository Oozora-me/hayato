import { getDb, getSetting, setSetting } from '@/lib/server/db';
import { DEFAULT_ENGINE_CONFIG, mergeEngineConfig, type EngineConfig } from '@hayato/bridge-engine';
import { getEngineConfigSetting, getPracticeAccess, savePracticeAccess, type PracticeAccess } from './access';

export interface AdminPracticeSettings {
  access: PracticeAccess;
  requireLogin: boolean;
  whitelistUsers: Array<{ id: number; username: string; displayName: string }>;
  engineConfig: Partial<EngineConfig> | null;
  defaultEngineConfig: EngineConfig;
  llmEnabled: boolean;
}

export function getAdminPracticeSettings(): AdminPracticeSettings {
  const access = getPracticeAccess();
  const db = getDb();
  const whitelistUsers = access.userIds.length > 0
    ? (db.prepare(`SELECT id, username, display_name AS displayName FROM users WHERE id IN (${access.userIds.map(() => '?').join(',')})`).all(...access.userIds) as Array<{ id: number; username: string; displayName: string }>)
    : [];
  return {
    access,
    requireLogin: access.requireLogin,
    whitelistUsers,
    engineConfig: getEngineConfigSetting() as Partial<EngineConfig> | null,
    defaultEngineConfig: DEFAULT_ENGINE_CONFIG,
    llmEnabled: getSetting('practice_llm_enabled') === '1',
  };
}

const ENGINE_SECTIONS = ['softWeights', 'fastPath', 'arbitration'] as const;

function validateEngineConfig(raw: unknown): Partial<EngineConfig> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('engineConfig 必须是对象');
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ENGINE_SECTIONS.includes(key as (typeof ENGINE_SECTIONS)[number])) throw new Error(`未知引擎参数分组：${key}`);
  }
  const merged = mergeEngineConfig(DEFAULT_ENGINE_CONFIG, obj as Partial<EngineConfig>);
  const checkNumbers = (section: 'softWeights' | 'fastPath' | 'arbitration') => {
    const input = (obj[section] ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(input)) {
      if (!(k in merged[section])) throw new Error(`未知引擎参数：${section}.${k}`);
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`参数 ${section}.${k} 必须是数字`);
    }
  };
  checkNumbers('softWeights');
  checkNumbers('fastPath');
  checkNumbers('arbitration');
  return obj as Partial<EngineConfig>;
}

export interface UpdateSettingsInput {
  requireLogin?: boolean;
  access?: { allow?: string; userIds?: number[] };
  engineConfig?: unknown;
  resetEngineConfig?: boolean;
  llmEnabled?: boolean;
}

export function updateAdminPracticeSettings(input: UpdateSettingsInput): AdminPracticeSettings {
  const db = getDb();
  const current = getPracticeAccess();
  let nextAccess: PracticeAccess = { ...current, userIds: [...current.userIds] };

  if (input.requireLogin !== undefined) {
    if (typeof input.requireLogin !== 'boolean') throw new Error('requireLogin 必须是布尔值');
    nextAccess.requireLogin = input.requireLogin;
  }
  if (input.access) {
    if (input.access.allow !== undefined) {
      if (input.access.allow !== 'admins' && input.access.allow !== 'whitelist' && input.access.allow !== 'all') throw new Error('allow 必须是 admins/whitelist/all');
      nextAccess.allow = input.access.allow;
    }
    if (input.access.userIds !== undefined) {
      if (!Array.isArray(input.access.userIds) || input.access.userIds.some((n) => !Number.isInteger(n))) throw new Error('userIds 必须是整数数组');
      const unique = [...new Set(input.access.userIds)];
      for (const id of unique) {
        const exists = db.prepare('SELECT 1 AS ok FROM users WHERE id = ?').get(id);
        if (!exists) throw new Error(`用户不存在：${id}`);
      }
      nextAccess.userIds = unique;
    }
  }
  if (nextAccess.allow === 'whitelist' && input.access?.userIds === undefined && nextAccess.userIds.length === 0 && input.access?.userIds === undefined) {
    // 允许切换到空名单（即仅管理员可用），不报错
  }
  savePracticeAccess(nextAccess);

  if (input.engineConfig !== undefined) {
    const validated = validateEngineConfig(input.engineConfig);
    setSetting('practice_engine_config', JSON.stringify(validated));
  }
  if (input.resetEngineConfig) setSetting('practice_engine_config', '');
  if (input.llmEnabled !== undefined) {
    if (typeof input.llmEnabled !== 'boolean') throw new Error('llmEnabled 必须是布尔值');
    setSetting('practice_llm_enabled', input.llmEnabled ? '1' : '0');
  }
  return getAdminPracticeSettings();
}
