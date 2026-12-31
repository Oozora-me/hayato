import { NextResponse } from 'next/server';
import { getViewer } from '@/lib/server/auth';
import { getPracticeAccessState } from '@/lib/server/practice/access';

export const dynamic = 'force-dynamic';

export async function GET() {
  const viewer = await getViewer();
  return NextResponse.json(getPracticeAccessState(viewer));
}
