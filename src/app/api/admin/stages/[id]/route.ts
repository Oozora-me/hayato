import { NextResponse } from 'next/server';
import { errorMessage, requireAdminApi, apiError } from '@/lib/server/api';
import { deleteStage } from '@/lib/server/importer';

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const stageId = Number(id);
    if (!Number.isFinite(stageId) || stageId <= 0) return apiError('缺少阶段 ID');
    deleteStage(stageId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
