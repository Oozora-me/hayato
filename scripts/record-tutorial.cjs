/* eslint-disable no-console */
/**
 * 录制 Hayato 引导视频（约 1 分钟）。
 *
 * 用法（先确保本地 dev 已启动：npm run dev）：
 *   node scripts/record-tutorial.cjs
 * 然后执行 scripts/record-tutorial.sh 完成转码、生成封面与 manifest。
 *
 * 可选环境变量：
 *   TUTORIAL_BASE_URL   默认 http://127.0.0.1:3100
 *   PLAYWRIGHT_CHROME   Chrome / Chromium 可执行文件路径
 *   PLAYWRIGHT_MODULE_DIR  playwright-core 所在目录（默认自动在本地与 npx 缓存中查找）
 */
const { createRequire } = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');

function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_MODULE_DIR) candidates.push(process.env.PLAYWRIGHT_MODULE_DIR);
  candidates.push(process.cwd());
  const npxDir = path.join(os.homedir(), '.npm', '_npx');
  if (fs.existsSync(npxDir)) {
    for (const d of fs.readdirSync(npxDir)) candidates.push(path.join(npxDir, d, 'node_modules'));
  }
  for (const c of candidates) {
    try {
      return createRequire(path.join(c, 'noop.js'))('playwright-core');
    } catch {
      /* try next */
    }
  }
  throw new Error('找不到 playwright-core：请先安装（如 npm i -D playwright-core），或设置 PLAYWRIGHT_MODULE_DIR');
}

function resolveChrome(chromium) {
  const explicit = process.env.PLAYWRIGHT_CHROME?.trim();
  if (explicit) return explicit;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  try {
    const p = chromium.executablePath();
    if (p && fs.existsSync(p)) return p;
  } catch {
    /* ignore */
  }
  return undefined;
}

const { chromium } = loadPlaywright();

const BASE = process.env.TUTORIAL_BASE_URL || 'http://127.0.0.1:3100';
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tmp', 'video');

