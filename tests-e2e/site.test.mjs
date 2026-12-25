import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { goto, launchBrowser, openPage } from './helpers.mjs';

let browser;

before(async () => {
  browser = await launchBrowser();
});

after(async () => {
  await browser?.close();
});

describe('更新日志与空间', () => {
  test('首次访问自动弹出 v0 更新日志，关闭后不再自动弹，可从页脚重新打开', async () => {
    const { context, page } = await openPage(browser, { skipChangelogSeen: true });
    try {
      await goto(page, '/', 1100);
      const dialog = page.locator('[role="dialog"][aria-label="更新日志"]');
      await dialog.waitFor({ state: 'visible', timeout: 6000 });
      const text = await dialog.innerText();
      assert.match(text, /v0/);
      assert.match(text, /首个正式版本/);
      assert.match(text, /双明手/);
      assert.match(text, /专业赛事空间/);

      await dialog.getByRole('button', { name: '知道了' }).click();
      await page.waitForTimeout(250);
      assert.equal(await dialog.count(), 0);

      await goto(page, '/', 1000);
      assert.equal(await dialog.count(), 0, '已读版本再次访问不应自动弹窗');

      await page.locator('button[aria-label="查看更新日志"]').first().click();
      await dialog.waitFor({ state: 'visible' });
      await dialog.getByRole('button', { name: '关闭更新日志' }).click();
      await page.waitForTimeout(200);
      assert.equal(await dialog.count(), 0);
    } finally {
      await context.close();
    }
  });

  test('空间页展示三个内置空间，并可进入查看各自牌集', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/spaces', 700);
      const body = await page.locator('body').innerText();
      for (const title of ['专业赛事空间', 'Oozora空间', '合工之家空间']) {
        assert.ok(body.includes(title), `空间列表应包含「${title}」`);
      }
      assert.ok((await page.locator('nav a[href="/spaces"]').count()) > 0, '导航应有空间入口');

      await goto(page, '/spaces/pro-events', 700);
      const proText = await page.locator('body').innerText();
      assert.ok(proText.includes('2026 USBC 公开组'), '专业赛事空间应包含 USBC 公开组');

      await goto(page, '/spaces/hegong', 700);
      const hegongText = await page.locator('body').innerText();
      assert.ok(hegongText.includes('经开'), '合工之家空间应包含经开线下牌局');
    } finally {
      await context.close();
    }
  });
});

describe('大字模式适配', () => {
  test('手机端最小字号 20px 时牌桌自适应，52 张牌完整且无裁切/横向溢出', async () => {
    const bigBrowser = await launchBrowser(['--blink-settings=minimumFontSize=20,minimumLogicalFontSize=20']);
    try {
      const { context, page } = await openPage(bigBrowser, {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        deviceScaleFactor: 2,
      });
      try {
        await goto(page, '/boards/8461', 1200);
        const m = await page.evaluate(() => {
          const bt = document.querySelector('.bt');
          const rank = document.querySelector('.bt-ranks');
          const hands = Array.from(document.querySelectorAll('.bt-hand')).map((h) => ({
            h: Math.round(h.getBoundingClientRect().height),
            sh: h.scrollHeight,
            ch: h.clientHeight,
            sw: h.scrollWidth,
            cw: h.clientWidth,
          }));
          return {
            fit: Boolean(bt?.classList.contains('is-font-fit')),
            rankFont: rank ? Number.parseFloat(getComputedStyle(rank).fontSize) : 0,
            cards: document.querySelectorAll('.bt-rank').length,
            hands,
            docW: document.documentElement.scrollWidth,
            vw: window.innerWidth,
          };
        });
        assert.equal(m.fit, true, '大字模式应启用牌桌自适应布局');
        assert.ok(m.rankFont >= 20, `牌张字号应被放大，实际 ${m.rankFont}px`);
        assert.equal(m.cards, 52, '应完整渲染 52 张牌');
        for (const h of m.hands) {
          assert.ok(h.sh <= h.ch + 1, `手牌纵向被裁切：${JSON.stringify(h)}`);
          assert.ok(h.sw <= h.cw + 1, `手牌横向被裁切：${JSON.stringify(h)}`);
        }
        assert.ok(m.docW <= m.vw + 1, `页面不应横向溢出：${m.docW}/${m.vw}`);
      } finally {
        await context.close();
      }
    } finally {
      await bigBrowser.close();
    }
  });

  test('系统/微信字体缩放（text-size-adjust 130%）不会触发字号反馈死循环，牌桌仍完整可见', async () => {
    const { context, page } = await openPage(browser, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      deviceScaleFactor: 2,
    });
    try {
      await goto(page, '/boards/8461', 1000);
      await page.addStyleTag({
        content: 'html { -webkit-text-size-adjust: 130% !important; text-size-adjust: 130% !important; }',
      });
      await page.waitForTimeout(900);
      const m = await page.evaluate(() => {
        const bt = document.querySelector('.bt');
        const rank = document.querySelector('.bt-ranks');
        const rect = bt ? bt.getBoundingClientRect() : null;
        const hands = Array.from(document.querySelectorAll('.bt-hand')).map((h) => ({
          sh: h.scrollHeight,
          ch: h.clientHeight,
        }));
        return {
          fit: Boolean(bt?.classList.contains('is-font-fit')),
          rankFont: rank ? Number.parseFloat(getComputedStyle(rank).fontSize) : 0,
          btH: rect ? rect.height : 0,
          cards: document.querySelectorAll('.bt-rank').length,
          hands,
          state: bt?.dataset.fontFit || '',
        };
      });
      assert.equal(m.fit, true, '字体被放大时应启用牌桌自适应布局');
      assert.ok(m.rankFont >= 15 && m.rankFont < 32, `牌张字号应稳定在合理范围，实际 ${m.rankFont}px`);
      assert.ok(m.btH < 1000, `牌桌不应被撑成巨幅空白，实际高度 ${m.btH}px`);
      assert.ok(/^1:/.test(m.state), `fontFit 状态应稳定为放大模式：${m.state}`);
      assert.equal(m.cards, 52, '应完整渲染 52 张牌');
      for (const h of m.hands) {
        assert.ok(h.sh <= h.ch + 1, `手牌纵向被裁切：${JSON.stringify(h)}`);
      }
    } finally {
      await context.close();
    }
  });

  test('常规手机视口不触发大字降级布局', async () => {
    const { context, page } = await openPage(browser, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      deviceScaleFactor: 2,
    });
    try {
      await goto(page, '/boards/8461', 1000);
      const fit = await page.evaluate(() => Boolean(document.querySelector('.bt')?.classList.contains('is-font-fit')));
      assert.equal(fit, false, '常规字号不应切换自适应高度布局');
    } finally {
      await context.close();
    }
  });
});
