import { NextResponse } from 'next/server';
import { createCaptcha } from '@/lib/server/captcha';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';

export const dynamic = 'force-dynamic';

/** 生成图形验证码（SVG 算式，一次性校验） */
export async function GET(request: Request) {
  if (hitRateLimit(`captcha:ip:${clientIp(request)}`, 120, 10 * 60 * 1000)) {
    return NextResponse.json({ error: '请求太频繁，请稍后再试' }, { status: 429 });
  }
  const captcha = createCaptcha();
  return NextResponse.json(
    { ok: true, ...captcha },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
