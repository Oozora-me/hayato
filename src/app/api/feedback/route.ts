import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { getDb } from '@/lib/server/db';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';

const postSchema = z.object({
  message: z.string().trim().min(2, '反馈内容至少 2 个字').max(2000, '反馈内容请控制在 2000 字以内'),
  contact: z.string().trim().max(120).optional().default(''),
  page: z.string().trim().max(300).optional().default(''),
});

export interface FeedbackRow {
  id: number;
  message: string;
  contact: string;
  page: string;
  createdAt: string;
}

function mapRow(row: { id: number; message: string; contact: string; page: string; created_at: string }): FeedbackRow {
  return { id: row.id, message: row.message, contact: row.contact, page: row.page, createdAt: row.created_at };
}

/** 提交反馈（公开，按 IP 限流） */
export async function POST(request: Request) {
  try {
    if (hitRateLimit(`feedback:${clientIp(request)}`, 6, 10 * 60 * 1000)) {
      return apiError('提交太频繁了，请稍后再试', 429);
    }
    const body = (await request.json()) as unknown;
    const input = postSchema.parse(body);
    const db = getDb();
    const res = db
      .prepare('INSERT INTO feedback (message, contact, page, created_at) VALUES (?, ?, ?, ?)')
      .run(input.message, input.contact ?? '', input.page ?? '', new Date().toISOString());
    return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid) });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

/** 查看反馈（仅管理员） */
export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const rows = getDb()
      .prepare('SELECT id, message, contact, page, created_at FROM feedback ORDER BY id DESC LIMIT 300')
      .all() as unknown as { id: number; message: string; contact: string; page: string; created_at: string }[];
    return NextResponse.json({ ok: true, items: rows.map(mapRow) });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

/** 删除一条反馈（仅管理员） */
export async function DELETE(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) return apiError('缺少反馈 ID');
    getDb().prepare('DELETE FROM feedback WHERE id = ?').run(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
