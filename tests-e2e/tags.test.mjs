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

describe('牌例标签检索', () => {
  test('导航有标签入口，按标签找牌例与后台牌局管理均可按标签筛选', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    const boardId = 8461;
    let originalTags = null;
    try {
      await goto(page, '/admin', 800);
      const pwInput = page.locator('input[type="password"]');
      if (await pwInput.count()) {
        await pwInput.fill(password);
        await page.getByRole('button', { name: '登录', exact: true }).click();
      }
      await page.getByRole('button', { name: '空间管理' }).waitFor({ state: 'visible', timeout: 15000 });

      // 记录并临时给 8461 打上「无将后续进程」标签
      originalTags = await page.evaluate(async (id) => {
        const res = await fetch(`/api/boards/${id}/tags`, { cache: 'no-store' });
        const json = await res.json();
        return (json.tags ?? []).map((t) => t.slug);
      }, boardId);
      const saved = await page.evaluate(
        async ({ id }) => {
          const res = await fetch(`/api/boards/${id}/tags`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tags: ['nt-continuation', 'declarer-play'] }),
          });
          return { status: res.status, json: await res.json().catch(() => ({})) };
        },
        { id: boardId },
      );
      assert.equal(saved.status, 200, `管理员应能给牌局打标：${JSON.stringify(saved.json)}`);

      // 导航有「标签」入口
      await goto(page, '/', 700);
      assert.ok((await page.locator('header nav a[href="/tags"]').count()) > 0, '顶栏应显示「标签」入口');

      // 标签检索页：未选标签时列出已打标牌局
      await goto(page, '/tags', 900);
      const pageText = await page.locator('body').innerText();
      assert.ok(pageText.includes('按标签找牌例'), '检索页标题应为「按标签找牌例」');
      const ntChip = page.locator('[data-tag-chip="nt-continuation"]');
      await ntChip.waitFor({ state: 'visible', timeout: 8000 });
      assert.ok((await ntChip.innerText()).includes('无将后续进程'), '标签筛选应展示标签名称');
      const boardCard = page.locator(`[data-tag-search-board="${boardId}"]`);
      await boardCard.waitFor({ state: 'visible', timeout: 8000 });
      assert.ok((await boardCard.innerText()).includes('无将后续进程'), '检索结果卡片应展示已打标签');
      assert.ok((await boardCard.innerText()).includes('坐庄'), '检索结果卡片应展示全部已打标签');

      // 点击标签进行筛选（多选 AND）
      await ntChip.click();
      await page.waitForURL(/\/tags\?tags=nt-continuation/, { timeout: 8000 });
      await page.locator('[data-tag-chip="nt-continuation"][data-active="true"]').waitFor({ state: 'visible', timeout: 8000 });
      await page.locator(`[data-tag-search-board="${boardId}"]`).waitFor({ state: 'visible', timeout: 8000 });
      const activeText = await page.locator('body').innerText();
      assert.ok(activeText.includes('已选 1 个标签（需同时满足）'), '应显示当前筛选的 AND 语义提示');

      await page.locator('[data-tag-chip="declarer-play"]').click();
      await page.waitForURL(/\/tags\?tags=nt-continuation%2Cdeclarer-play|\/tags\?tags=nt-continuation,declarer-play/, { timeout: 8000 });
      await page.locator(`[data-tag-search-board="${boardId}"]`).waitFor({ state: 'visible', timeout: 8000 });
      const bothText = await page.locator('body').innerText();
      assert.ok(bothText.includes('已选 2 个标签（需同时满足）'), '应显示已选 2 个标签');
      assert.ok(bothText.includes('找到'), '应显示命中数量');

      // 牌局概览中的标签可点击回到检索页
      await goto(page, `/boards/${boardId}`, 1200);
      await page.getByRole('tab', { name: '概览' }).first().click();
      await page.waitForTimeout(500);
      const tagLink = page.locator('[data-board-tag-link="nt-continuation"]');
      await tagLink.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await tagLink.getAttribute('href'), '/tags?tags=nt-continuation', '概览标签应链接到按标签检索页');

      // 轮次页展示牌局标签
      await goto(page, `/boards/${boardId}`, 1000);
      const backHref = await page.locator('a[href^="/rounds/"]').first().getAttribute('href');
      if (backHref) {
        await goto(page, backHref, 900);
        const roundText = await page.locator('body').innerText();
        assert.ok(roundText.includes('无将后续进程'), '轮次页牌局卡片应展示标签');
      }

      // 后台牌局管理：标签列 + 按标签筛选
      await goto(page, '/admin', 900);
      await page.getByRole('button', { name: '牌局管理' }).click();
      await page.waitForTimeout(900);
      const tagFilter = page.locator('select[aria-label="按标签筛选"]');
      await tagFilter.waitFor({ state: 'visible', timeout: 8000 });
      const filterOptions = await tagFilter.locator('option').allTextContents();
      assert.ok(filterOptions.includes('无将后续进程'), `标签筛选应有标签选项：${filterOptions.join(' / ')}`);
      await tagFilter.selectOption({ label: '无将后续进程' });
      await page.waitForFunction(
        (id) => Boolean(document.querySelector(`[data-admin-board-tag="nt-continuation"]`)),
        boardId,
        { timeout: 10000 },
      );
      const adminText = await page.locator('body').innerText();
      assert.ok(adminText.includes('无将后续进程'), '后台牌局管理应展示标签');
      const filteredRows = await page.evaluate(async () => {
        const res = await fetch('/api/admin/boards?tag=nt-continuation&limit=200', { cache: 'no-store' });
        return res.json();
      });
      assert.ok(filteredRows.ok && filteredRows.total >= 1, '后台接口应支持按标签筛选');
      assert.ok(
        filteredRows.rows.every((r) => (r.tags ?? []).some((t) => t.slug === 'nt-continuation')),
        '按标签筛选返回的每行都应包含该标签',
      );
      assert.ok((await page.locator('select[aria-label="按标签筛选"]').inputValue()) === 'nt-continuation');
    } finally {
      if (originalTags) {
        await page
          .evaluate(
            async ({ id, tags }) => {
              await fetch(`/api/boards/${id}/tags`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tags }),
              });
            },
            { id: boardId, tags: originalTags },
          )
          .catch(() => {});
      }
      await context.close();
    }
  });
});
