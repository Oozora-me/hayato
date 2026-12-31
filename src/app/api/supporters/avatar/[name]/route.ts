import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { supporterUploadsDir } from '@/lib/server/supporters';

export const dynamic = 'force-dynamic';

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** 打赏墙上传头像读取（仅允许 uploads/supporters 下的扁平文件名） */
export async function GET(_request: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) {
    return NextResponse.json({ error: '无效的文件名' }, { status: 400 });
  }
  const full = path.join(supporterUploadsDir(), name);
  if (!full.startsWith(supporterUploadsDir()) || !fs.existsSync(full)) {
    return NextResponse.json({ error: '头像不存在' }, { status: 404 });
  }
  const ext = path.extname(name).toLowerCase();
  const data = await fs.promises.readFile(full);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400, immutable',
    },
  });
}
