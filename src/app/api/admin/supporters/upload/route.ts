import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { saveSupporterAvatar } from '@/lib/server/supporters';

export const dynamic = 'force-dynamic';

const schema = z.object({
  image: z.string().min(32).max(10_000_000),
});

export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { image } = schema.parse(await request.json());
    const url = await saveSupporterAvatar(image);
    return NextResponse.json({ ok: true, url });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
