import { NextResponse } from 'next/server';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { getAdminPracticeSettings, updateAdminPracticeSettings, type UpdateSettingsInput } from '@/lib/server/practice/settings';

export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json(getAdminPracticeSettings());
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

export async function PUT(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = (await request.json()) as UpdateSettingsInput;
    if (!body || typeof body !== 'object') return apiError('请求体必须是对象', 400);
    return NextResponse.json(updateAdminPracticeSettings(body));
  } catch (error) {
    if (error instanceof SyntaxError) return apiError('请求体不是合法 JSON', 400);
    return apiError(errorMessage(error), 400);
  }
}
