import { exportResponse } from '@/lib/server/export';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  return exportResponse(searchParams);
}
