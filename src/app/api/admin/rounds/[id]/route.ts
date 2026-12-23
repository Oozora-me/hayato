import { NextResponse } from 'next/server';
import { errorMessage, requireAdminApi, apiError } from '@/lib/server/api';
import { deleteRound } from '@/lib/server/importer';

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const roundId = Number(id);
    if (!Number.isFinite(roundId) || roundId <= 0) return apiError('缺少轮次 ID');
    deleteRound(roundId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
