import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server/auth';
import { listUserMemberships, maskPhone } from '@/lib/server/users';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: true, user: null, memberships: [] }, { headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.json(
    {
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        status: user.status,
        phoneMasked: maskPhone(user.phone),
        createdAt: user.createdAt,
      },
      memberships: listUserMemberships(user.id),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
