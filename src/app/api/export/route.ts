import { exportResponse } from '@/lib/server/export';
import { getViewer } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const viewer = await getViewer();
  return exportResponse(searchParams, viewer);
}
