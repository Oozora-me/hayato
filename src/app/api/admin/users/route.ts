import { NextResponse } from 'next/server';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { listAdminUsers } from '@/lib/server/users';

export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, users: listAdminUsers() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
