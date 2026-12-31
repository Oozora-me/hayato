import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const BASE_URL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:3100').replace(/\/+$/, '');

/** 从源码读取当前版本号，避免升级后 E2E 里写死的已读版本失效 */
function currentChangelogVersion() {
  try {
    const src = fs.readFileSync(path.join(ROOT, 'src/lib/changelog.ts'), 'utf8');
    return /CURRENT_VERSION\s*=\s*'([^']+)'/.exec(src)?.[1] || 'v0';
  } catch {
    return 'v0';
  }
}

function firstExisting(paths) {
  for (const p of paths) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

/** 找到本机可用的 Chromium / Chrome（可用 PLAYWRIGHT_CHROME 显式指定） */
export function findChromium() {
  if (process.env.PLAYWRIGHT_CHROME) {
    if (!fs.existsSync(process.env.PLAYWRIGHT_CHROME)) {
      throw new Error(`PLAYWRIGHT_CHROME 不存在：${process.env.PLAYWRIGHT_CHROME}`);
    }
    return process.env.PLAYWRIGHT_CHROME;
  }
  const home = os.homedir();
  const cache = path.join(home, 'Library/Caches/ms-playwright');
  if (fs.existsSync(cache)) {
    const dirs = fs
      .readdirSync(cache)
      .filter((d) => d.startsWith('chromium-'))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const dir of dirs) {
      const found = firstExisting([
        path.join(cache, dir, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(cache, dir, 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(cache, dir, 'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(cache, dir, 'chrome-linux/chrome'),
        path.join(cache, dir, 'chrome-linux64/chrome'),
      ]);
      if (found) return found;
    }
  }
  // Linux 的 playwright 缓存通常在 ~/.cache/ms-playwright
  const linuxCache = path.join(home, '.cache/ms-playwright');
  if (fs.existsSync(linuxCache)) {
    const dirs = fs
      .readdirSync(linuxCache)
      .filter((d) => d.startsWith('chromium-'))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const dir of dirs) {
      const found = firstExisting([
        path.join(linuxCache, dir, 'chrome-linux/chrome'),
        path.join(linuxCache, dir, 'chrome-linux64/chrome'),
      ]);
      if (found) return found;
    }
  }
  const system = firstExisting([
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]);
  if (system) return system;
  throw new Error('找不到 Chromium/Chrome，可设置环境变量 PLAYWRIGHT_CHROME 指向浏览器可执行文件');
}

export async function launchBrowser(extraArgs = []) {
  const executablePath = findChromium();
  return chromium.launch({
    executablePath,
    headless: true,
    // 本机可能配置了 HTTP(S)_PROXY，访问 127.0.0.1 时不能走代理
    args: ['--no-proxy-server', ...extraArgs],
  });
}

export async function openPage(browser, options = {}) {
  const context = await browser.newContext({
    viewport: options.viewport || { width: 1440, height: 900 },
    isMobile: options.isMobile ?? false,
    hasTouch: options.hasTouch ?? false,
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    ignoreHTTPSErrors: true,
  });
  // 除更新日志专项用例外，默认把 v0 更新日志标为已读，避免首次访问弹窗干扰其他用例
  if (!options.skipChangelogSeen) {
    const version = currentChangelogVersion();
    await context.addInitScript((v) => {
      try {
        localStorage.setItem('hayato:changelog-seen', v);
      } catch {
        /* ignore */
      }
    }, version);
  }
  const page = await context.newPage();
  return { context, page };
}

/** 打开页面并等待客户端水合 / 首屏数据稳定（dev 模式长连接导致 networkidle 不可用） */
export async function goto(page, urlPath, waitMs = 900) {
  await page.goto(BASE_URL + urlPath, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(waitMs);
}

/** 从环境变量或 .env.local 读取管理员密码（读不到返回 null，对应测试会跳过） */
export function readAdminPassword() {
  if (process.env.E2E_ADMIN_PASSWORD) return process.env.E2E_ADMIN_PASSWORD;
  const envFile = path.join(ROOT, '.env.local');
  if (!fs.existsSync(envFile)) return null;
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 0) continue;
    if (trimmed.slice(0, idx).trim() === 'ADMIN_PASSWORD') {
      return trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return null;
}

/** 在叫牌编辑面板中按文字点击叫品（Pass / 1♣ …） */
export async function clickBidPad(page, text) {
  const ok = await page.evaluate((t) => {
    const btn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === t && b.parentElement?.parentElement?.textContent?.includes('点击记录为'),
    );
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  }, text);
  await page.waitForTimeout(200);
  return ok;
}
