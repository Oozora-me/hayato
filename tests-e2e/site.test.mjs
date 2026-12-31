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
  test('首次访问自动弹出 v1.2 更新日志，关闭后不再自动弹，可从页脚重新打开', async () => {
    const { context, page } = await openPage(browser, { skipChangelogSeen: true });
    try {
      await goto(page, '/', 1100);
      const dialog = page.locator('[role="dialog"][aria-label="更新日志"]');
      await dialog.waitFor({ state: 'visible', timeout: 6000 });
      const text = await dialog.innerText();
      assert.match(text, /v1\.2/);
      assert.match(text, /用户等级、AI 额度与牌例标签/);
      assert.match(text, /用户等级与创始版/);
      assert.match(text, /AI 与每日额度/);
      assert.match(text, /打赏与打赏墙/);
      assert.match(text, /牌例标签/);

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

  test('更新日志弹窗限制最大高度、内部滚动，并在打开时锁定底层页面滚动', async () => {
    const { context, page } = await openPage(browser, {
      skipChangelogSeen: true,
      viewport: { width: 1000, height: 480 },
    });
    try {
      await goto(page, '/', 1100);
      const dialog = page.locator('[role="dialog"][aria-label="更新日志"]');
      await dialog.waitFor({ state: 'visible', timeout: 6000 });
      const metrics = await page.evaluate(() => {
        const dialogEl = document.querySelector('[role="dialog"][aria-label="更新日志"]');
        const panel = dialogEl?.querySelector('[data-changelog-panel]');
        const scroll = dialogEl?.querySelector('[data-changelog-scroll]');
        if (!dialogEl || !panel || !scroll) return null;
        const rect = panel.getBoundingClientRect();
        return {
          vh: window.innerHeight,
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          bodyOverflow: getComputedStyle(document.body).overflow,
          htmlOverflow: getComputedStyle(document.documentElement).overflow,
          scrollable: scroll.scrollHeight > scroll.clientHeight,
          overflowY: getComputedStyle(scroll).overflowY,
        };
      });
      assert.ok(metrics, '应能读取弹窗几何信息');
      assert.ok(metrics.top >= 12, `弹窗顶部不应超出视口：${metrics.top}`);
      assert.ok(metrics.bottom <= metrics.vh - 12 + 1, `弹窗底部不应超出视口：${metrics.bottom}/${metrics.vh}`);
      assert.ok(metrics.height <= metrics.vh - 30, `弹窗高度应受最大高度约束：${metrics.height}/${metrics.vh}`);
      assert.equal(metrics.bodyOverflow, 'hidden', '弹窗打开时 body 应禁止滚动');
      assert.equal(metrics.htmlOverflow, 'hidden', '弹窗打开时 html 应禁止滚动');
      assert.equal(metrics.scrollable, true, '内容超出时弹窗内部应可滚动');
      assert.ok(['auto', 'scroll'].includes(metrics.overflowY), `内部滚动容器 overflow-y 应为 auto：${metrics.overflowY}`);

      await dialog.getByRole('button', { name: '知道了' }).click();
      await page.waitForTimeout(250);
      const after = await page.evaluate(() => ({
        bodyOverflow: document.body.style.overflow,
        htmlOverflow: document.documentElement.style.overflow,
      }));
      assert.notEqual(after.bodyOverflow, 'hidden', '关闭弹窗后应恢复 body 滚动');
      assert.notEqual(after.htmlOverflow, 'hidden', '关闭弹窗后应恢复 html 滚动');
    } finally {
      await context.close();
    }
  });

  test('打赏弹窗：微信打赏收款码、充值用户标识与创始版说明', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/', 800);
      await page.getByRole('button', { name: '请 Oozora 喝杯咖啡' }).first().click();
      const dialog = page.locator('[role="dialog"][aria-label="Buy Oozora a coffee"]');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      const text = await dialog.innerText();
      assert.ok(text.includes('微信打赏'), '打赏方式应叫「微信打赏」');
      assert.ok(!text.includes('微信转账'), '不应再出现「微信转账」');
      assert.ok(!text.includes('转账截图'), '不应再要求转账截图');
      await dialog.getByRole('tab', { name: '微信打赏' }).click();
      const qr = dialog.locator('[data-support-wechat-qr]');
      await qr.waitFor({ state: 'visible', timeout: 5000 });
      const src = await qr.getAttribute('src');
      assert.match(src ?? '', /\/support\/wechat-qr\.jpg$/, '应展示收款码图片 /support/wechat-qr.jpg');
      await page.waitForFunction(
        () => {
          const img = document.querySelector('[data-support-wechat-qr]');
          return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
        },
        { timeout: 5000 },
      );
      const bodyText = await dialog.innerText();
      assert.ok(bodyText.includes('微信扫一扫即可打赏'), '微信打赏应提示扫一扫即可打赏');
      assert.ok(!bodyText.includes('添加 Oozora'), '收款码不应再要求添加好友');
      assert.ok(bodyText.includes('支持后可以获得：'), '应展示支持权益说明');
      assert.ok(bodyText.includes('充值用户标识'), '权益应包含充值用户标识');
      assert.ok(bodyText.includes('创始版'), '权益说明应解释创始版');
      assert.ok(bodyText.includes('不支持通过打赏获得'), '应说明创始版不随打赏发放');
    } finally {
      await context.close();
    }
  });

  test('截图识别弹窗取消后再打开不残留上一张图片', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/library', 800);
      await page.getByRole('button', { name: '截图识别导入' }).click();
      const dialog = page.locator('[role="dialog"][aria-labelledby="shot-title"]');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      await dialog.locator('input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: png });
      await dialog.locator('img[alt="待识别的牌局截图预览"]').waitFor({ state: 'visible', timeout: 8000 });
      await dialog.getByRole('button', { name: '取消' }).click();
      await page.waitForTimeout(250);
      assert.equal(await page.locator('[role="dialog"][aria-labelledby="shot-title"]').count(), 0, '取消后弹窗应关闭');

      await page.getByRole('button', { name: '截图识别导入' }).click();
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(300);
      assert.equal(await dialog.locator('img[alt="待识别的牌局截图预览"]').count(), 0, '重新打开不应残留上一张图片');
      assert.equal(await dialog.getByRole('button', { name: '开始识别' }).isDisabled(), true, '未选择图片时开始识别应禁用');
    } finally {
      await context.close();
    }
  });

  test('截图识别弹窗即使保存过自定义 Key 也能看到并切换内置模型', async () => {
    const { context, page } = await openPage(browser);
    try {
      await context.addInitScript(() => {
        try {
          localStorage.setItem(
            'bd-vision-settings',
            JSON.stringify({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-e2e-saved-key' }),
          );
        } catch {
          /* ignore */
        }
      });
      await goto(page, '/library', 800);
      await page.getByRole('button', { name: '截图识别导入' }).click();
      const dialog = page.locator('[role="dialog"][aria-labelledby="shot-title"]');
      await dialog.waitFor({ state: 'visible', timeout: 6000 });
      await dialog.locator('[data-vision-model-picker] select').waitFor({ state: 'visible', timeout: 6000 });
      assert.equal(await dialog.locator('[data-vision-source="builtin"]').getAttribute('aria-pressed'), 'true');
      const options = await dialog.locator('[data-vision-model-picker] select option').allTextContents();
      assert.ok(options.length >= 1 && options.some((t) => /GLM/i.test(t)), `应列出内置视觉模型：${options.join(', ')}`);
      assert.ok((await dialog.locator('[data-vision-quota]').innerText()).includes('今日剩余'));

      await dialog.locator('[data-vision-source="custom"]').click();
      await dialog.locator('[data-vision-custom-settings]').waitFor({ state: 'visible' });
      assert.equal(await dialog.locator('[data-vision-model-picker]').count(), 0);
      await dialog.locator('[data-vision-source="builtin"]').click();
      await dialog.locator('[data-vision-model-picker]').waitFor({ state: 'visible' });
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
      assert.ok(hegongText.includes('合工之家空间'), '应进入合工之家空间');
      assert.match(hegongText, /个牌集|个人牌集/, '合工之家空间应展示牌集列表（线上可能只有个人牌集）');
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


describe('ICP 备案与移动端提示', () => {
  test('页脚展示 ICP 备案号并链接到工信部备案系统', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/', 800);
      const beian = page.locator('a[data-beian]').first();
      await beian.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal((await beian.textContent())?.trim(), '皖ICP备2025094591号-2');
      assert.equal(await beian.getAttribute('href'), 'https://beian.miit.gov.cn/');
    } finally {
      await context.close();
    }
  });

  test('移动端点按按钮不弹悬浮提示，桌面端鼠标悬停仍显示', async () => {
    const mobile = await openPage(browser, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      const { page } = mobile;
      await goto(page, '/', 900);
      const menuBtn = page.locator('button[aria-label="打开导航菜单"]');
      assert.equal(await menuBtn.getAttribute('title'), null, '菜单按钮不应再带「打开导航菜单」提示');
      await menuBtn.tap();
      await page.waitForTimeout(400);
      assert.equal(await page.locator('[role="tooltip"]').count(), 0, '移动端点按菜单按钮不应弹提示');
      const themeBtn = page.locator('button[aria-label^="切换到"]').first();
      await themeBtn.tap();
      await page.waitForTimeout(400);
      assert.equal(await page.locator('[role="tooltip"]').count(), 0, '移动端点按带 title 的按钮也不应弹提示');
    } finally {
      await mobile.context.close();
    }

    const desktop = await openPage(browser);
    try {
      const { page } = desktop;
      await goto(page, '/', 900);
      const themeBtn = page.locator('button[aria-label^="切换到"]').first();
      await themeBtn.hover();
      await page.waitForTimeout(450);
      const tip = await page.evaluate(() => document.querySelector('[role="tooltip"]')?.textContent?.trim() || '');
      assert.match(tip, /主题/, '桌面端鼠标悬停仍应显示提示');
    } finally {
      await desktop.context.close();
    }
  });
});
