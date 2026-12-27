'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, KeyRound, LoaderCircle, RefreshCw, Save, ShieldCheck, TriangleAlert } from 'lucide-react';

interface AiPolicySettings {
  guest: { vision: number; chat: number };
  normal: {
    vision: number;
    chat: number;
    allowDeepseekVision: boolean;
    allowDeepseekChat: boolean;
    deepseekVision: number;
    deepseekChat: number;
  };
  vip: { vision: number; chat: number; deepseekVision: number; deepseekChat: number };
  globalDeepseekVision: number;
  globalDeepseekChat: number;
  globalDeepseek: number;
}

interface AiKeyStatusRow {
  envVar: string;
  label: string;
  provider: 'zhipu' | 'deepseek';
  feature: 'chat' | 'vision';
  tier: 'all' | 'normal' | 'vip';
  configured: boolean;
  activeEnv: string | null;
  masked: string;
  fallback: boolean;
}

interface AiModelDef {
  id: string;
  provider: 'zhipu' | 'deepseek';
  providerLabel: string;
  label: string;
  features: ('chat' | 'vision')[];
  free: boolean;
}

interface AiUsageSummary {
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

interface AiUsageRow {
  scope: 'user' | 'guest';
  scopeKey: string;
  label: string;
  feature: 'chat' | 'vision';
  provider: 'zhipu' | 'deepseek';
  count: number;
}

interface AdminAiPayload {
  ok: boolean;
  settings: AiPolicySettings;
  defaults: AiPolicySettings;
  models: AiModelDef[];
  keyStatuses: AiKeyStatusRow[];
  usage: { summary: AiUsageSummary; rows: AiUsageRow[] };
  error?: string;
}

function cloneSettings(s: AiPolicySettings): AiPolicySettings {
  return {
    guest: { ...s.guest },
    normal: { ...s.normal },
    vip: { ...s.vip },
    globalDeepseekVision: s.globalDeepseekVision,
    globalDeepseekChat: s.globalDeepseekChat,
    globalDeepseek: s.globalDeepseek,
  };
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input
        type="number"
        min={0}
        step={1}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
        }}
        className="input tnum disabled:cursor-not-allowed disabled:opacity-50"
      />
      {hint && <span className="mt-1 block text-[11px] leading-relaxed text-muted">{hint}</span>}
    </label>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface-2/40 px-3 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
      />
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function AdminAi() {
  const [data, setData] = useState<AdminAiPayload | null>(null);
  const [form, setForm] = useState<AiPolicySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyPayload = useCallback((json: AdminAiPayload) => {
    setData(json);
    setForm(cloneSettings(json.settings));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/ai', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as AdminAiPayload;
      if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      applyPayload(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [applyPayload]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(() => {
    if (!data || !form) return false;
    return JSON.stringify(data.settings) !== JSON.stringify(form);
  }, [data, form]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/ai', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: form }),
      });
      const json = (await res.json().catch(() => ({}))) as AdminAiPayload;
      if (!res.ok || !json.ok) throw new Error(json.error ?? `保存失败（HTTP ${res.status}）`);
      applyPayload(json);
      setNotice('额度配置已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const patch = (updater: (prev: AiPolicySettings) => AiPolicySettings) => {
    setForm((prev) => (prev ? updater(prev) : prev));
    setNotice(null);
  };

  const modelGroups = useMemo(() => {
    const groups: { provider: AiModelDef['provider']; providerLabel: string; models: AiModelDef[] }[] = [];
    for (const model of data?.models ?? []) {
      let group = groups.find((g) => g.provider === model.provider);
      if (!group) {
        group = { provider: model.provider, providerLabel: model.providerLabel, models: [] };
        groups.push(group);
      }
      group.models.push(model);
    }
    return groups;
  }, [data]);

  if (loading && !data) {
    return (
      <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
        <LoaderCircle size={15} className="animate-spin-slow" /> 正在读取 AI 配置与今日用量…
      </div>
    );
  }

  if (!data || !form) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">{error ?? '加载失败'}</div>
        <button type="button" onClick={() => void load()} className="btn btn-sm btn-surface">
          <RefreshCw size={13} /> 重试
        </button>
      </div>
    );
  }

  const summary = data.usage.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Bot size={15} className="text-primary" />
          API Key 只保存在服务器环境变量（<code className="font-mono text-[12px]">.env.local</code>）中，这里只展示配置状态与脱敏值。
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
          {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-success">{notice}</div>
      )}

      {/* Key 配置状态 */}
      <section className="card p-4">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <KeyRound size={17} />
          </span>
          <div>
            <h3 className="text-[14px] font-semibold text-ink">API Key 配置状态</h3>
            <p className="text-[11.5px] text-muted">按场景（截图识别 / AI 对话）与用户等级（普通 / 充值·创始版）分配不同 Key；旧变量仅作兜底。</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-[11.5px] text-muted">
                <th className="py-2 pr-3 font-medium">用途</th>
                <th className="py-2 pr-3 font-medium">环境变量</th>
                <th className="py-2 pr-3 font-medium">状态</th>
                <th className="py-2 font-medium">脱敏值</th>
              </tr>
            </thead>
            <tbody>
              {data.keyStatuses.map((k) => (
                <tr key={k.envVar} className="border-b border-line/60 last:border-0">
                  <td className="py-2.5 pr-3 text-ink">{k.label}</td>
                  <td className="py-2.5 pr-3 font-mono text-[11.5px] text-ink-2">{k.envVar}</td>
                  <td className="py-2.5 pr-3">
                    {k.configured ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">
                        <ShieldCheck size={11} /> 已配置
                        {k.fallback && k.activeEnv ? `（来自 ${k.activeEnv}）` : ''}
                      </span>
                    ) : (
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">未配置</span>
                    )}
                  </td>
                  <td className="py-2.5 font-mono text-[11.5px] text-ink-2">{k.configured ? k.masked : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 每日额度 */}
      <section className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-ink">每日额度（按北京时间自然日重置）</h3>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
              普通用户的「总次数」含 GLM 与 DeepSeek；DeepSeek 另受单独上限与全站上限约束。设为 0 表示禁用该档功能。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setForm(cloneSettings(data.defaults));
                setNotice('已填入默认值，点击「保存配置」后生效');
              }}
              className="btn btn-sm btn-ghost"
            >
              恢复默认值
            </button>
            <button type="button" onClick={() => void save()} disabled={saving || !dirty} className="btn btn-sm btn-primary">
              {saving ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Save size={13} />} 保存配置
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface-2/30 p-3.5">
            <div className="text-[13px] font-semibold text-ink">游客（未登录，按 IP 计数）</div>
            <p className="mt-0.5 text-[11.5px] text-muted">只能使用智谱 GLM 免费模型</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <NumberField
                label="截图识别 / 天"
                value={form.guest.vision}
                onChange={(n) => patch((p) => ({ ...p, guest: { ...p.guest, vision: n } }))}
              />
              <NumberField
                label="AI 对话 / 天"
                value={form.guest.chat}
                onChange={(n) => patch((p) => ({ ...p, guest: { ...p.guest, chat: n } }))}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-surface-2/30 p-3.5">
            <div className="text-[13px] font-semibold text-ink">普通注册用户</div>
            <p className="mt-0.5 text-[11.5px] text-muted">总次数含 GLM 与 DeepSeek；DeepSeek 默认不开放，可单独开启并限量</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <NumberField
                label="截图识别 / 天（总）"
                value={form.normal.vision}
                onChange={(n) => patch((p) => ({ ...p, normal: { ...p.normal, vision: n } }))}
              />
              <NumberField
                label="AI 对话 / 天（总）"
                value={form.normal.chat}
                onChange={(n) => patch((p) => ({ ...p, normal: { ...p.normal, chat: n } }))}
              />
            </div>
            <div className="mt-3 grid gap-2">
              <Toggle
                label="向普通用户开放 DeepSeek 截图识别"
                checked={form.normal.allowDeepseekVision}
                onChange={(v) => patch((p) => ({ ...p, normal: { ...p.normal, allowDeepseekVision: v } }))}
              />
              <Toggle
                label="向普通用户开放 DeepSeek AI 对话"
                checked={form.normal.allowDeepseekChat}
                onChange={(v) => patch((p) => ({ ...p, normal: { ...p.normal, allowDeepseekChat: v } }))}
              />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <NumberField
                label="普通用户 DeepSeek 截图识别 / 天"
                value={form.normal.deepseekVision}
                disabled={!form.normal.allowDeepseekVision}
                onChange={(n) => patch((p) => ({ ...p, normal: { ...p.normal, deepseekVision: n } }))}
              />
              <NumberField
                label="普通用户 DeepSeek 对话 / 天"
                value={form.normal.deepseekChat}
                disabled={!form.normal.allowDeepseekChat}
                onChange={(n) => patch((p) => ({ ...p, normal: { ...p.normal, deepseekChat: n } }))}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-surface-2/30 p-3.5">
            <div className="text-[13px] font-semibold text-ink">充值 / 创始版用户（含管理员）</div>
            <p className="mt-0.5 text-[11.5px] text-muted">可使用 GLM 与 DeepSeek；总次数含 DeepSeek 部分</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <NumberField
                label="截图识别 / 天（总）"
                value={form.vip.vision}
                onChange={(n) => patch((p) => ({ ...p, vip: { ...p.vip, vision: n } }))}
              />
              <NumberField
                label="AI 对话 / 天（总）"
                value={form.vip.chat}
                onChange={(n) => patch((p) => ({ ...p, vip: { ...p.vip, chat: n } }))}
              />
              <NumberField
                label="其中 DeepSeek 截图识别 / 天"
                value={form.vip.deepseekVision}
                onChange={(n) => patch((p) => ({ ...p, vip: { ...p.vip, deepseekVision: n } }))}
              />
              <NumberField
                label="其中 DeepSeek 对话 / 天"
                value={form.vip.deepseekChat}
                onChange={(n) => patch((p) => ({ ...p, vip: { ...p.vip, deepseekChat: n } }))}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-surface-2/30 p-3.5" data-ai-global-fallback>
            <div className="text-[13px] font-semibold text-ink">全站兜底（所有用户共享）</div>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
              截图识别与 AI 对话分别设每日上限，同时受一个跨功能总上限约束；任一上限达到后，DeepSeek 请求统一降级到智谱 GLM 继续服务（仍受用户自身总额度约束）。
            </p>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <NumberField
                label="截图识别 / 天"
                value={form.globalDeepseekVision}
                onChange={(n) => patch((p) => ({ ...p, globalDeepseekVision: n }))}
              />
              <NumberField
                label="AI 对话 / 天"
                value={form.globalDeepseekChat}
                onChange={(n) => patch((p) => ({ ...p, globalDeepseekChat: n }))}
              />
              <NumberField
                label="总上限 / 天"
                value={form.globalDeepseek}
                onChange={(n) => patch((p) => ({ ...p, globalDeepseek: n }))}
              />
            </div>
            <div className="mt-3 space-y-1 text-[11.5px] leading-relaxed text-muted">
              <div>
                今日截图识别 DeepSeek：<strong className="tnum text-ink">{summary.globalDeepseekVisionUsed}</strong> /{' '}
                <span className="tnum">{summary.globalDeepseekVisionLimit}</span> 次
              </div>
              <div>
                今日 AI 对话 DeepSeek：<strong className="tnum text-ink">{summary.globalDeepseekChatUsed}</strong> /{' '}
                <span className="tnum">{summary.globalDeepseekChatLimit}</span> 次
              </div>
              <div>
                今日 DeepSeek 总计：<strong className="tnum text-ink">{summary.globalDeepseekUsed}</strong> /{' '}
                <span className="tnum">{summary.globalDeepseekLimit}</span> 次
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 今日用量 */}
      <section className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-ink">今日用量（{summary.day}）</h3>
            <p className="mt-0.5 text-[11.5px] text-muted">按北京时间自然日统计；调用失败会自动归还额度，不计入。</p>
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface-2/40 px-3.5 py-3">
            <div className="text-[11.5px] text-muted">AI 对话</div>
            <div className="mt-1 font-display text-[20px] font-bold text-ink tnum">{summary.chatTotal}</div>
            <div className="mt-0.5 text-[11px] text-muted tnum">
              GLM {summary.zhipuChat} · DeepSeek {summary.deepseekChat}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/40 px-3.5 py-3">
            <div className="text-[11.5px] text-muted">截图识别</div>
            <div className="mt-1 font-display text-[20px] font-bold text-ink tnum">{summary.visionTotal}</div>
            <div className="mt-0.5 text-[11px] text-muted tnum">
              GLM {summary.zhipuVision} · DeepSeek {summary.deepseekVision}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/40 px-3.5 py-3">
            <div className="text-[11.5px] text-muted">全站 DeepSeek 总计</div>
            <div className="mt-1 font-display text-[20px] font-bold text-ink tnum">
              {summary.globalDeepseekUsed}
              <span className="text-[13px] font-medium text-muted"> / {summary.globalDeepseekLimit}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-muted tnum">
              识别 {summary.globalDeepseekVisionUsed}/{summary.globalDeepseekVisionLimit} · 对话{' '}
              {summary.globalDeepseekChatUsed}/{summary.globalDeepseekChatLimit}
            </div>
          </div>
        </div>

        {data.usage.rows.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-[11.5px] text-muted">
                  <th className="py-2 pr-3 font-medium">用户</th>
                  <th className="py-2 pr-3 font-medium">功能</th>
                  <th className="py-2 pr-3 font-medium">模型</th>
                  <th className="py-2 text-right font-medium">次数</th>
                </tr>
              </thead>
              <tbody>
                {data.usage.rows.map((r) => (
                  <tr key={`${r.scope}-${r.scopeKey}-${r.feature}-${r.provider}`} className="border-b border-line/60 last:border-0">
                    <td className="py-2 pr-3 text-ink">{r.label}</td>
                    <td className="py-2 pr-3 text-ink-2">{r.feature === 'vision' ? '截图识别' : 'AI 对话'}</td>
                    <td className="py-2 pr-3 text-ink-2">{r.provider === 'deepseek' ? 'DeepSeek' : '智谱 GLM'}</td>
                    <td className="py-2 text-right font-semibold text-ink tnum">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-[12px] text-muted">今日暂无调用记录。</p>
        )}
      </section>

      {/* 模型目录 */}
      <section className="card p-4">
        <h3 className="text-[14px] font-semibold text-ink">可选模型目录</h3>
        <p className="mt-0.5 text-[11.5px] text-muted">按提供方分组展示；普通用户只能看到智谱 GLM，充值 / 创始版额外可选 DeepSeek。模型由服务端校验，前端无法越权选择。</p>
        <div className="mt-3 space-y-3">
          {modelGroups.map((group) => (
            <div key={group.provider} className="rounded-2xl border border-line bg-surface-2/30 p-3" data-ai-model-group={group.provider}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">{group.providerLabel}</span>
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">{group.models.length} 个模型</span>
                </div>
                <span className="text-[11px] text-muted">
                  {group.models.every((m) => m.free) ? '全部为免费模型' : group.models.some((m) => m.free) ? '含免费与付费模型' : '付费模型 · 计入每日额度'}
                </span>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {group.models.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2"
                    data-ai-model-row={m.id}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-ink">{m.label}</div>
                      <div className="truncate font-mono text-[11px] text-muted">{m.id}</div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {m.features.includes('chat') && (
                        <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-ink-2">对话</span>
                      )}
                      {m.features.includes('vision') && (
                        <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-ink-2">识别</span>
                      )}
                      {m.free ? (
                        <span className="rounded-full bg-success-soft px-1.5 py-0.5 text-[10.5px] text-success">免费</span>
                      ) : (
                        <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[10.5px] text-gold">付费</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
