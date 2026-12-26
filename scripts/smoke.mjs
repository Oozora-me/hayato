#!/usr/bin/env node
/**
 * 线上/本地冒烟测试：验证关键路由、静态资源与页面内容是否正常。
 *
 * 用法：
 *   node scripts/smoke.mjs                          # 默认检查 http://127.0.0.1:3100
 *   SMOKE_BASE_URL=https://hayato.oozora.top node scripts/smoke.mjs
 *   SMOKE_BASE_URL=http://127.0.0.1:3100 SMOKE_NO_PROXY=1 node scripts/smoke.mjs
 *
 * 退出码 0 表示全部通过，1 表示有失败项。
 */

const BASE = (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3100').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 15000);
const SLUG = process.env.SMOKE_EVENT_SLUG || 'usbc-2026-open';

/** Node 24+ 支持 NODE_USE_ENV_PROXY；本机走代理访问线上时设置 SMOKE_NO_PROXY=1 可通过 --noproxy 语义绕过（fetch 不支持时用 no_proxy 环境变量）。 */
if (process.env.SMOKE_NO_PROXY === '1') {
  process.env.NO_PROXY = '*';
  process.env.no_proxy = '*';
}

const results = [];

function record(name, ok, detail, ms) {
  results.push({ name, ok, detail, ms });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${ms}ms${detail ? `  ${detail}` : ''}`);
}

async function get(path, opts = {}) {
  const url = `${BASE}${path}`;
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'user-agent': 'hayato-smoke/1.0', accept: opts.accept || 'text/html,application/xhtml+xml' },
    });
    const text = opts.readText ? await res.text() : '';
    return { status: res.status, headers: res.headers, text, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

async function checkPage(name, path, opts = {}) {
  const expect = opts.expect ?? 200;
  try {
    const res = await get(path, { readText: true });
    if (res.status !== expect) {
      record(name, false, `HTTP ${res.status}（期望 ${expect}）`, res.ms);
      return null;
    }
    const html = res.text || '';
    const banned = ['Internal Server Error', 'Application error: a server-side exception', 'attempt to write a readonly database'];
    const hit = banned.find((b) => html.includes(b));
    if (hit) {
      record(name, false, `页面包含错误信息：${hit}`, res.ms);
      return null;
    }
    if (opts.contains && !html.includes(opts.contains)) {
      record(name, false, `页面缺少关键内容「${opts.contains}」`, res.ms);
      return null;
    }
    record(name, true, `HTTP ${res.status}${opts.note ? ` · ${opts.note}` : ''}`, res.ms);
    return html;
  } catch (error) {
    record(name, false, error instanceof Error ? error.message : String(error), 0);
    return null;
  }
}

async function main() {
  console.log(`Hayato smoke test → ${BASE}\n`);

  // 1. 基础页面
  await checkPage('首页 /', '/', { contains: 'Hayato' });
  const home = await checkPage('首页使用视频入口', '/', { contains: '使用视频' });
  if (home) record('首页包含教程视频入口', true, '运行时读取 /tutorial/manifest.json');

  await checkPage('赛事列表 /events', '/events');
  await checkPage('空间列表 /spaces', '/spaces', { contains: '专业赛事空间' });
  await checkPage('空间详情 /spaces/pro-events', '/spaces/pro-events', { contains: 'USBC' });
  const eventHtml = await checkPage(`赛事详情 /events/${SLUG}`, `/events/${SLUG}`, { contains: 'USBC' });
  await checkPage('本地牌库 /library', '/library', { contains: '本地牌库' });
  await checkPage('登录页 /login', '/login', { contains: '登录' });
  await checkPage('注册页 /register', '/register', { contains: '注册' });
  await checkPage('管理后台 /admin', '/admin', { contains: '管理后台' });
  try {
    const r = await get('/api/auth/captcha');
    const ok = r.status === 200;
    record('图形验证码接口 /api/auth/captcha', ok, `HTTP ${r.status}`, r.ms);
  } catch (error) {
    record('图形验证码接口 /api/auth/captcha', false, error instanceof Error ? error.message : String(error), 0);
  }
  // 默认牌集：空牌集应显示空状态页（200）；任何情况下都不能 5xx
  try {
    const r = await get('/events/default', { readText: true });
    const ok = r.status < 500;
    record('默认牌集 /events/default 非 5xx', ok, `HTTP ${r.status}`, r.ms);
  } catch (error) {
    record('默认牌集 /events/default 非 5xx', false, error instanceof Error ? error.message : String(error), 0);
  }

  // 2. 逐级发现轮次与牌局工作台
  let roundHref = null;
  if (eventHtml) {
    const m = eventHtml.match(/href="(\/rounds\/\d+)"/);
    if (m) roundHref = m[1];
  }
  if (!roundHref) {
    try {
      const list = await get(`/events/${SLUG}`, { readText: true });
      const m = list.text.match(/href="(\/rounds\/\d+)"/);
      if (m) roundHref = m[1];
    } catch {
      /* ignore */
    }
  }
  if (!roundHref) {
    record('发现轮次链接', false, `未能从 /events/${SLUG} 找到 /rounds/<id> 链接`);
  } else {
    record('发现轮次链接', true, roundHref);
    const roundHtml = await checkPage(`轮次页 ${roundHref}`, roundHref, { contains: '第' });
    let boardHref = null;
    if (roundHtml) {
      const m = roundHtml.match(/href="(\/boards\/\d+)/);
      if (m) boardHref = m[1];
    }
    if (!boardHref) {
      record('发现牌局链接', false, `未能从 ${roundHref} 找到 /boards/<id> 链接`);
    } else {
      record('发现牌局链接', true, boardHref);
      await checkPage(`牌局工作台 ${boardHref}`, boardHref, { note: '无服务端异常' });
    }
  }

  // 3. 静态资源
  try {
    const res = await fetch(`${BASE}/tutorial/manifest.json`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const manifest = await res.json();
    record('教程视频 manifest.json', Boolean(manifest.video), manifest.video || '缺少 video 字段', 0);
    const videoRes = await fetch(`${BASE}${manifest.video}`, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const len = Number(videoRes.headers.get('content-length') || 0);
    record('教程视频文件可访问', videoRes.ok && (len === 0 || len > 100_000), `HTTP ${videoRes.status}${len ? ` · ${(len / 1024 / 1024).toFixed(1)}MB` : ''}`, 0);
  } catch (error) {
    record('教程视频静态资源', false, error instanceof Error ? error.message : String(error), 0);
  }

  // 4. 埋点接口（GET 不应 500；POST 只在本地测试，避免污染线上统计）
  try {
    const r = await get('/api/analytics/view', { readText: false });
    record('埋点接口可响应（GET）', r.status < 500, `HTTP ${r.status}`, r.ms);
  } catch (error) {
    record('埋点接口可响应（GET）', false, error instanceof Error ? error.message : String(error), 0);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length > 0) {
    console.log('失败项：');
    for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('smoke test crashed:', error);
  process.exit(1);
});