const INTRO_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden}
body{display:flex;align-items:center;justify-content:center;background:radial-gradient(1200px 700px at 50% 38%,#124a3b 0%,#0a2c23 55%,#061a15 100%);color:#fbf6e9;font-family:-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;text-align:center;animation:fade .6s ease both}
@keyframes fade{from{opacity:0}to{opacity:1}}
.wrap{display:flex;flex-direction:column;align-items:center;gap:16px}
.eyebrow{font-size:15px;letter-spacing:.32em;color:#e7c27a;font-weight:600}
.head{font-size:64px;font-weight:800;letter-spacing:.01em;line-height:1.16;text-shadow:0 8px 30px rgba(0,0,0,.35)}
.head small{display:block;font-size:30px;font-weight:600;color:#d8e8df;margin-top:14px;letter-spacing:.04em}
.hook{display:inline-flex;align-items:center;gap:8px;margin-top:6px;padding:7px 18px;border:1px solid rgba(232,196,120,.45);border-radius:999px;color:#f2d18b;font-size:16px;letter-spacing:.05em}
</style></head><body><div class="wrap">
<div class="eyebrow">HAYATO · 使用教程</div>
<div class="head">把每一副牌，<br/>讲清楚。<small>Hayato 桥牌牌谱工作台</small></div>
<div class="hook">从赛事牌局到双明手推演，约 1 分钟了解核心功能</div>
</div></body></html>`;

const OUTRO_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden}
body{display:flex;align-items:center;justify-content:center;background:radial-gradient(1200px 700px at 50% 38%,#124a3b 0%,#0a2c23 55%,#061a15 100%);color:#fbf6e9;font-family:-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;text-align:center;animation:fade .5s ease both}
@keyframes fade{from{opacity:0}to{opacity:1}}
.wrap{display:flex;flex-direction:column;align-items:center;gap:18px}
.eyebrow{font-size:15px;letter-spacing:.32em;color:#e7c27a;font-weight:600}
.head{font-size:58px;font-weight:800;letter-spacing:.01em;line-height:1.15;text-shadow:0 8px 30px rgba(0,0,0,.35)}
.sub{font-size:20px;color:#cfe3d7;letter-spacing:.05em}
.hook{display:inline-flex;align-items:center;gap:8px;margin-top:6px;padding:8px 20px;border:1px solid rgba(232,196,120,.45);border-radius:999px;color:#f2d18b;font-size:16px;letter-spacing:.05em}
</style></head><body><div class="wrap">
<div class="eyebrow">HAYATO</div>
<div class="head">hayato.oozora.top</div>
<div class="sub">赛事存档 · 双明手分析 · 实战复盘 · 投屏讲解 · 本地牌库</div>
<div class="hook">免费 · 浏览器本地计算 · 无需安装</div>
</div></body></html>`;

const OVERLAY_CSS = `
#demo-caption{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(8px);max-width:78%;padding:11px 22px 12px;border-radius:16px;border:1px solid rgba(232,196,120,.38);background:rgba(8,31,24,.9);color:#fbf6e9;font:500 18px/1.5 -apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;letter-spacing:.01em;text-align:center;box-shadow:0 14px 36px rgba(0,0,0,.38);backdrop-filter:blur(8px);z-index:99998;opacity:0;transition:opacity .25s ease,transform .25s ease;pointer-events:none}
#demo-caption.show{opacity:1;transform:translateX(-50%) translateY(0)}
#demo-caption em{font-style:normal;color:#f0cf86;font-weight:700}
#demo-cursor{position:fixed;left:-40px;top:-40px;width:17px;height:17px;margin:-8.5px 0 0 -8.5px;border-radius:50%;background:#fff;border:2px solid #1c3a30;box-shadow:0 2px 8px rgba(0,0,0,.4);z-index:100001;pointer-events:none}
#demo-ring{position:fixed;left:-40px;top:-40px;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid rgba(240,207,134,.95);z-index:100000;pointer-events:none;opacity:0}
#demo-ring.pulse{animation:demoPulse .5s ease-out}
@keyframes demoPulse{0%{opacity:.95;transform:scale(.35)}100%{opacity:0;transform:scale(1.25)}}
`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const rawDir = path.join(OUT, 'raw');
  fs.rmSync(rawDir, { recursive: true, force: true });
  fs.mkdirSync(rawDir, { recursive: true });

  const browser = await chromium.launch({
    executablePath: resolveChrome(chromium),
    args: ['--no-proxy-server', '--force-color-profile=srgb', '--hide-scrollbars'],
  });

  // 预热本地 dev 路由，避免录屏时首次编译卡顿
  {
    const warm = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const wp = await warm.newPage();
    for (const u of ['/', '/events', '/events/usbc-2026-open', '/rounds/73', '/boards/8461?table=1', '/library']) {
      await wp.goto(BASE + u, { waitUntil: 'load' }).catch(() => {});
    }
    await warm.close();
  }

  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    recordVideo: { dir: rawDir, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 200)));

  const wait = (ms) => page.waitForTimeout(ms);
  const installOverlay = async () => {
    await page.evaluate((css) => {
      if (document.getElementById('demo-caption')) return;
      const style = document.createElement('style');
      style.id = 'demo-style';
      style.textContent = css;
      document.head.appendChild(style);
      const cap = document.createElement('div'); cap.id = 'demo-caption';
      const ring = document.createElement('div'); ring.id = 'demo-ring';
      const cursor = document.createElement('div'); cursor.id = 'demo-cursor';
      document.body.append(cap, ring, cursor);
      window.addEventListener('mousemove', (e) => {
        cursor.style.left = e.clientX + 'px'; cursor.style.top = e.clientY + 'px';
        ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px';
      }, true);
      window.addEventListener('mousedown', () => {
        ring.classList.remove('pulse'); void ring.offsetWidth; ring.classList.add('pulse');
      }, true);
    }, OVERLAY_CSS);
  };
  const caption = async (html) => {
    await page.evaluate((h) => {
      const el = document.getElementById('demo-caption');
      if (!el) return;
      if (h) { el.innerHTML = h; el.classList.add('show'); } else { el.classList.remove('show'); }
    }, html);
  };
  const glide = async (x, y, steps = 26, pause = 180) => {
    await page.mouse.move(x, y, { steps });
    await wait(pause);
  };
  const centerOf = async (locator) => {
    const box = await locator.first().boundingBox();
    if (!box) throw new Error('no box for locator');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const clickLoc = async (locator, hold = 350) => {
    const c = await centerOf(locator);
    await glide(c.x, c.y, 24, 120);
    await page.mouse.down(); await wait(70); await page.mouse.up();
    await wait(hold);
  };

  try {
    // 0. Intro title card
    await page.setContent(INTRO_HTML, { waitUntil: 'load' });
    await wait(3400);

    // 1. Home
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await wait(900);
    await installOverlay();
    await page.mouse.move(980, 430);
    await caption('Hayato 是免费的<em>桥牌牌谱工作台</em>，打开浏览器就能复盘与讲解牌局');
    await wait(1500);
    await glide(900, 300, 20, 300);
    await glide(520, 560, 20, 300);
    await wait(1100);

    // 2. Events
    await caption('从<em>赛事存档</em>开始：USBC 公开组 / 混合组，以及百慕大杯、威尼斯杯、Vanderbilt 等经典决赛');
    await clickLoc(page.locator('a[href="/events"]').first(), 900);
    await page.waitForLoadState('load');
    await wait(900);
    await glide(880, 480, 22, 250);
    await page.mouse.wheel(0, 460); await wait(1000);
    await page.mouse.wheel(0, 300); await wait(1300);
    await page.mouse.wheel(0, -760); await wait(800);

    // 3. Event detail
    await caption('每个赛事按<em>阶段与轮次</em>整理，开室 / 闭室记录可对照查看');
    await clickLoc(page.locator('a[href="/events/usbc-2026-open"]').first(), 900);
    await page.waitForLoadState('load');
    await wait(900);
    await glide(820, 430, 20, 300);
    await wait(800);

    // 4. Round
    await caption('同一轮按牌号浏览，点击任意一副牌进入工作台');
    await clickLoc(page.locator('a[href^="/rounds/"]').first(), 900);
    await page.waitForLoadState('load');
    await wait(900);
    await glide(880, 470, 20, 280);
    await page.mouse.wheel(0, 240); await wait(900);
    await page.mouse.wheel(0, -240); await wait(500);

    // 5. Board workbench — play mode
    await caption('工作台默认进入<em>实战模式</em>，按真实记录逐张回放');
    await clickLoc(page.locator('a[href^="/boards/"]').first(), 1200);
    await page.waitForLoadState('load');
    await wait(1500);
    await caption('牌桌右上角实时显示<em>庄家 / 防守</em>已拿到的墩数');
    await clickLoc(page.locator('button', { hasText: '下一张' }).first(), 800);
    await wait(1500);
    await clickLoc(page.locator('button[title="下一墩"]').first(), 900);
    await caption('第一墩会标注<em>首攻方位</em>，定约与局况固定在牌桌左上角');
    await wait(2800);

    // 6. Analysis mode
    await caption('切到<em>分析模式</em>：每张可出的牌都会标出双明手结果');
    const resetBtn = page.locator('button[title="回到开始"]').first();
    if (await resetBtn.count()) await clickLoc(resetBtn, 500);
    await clickLoc(page.locator('button', { hasText: '分析模式' }).first(), 500);
    try { await page.waitForSelector('.bt-rank-btn.has-dd', { timeout: 10000 }); } catch { console.log('no dd badges'); }
    await wait(2300);

    await caption('点击任意一张手牌，就能<em>推演不同打法</em>，双明手结果会实时更新');
    const cardBtn = page.locator('.bt-rank-btn.has-dd').first();
    await clickLoc(cardBtn, 900);
    await wait(600);
    try { await page.waitForSelector('.bt-rank-btn.has-dd', { timeout: 9000 }); } catch {}
    await wait(2600);

    // 7. Present mode
    await caption('教学或直播时<em>一键投屏</em>：牌桌自动放大，空格逐张讲解');
    await clickLoc(page.locator('button[aria-label="投屏演示"]').first(), 1300);
    await wait(800);
    await page.keyboard.press('Space');
    await wait(1600);
    const exitBtn = page.locator('button', { hasText: '退出投屏' }).first();
    if (await exitBtn.count()) await clickLoc(exitBtn, 900);

    // 8. Library
    await page.goto(BASE + '/library', { waitUntil: 'load' });
    await wait(700);
    await installOverlay();
    await page.mouse.move(820, 400);
    await caption('本地牌库：拖入自己的 PBN，或上传<em>牌桌截图</em>识别成牌局');
    await wait(1600);
    await glide(760, 420, 22, 300);
    const shotBtn = page.locator('button', { hasText: '截图识别导入' }).first();
    if (await shotBtn.count()) await clickLoc(shotBtn, 650);
    await wait(1000);
    await page.mouse.move(980, 500, { steps: 16 });
    await wait(800);
    await caption('无需登录即可本地复盘；登录后可选目标牌集<em>上传云端</em>，分享给所有人');
    await wait(2800);

    // 9. Outro
    await page.setContent(OUTRO_HTML, { waitUntil: 'load' });
    await wait(3800);
  } finally {
    await ctx.close();
    await browser.close();
  }

  const files = fs
    .readdirSync(rawDir)
    .filter((f) => f.endsWith('.webm'))
    .sort((a, b) => fs.statSync(path.join(rawDir, b)).mtimeMs - fs.statSync(path.join(rawDir, a)).mtimeMs);
  if (files.length) {
    const dst = path.join(OUT, 'hayato-tour-raw.webm');
    fs.copyFileSync(path.join(rawDir, files[0]), dst);
    console.log('recorded:', dst, fs.statSync(dst).size);
  } else {
    throw new Error('没有找到录制出的 webm 文件');
  }
})();
