import { NextResponse } from 'next/server';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { AI_MODELS } from '@/lib/server/ai';
import {
  DEFAULT_AI_POLICY,
  getAiKeyStatuses,
  getAiPolicySettings,
  getTodayUsageSummary,
  listTodayUsage,
  saveAiPolicySettings,
} from '@/lib/server/ai-policy';

export const dynamic = 'force-dynamic';

function payload() {
  const settings = getAiPolicySettings();
  return {
    ok: true,
    settings,
    defaults: DEFAULT_AI_POLICY,
    models: AI_MODELS,
    keyStatuses: getAiKeyStatuses(),
    usage: {
      summary: getTodayUsageSummary(settings),
      rows: listTodayUsage(),
    },
  };
}

/** 查看 AI 额度配置、API Key 配置状态（脱敏）与今日用量（仅管理员） */
export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json(payload(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

/** 更新每日额度与普通用户 DeepSeek 开关 */
export async function PUT(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError('请求格式不正确');
    }
    if (!body || typeof body !== 'object') return apiError('请求格式不正确');
    const incoming = (body as { settings?: unknown }).settings ?? body;
    saveAiPolicySettings(incoming);
    return NextResponse.json(payload(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
