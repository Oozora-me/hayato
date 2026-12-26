import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { goto, launchBrowser, openPage, readAdminPassword } from './helpers.mjs';

let browser;

before(async () => {
  browser = await launchBrowser();
});

after(async () => {
  await browser?.close();
});

describe('管理后台', () => {
  test('登录后牌局管理：顶部翻页、筛选下拉箭头位置统一', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/admin', 1000);
      const pwInput = page.locator('input[type="password"]');
      if (await pwInput.count()) {
        await pwInput.fill(password);
        await page.locator('button[type="submit"]').click();
        await page.waitForTimeout(1200);
      }
      // 默认进入空间管理；切到牌集管理后新建牌集表单可看到三个内置空间
      const collectionsTab = page.getByRole('button', { name: '牌集管理' }).first();
      await collectionsTab.waitFor({ state: 'visible', timeout: 10000 });
      await collectionsTab.click();
      await page.waitForTimeout(600);
      const newBtn = page.getByRole('button', { name: /新建牌集/ }).first();
      await newBtn.waitFor({ state: 'visible', timeout: 10000 });
      await newBtn.click();
      const editorDialog = page.locator('[data-collection-editor]');
      await editorDialog.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await editorDialog.getAttribute('role'), 'dialog', '新建/编辑牌集应为弹窗');
      const spaceSelect = editorDialog.locator('select[title="选择所属空间"]');
      await spaceSelect.waitFor({ state: 'visible' });
      const spaceOptions = await spaceSelect.locator('option').allTextContents();
      assert.deepEqual(spaceOptions, ['专业赛事空间', 'Oozora空间', '合工之家空间']);
      await editorDialog.getByRole('button', { name: '取消' }).click();
      await page.waitForTimeout(300);
      assert.equal(await page.locator('[data-collection-editor]').count(), 0, '取消后弹窗应关闭');

      // 编辑牌集改为弹窗，内容超出时内部滚动、打开时锁定底层滚动，Esc 关闭
      const editBtn = page.getByRole('button', { name: '编辑', exact: true }).first();
      await editBtn.waitFor({ state: 'visible', timeout: 8000 });
      await editBtn.click();
      await page.locator('[data-collection-editor]').waitFor({ state: 'visible', timeout: 5000 });
      const editDialog = page.locator('[data-collection-editor]');
      const editTitle = await editDialog.locator('#collection-editor-title').innerText();
      assert.match(editTitle, /^编辑牌集：/);
      assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden', '弹窗打开时应锁定底层滚动');
      const modalMetrics = await page.evaluate(() => {
        const dialog = document.querySelector('[data-collection-editor]');
        const panel = dialog?.firstElementChild;
        const body = dialog?.querySelector('.overflow-y-auto');
        if (!dialog || !panel || !body) return null;
        const pr = panel.getBoundingClientRect();
        return {
          panelBottom: pr.bottom,
          viewport: window.innerHeight,
          bodyOverflowY: getComputedStyle(body).overflowY,
        };
      });
      assert.ok(modalMetrics && modalMetrics.panelBottom <= modalMetrics.viewport + 1, `编辑弹窗不应超出视口：${JSON.stringify(modalMetrics)}`);
      assert.ok(modalMetrics && ['auto', 'scroll'].includes(modalMetrics.bodyOverflowY), '编辑弹窗内容区应可内部滚动');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(350);
      assert.equal(await page.locator('[data-collection-editor]').count(), 0, 'Esc 应关闭编辑弹窗');
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden', '关闭弹窗后应恢复底层滚动');

      const boardsTab = page.getByRole('button', { name: '牌局管理' }).first();
      await boardsTab.waitFor({ state: 'visible', timeout: 10000 });
      await boardsTab.click();
      await page.waitForTimeout(900);

      const filter = page.locator('select[title="按牌集筛选"]');
      await filter.waitFor({ state: 'visible' });

      // 下拉箭头距 select 右边 17px（right-2.5 + 箭头一半）
      const arrow = await page.evaluate(() => {
        const sel = document.querySelector('select[title="按牌集筛选"]');
        if (!sel) return null;
        const wrap = sel.parentElement;
        const svg = wrap?.querySelector('svg');
        if (!svg) return null;
        const sr = sel.getBoundingClientRect();
        const ar = svg.getBoundingClientRect();
        return Math.abs(ar.left + ar.width / 2 - (sr.right - 17));
      });
      assert.ok(arrow !== null && arrow <= 3, `筛选下拉箭头应距右边约 17px，实际偏差 ${arrow}`);

      // 顶部翻页按钮位于表格上方
      const topPager = page.locator('button[aria-label="下一页"]').first();
      await topPager.waitFor({ state: 'visible' });
      const pagerBox = await topPager.boundingBox();
      const tableBox = await page.locator('table').first().boundingBox();
      assert.ok(pagerBox && tableBox && pagerBox.y < tableBox.y, '翻页按钮应在表格上方');

      const pageIndicator = page.locator('span[title^="共 "]').first();
      const beforeText = (await pageIndicator.textContent())?.trim() || '';
      if (/^1 \/ [2-9]|^1 \/ \d{2,}/.test(beforeText)) {
        await topPager.click();
        await page.waitForTimeout(800);
        const afterText = (await pageIndicator.textContent())?.trim() || '';
        assert.match(afterText, /^2 \/ /, '点击顶部下一页后应到第 2 页');
      }
    } finally {
      await context.close();
    }
  });
});
