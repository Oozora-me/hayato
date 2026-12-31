import { NextResponse } from 'next/server';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { getViewer } from '@/lib/server/auth';
import { PracticeSystemError, deleteSystem, findSystemByKey, takedownSystem, updateSystem } from '@/lib/server/practice/systems';
import { practiceApiError } from '@/lib/server/practice/http';

export const dynamic = 'force-dynamic';

function numericId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new PracticeSystemError('VALIDATION_FAILED', '需要数值型体系 id', 400);
  return n;
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  const { id: rawId } = await ctx.params;
  try {
    const id = numericId(rawId);
    const body = (await request.json()) as { definition?: unknown; name?: string; description?: string; isPublic?: boolean; takedown?: boolean };
    if (body.takedown) {
      takedownSystem(id);
      return NextResponse.json({ ok: true });
    }
    const viewer = await getViewer();
    const patch: { definition?: unknown; name?: string; description?: string; isPublic?: boolean } = {};
    if (body.definition !== undefined) patch.definition = body.definition;
    if (body.name !== undefined) patch.name = body.name;
    if (body.description !== undefined) patch.description = body.description;
    if (body.isPublic !== undefined) patch.isPublic = Boolean(body.isPublic);
    return NextResponse.json(updateSystem(id, viewer, patch, { admin: true }));
  } catch (error) {
    if (error instanceof SyntaxError) return apiError('请求体不是合法 JSON', 400);
    if (error instanceof PracticeSystemError) return practiceApiError(error);
    return apiError(errorMessage(error), 400);
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  const { id: rawId } = await ctx.params;
  try {
    const id = numericId(rawId);
    const viewer = await getViewer();
    deleteSystem(id, viewer, { admin: true });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return practiceApiError(error);
  }
}
