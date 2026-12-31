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
      for (const name of ['专业赛事空间', 'Oozora空间', '合工之家空间']) {
        assert.ok(spaceOptions.includes(name), `空间下拉应包含内置空间「${name}」：${spaceOptions.join(' / ')}`);
      }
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

  test('后台编辑与打标均为弹窗：模型目录按提供方分组，用户/空间/标签/牌例标签弹窗可用', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    const slug = `e2e-temp-${String(Date.now()).slice(-6)}`;
    const tempSpaceSlug = `e2e-space-${String(Date.now()).slice(-6)}`;
    try {
      await goto(page, '/admin', 800);
      const pwInput = page.locator('input[type="password"]');
      if (await pwInput.count()) {
        await pwInput.fill(password);
        await page.getByRole('button', { name: '登录', exact: true }).click();
      }
      await page.getByRole('button', { name: 'AI 与额度' }).waitFor({ state: 'visible', timeout: 15000 });

      // 1. 可选模型目录按 provider 分组
      await page.getByRole('button', { name: 'AI 与额度' }).click();
      await page.waitForTimeout(900);
      const groups = await page.locator('[data-ai-model-group]').evaluateAll((els) =>
        els.map((el) => ({
          provider: el.getAttribute('data-ai-model-group'),
          models: Array.from(el.querySelectorAll('[data-ai-model-row]')).map((m) => m.getAttribute('data-ai-model-row')),
        })),
      );
      assert.ok(groups.length >= 2, `模型目录应按提供方分组：${JSON.stringify(groups)}`);
      assert.ok(groups.every((g) => g.models.length > 0), `每个提供方分组应有模型：${JSON.stringify(groups)}`);
      const providers = groups.map((g) => g.provider);
      assert.ok(providers.includes('zhipu') && providers.includes('deepseek'), `分组应包含智谱与 DeepSeek：${providers.join(' / ')}`);

      // 1.1 全站兜底：截图识别 / AI 对话分别设上限，并有跨功能总上限
      const globalCard = page.locator('[data-ai-global-fallback]');
      await globalCard.waitFor({ state: 'visible', timeout: 8000 });
      const globalText = await globalCard.innerText();
      for (const word of ['全站兜底', '截图识别 / 天', 'AI 对话 / 天', '总上限 / 天', '今日 DeepSeek 总计']) {
        assert.ok(globalText.includes(word), `全站兜底卡片应包含「${word}」：${globalText}`);
      }

      // 1.2 牌集管理按空间筛选
      await page.getByRole('button', { name: '牌集管理' }).click();
      await page.waitForTimeout(700);
      const spaceFilter = page.locator('select[title="按空间筛选"]');
      await spaceFilter.waitFor({ state: 'visible', timeout: 8000 });
      const filterOptions = await spaceFilter.locator('option').allTextContents();
      assert.ok(filterOptions[0] === '全部空间' && filterOptions.length >= 2, `按空间筛选应有全部空间与内置空间：${filterOptions}`);
      const darkSelectStyle = await page.evaluate(() => {
        const root = document.documentElement;
        const prev = root.dataset.theme;
        root.dataset.theme = 'dark';
        const select = document.querySelector('select[title="按空间筛选"]');
        const option = select?.querySelector('option');
        const optionStyle = option ? getComputedStyle(option) : null;
        const scheme = getComputedStyle(root).colorScheme;
        root.dataset.theme = prev || 'light';
        return { scheme, optionBg: optionStyle?.backgroundColor, optionColor: optionStyle?.color };
      });
      assert.ok(darkSelectStyle.scheme.includes('dark'), `暗色主题应声明 color-scheme: dark：${darkSelectStyle.scheme}`);
      assert.notEqual(darkSelectStyle.optionBg, 'rgba(0, 0, 0, 0)', '暗色主题下空间筛选选项应有不透明背景，避免下拉选项不可见');
      const pickValue = await spaceFilter.locator('option').nth(1).getAttribute('value');
      await spaceFilter.selectOption(pickValue);
      await page.waitForTimeout(400);
      const filteredSpaces = await page.locator('[data-collection-space]').evaluateAll((els) => els.map((el) => el.getAttribute('data-collection-space')));
      assert.ok(filteredSpaces.length > 0, '按空间筛选后应有牌集');
      assert.ok(filteredSpaces.every((v) => v === pickValue), `筛选结果应只包含所选空间：${filteredSpaces} vs ${pickValue}`);
      await spaceFilter.selectOption('');
      await page.waitForTimeout(300);

      // 1.3 赞赏墙编辑为弹窗：锁定滚动、Esc 关闭
      await page.getByRole('button', { name: '赞赏墙' }).click();
      await page.waitForTimeout(800);
      const supporterEdit = page.getByRole('button', { name: '编辑', exact: true }).first();
      await supporterEdit.waitFor({ state: 'visible', timeout: 8000 });
      await supporterEdit.click();
      const supporterModal = page.locator('[data-supporter-editor]');
      await supporterModal.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await supporterModal.getAttribute('role'), 'dialog', '赞赏者编辑应为弹窗');
      assert.match(await supporterModal.innerText(), /编辑赞赏者：/, '赞赏者弹窗标题应显示当前名称');
      assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden', '赞赏者弹窗打开时应锁定底层滚动');
      await page.keyboard.press('Escape');
      await supporterModal.waitFor({ state: 'hidden', timeout: 5000 });
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden', '关闭赞赏者弹窗后应恢复底层滚动');

      // 2. 牌例标签：新建/编辑/删除均通过弹窗
      await page.getByRole('button', { name: '牌例标签' }).click();
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: '新建标签' }).click();
      const tagModal = page.locator('[data-admin-tag-modal]');
      await tagModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await tagModal.getAttribute('role'), 'dialog', '标签新建应为弹窗');
      const slugInput = tagModal.getByRole('textbox', { name: /标签标识/ });
      const nameInput = tagModal.getByRole('textbox', { name: /名称/ });
      await slugInput.fill(slug);
      await nameInput.fill('E2E 临时标签');
      await tagModal.getByRole('button', { name: '创建标签' }).click();
      await tagModal.waitFor({ state: 'hidden', timeout: 8000 });
      const tagRow = page.locator(`[data-admin-tag-row="${slug}"]`);
      await tagRow.waitFor({ state: 'visible', timeout: 8000 });

      await tagRow.getByRole('button', { name: '编辑' }).click();
      await tagModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await slugInput.isDisabled(), true, '编辑标签时 slug 应禁用');
      await nameInput.fill('E2E 临时标签改');
      await tagModal.getByRole('button', { name: '保存修改' }).click();
      await tagModal.waitFor({ state: 'hidden', timeout: 8000 });
      assert.ok((await tagRow.innerText()).includes('E2E 临时标签改'), '编辑后标签名称应更新');

      page.once('dialog', (d) => void d.accept());
      await tagRow.getByRole('button', { name: '删除' }).click();
      await tagRow.waitFor({ state: 'detached', timeout: 8000 });

      // 3. 用户编辑弹窗
      await page.getByRole('button', { name: '用户管理' }).click();
      await page.waitForTimeout(900);
      const userRow = page.locator('[data-admin-users-list] li').first();
      await userRow.waitFor({ state: 'visible', timeout: 8000 });
      await userRow.getByRole('button', { name: '编辑' }).click();
      const userModal = page.locator('[data-admin-user-modal]');
      await userModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await userModal.getAttribute('role'), 'dialog', '用户编辑应为弹窗');
      const userModalText = await userModal.innerText();
      for (const word of ['用户类型与身份', '主空间与所属空间', '手机号', '账号状态', '重置密码', '删除用户']) {
        assert.ok(userModalText.includes(word), `用户编辑弹窗应包含「${word}」`);
      }
      const phoneInput = userModal.locator('[data-admin-user-phone-input]');
      assert.equal(await phoneInput.inputValue().then((v) => /^1[3-9]\d{9}$/.test(v) || v === ''), true, '手机号输入框应回填当前手机号');
      assert.equal(await userModal.locator('[data-admin-user-phone-save]').count(), 1, '应有保存手机号按钮');
      assert.equal(await userModal.locator('[data-admin-user-delete]').count(), 1, '应有删除用户按钮');
      await page.keyboard.press('Escape');
      await userModal.waitFor({ state: 'hidden', timeout: 5000 });

      // 4. 空间编辑弹窗
      await page.getByRole('button', { name: '空间管理' }).click();
      await page.waitForTimeout(900);
      const spaceCard = page.locator('[data-admin-space-card]').first();
      await spaceCard.waitFor({ state: 'visible', timeout: 8000 });
      await spaceCard.getByRole('button', { name: '编辑空间' }).click();
      const spaceModal = page.locator('[data-admin-space-modal]');
      await spaceModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await spaceModal.getAttribute('role'), 'dialog', '空间编辑应为弹窗');
      assert.equal(await spaceModal.getByRole('switch').count(), 3, '空间编辑弹窗应有 3 个开关');
      const spaceModalText = await spaceModal.innerText();
      for (const word of ['关联牌集', '空间成员', '保存设置']) {
        assert.ok(spaceModalText.includes(word), `空间编辑弹窗应包含「${word}」`);
      }
      for (const word of ['删除空间']) {
        assert.ok(spaceModalText.includes(word), `空间编辑弹窗应包含「${word}」`);
      }
      await spaceModal.getByRole('button', { name: '关闭', exact: true }).click();
      await spaceModal.waitFor({ state: 'hidden', timeout: 5000 });

      // 4.1 新建空间弹窗：创建后在列表可见，再通过编辑弹窗删除
      await page.getByRole('button', { name: '新建空间' }).click();
      const createSpaceModal = page.locator('[data-admin-space-create-modal]');
      await createSpaceModal.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await createSpaceModal.getAttribute('role'), 'dialog', '新建空间应为弹窗');
      assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden', '新建空间弹窗打开时应锁定底层滚动');
      await createSpaceModal.locator('[data-admin-space-title-input]').fill('E2E 临时空间');
      await createSpaceModal.locator('[data-admin-space-slug-input]').fill(tempSpaceSlug);
      await createSpaceModal.locator('[data-admin-space-create-submit]').click();
      await createSpaceModal.waitFor({ state: 'hidden', timeout: 8000 });
      await page.waitForTimeout(900);
      const tempSpaceCard = page.locator('[data-admin-space-card]').filter({ hasText: tempSpaceSlug });
      await tempSpaceCard.waitFor({ state: 'visible', timeout: 8000 });
      await tempSpaceCard.getByRole('button', { name: '编辑空间' }).click();
      await spaceModal.waitFor({ state: 'visible', timeout: 8000 });
      const deleteSpaceBtn = spaceModal.locator('[data-admin-space-delete]');
      assert.equal(await deleteSpaceBtn.isDisabled(), false, '新建的空空间应可删除');
      page.once('dialog', (d) => void d.accept());
      await deleteSpaceBtn.click();
      await spaceModal.waitFor({ state: 'hidden', timeout: 8000 });
      await page.waitForTimeout(900);
      assert.equal(
        await page.locator('[data-admin-space-card]').filter({ hasText: tempSpaceSlug }).count(),
        0,
        '删除空间后空间卡片应消失',
      );

      // 5. 牌局打标签弹窗：顶部入口与概览「编辑标签」打开同一弹窗
      await goto(page, '/boards/8461', 1200);
      const tagButton = page.locator('[data-board-tags-button]');
      await tagButton.waitFor({ state: 'visible', timeout: 10000 });
      await tagButton.click();
      const boardModal = page.locator('[data-board-tags-modal]');
      await boardModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await boardModal.getAttribute('role'), 'dialog', '打标签应为弹窗');
      assert.ok((await boardModal.locator('button[aria-pressed]').count()) >= 6, '打标弹窗应列出默认标签');
      await page.keyboard.press('Escape');
      await boardModal.waitFor({ state: 'hidden', timeout: 5000 });

      await page.getByRole('tab', { name: '概览' }).first().click();
      await page.waitForTimeout(500);
      const editTags = page.locator('[data-board-tags-edit]').first();
      await editTags.waitFor({ state: 'visible', timeout: 8000 });
      await editTags.click();
      await boardModal.waitFor({ state: 'visible', timeout: 8000 });
      await boardModal.getByRole('button', { name: '取消' }).click();
      await boardModal.waitFor({ state: 'hidden', timeout: 5000 });
    } finally {
      // 失败时通过接口清理临时标签与临时空间
      await page
        .evaluate(async ([s, spaceSlug]) => {
          const list = await (await fetch('/api/admin/tags', { cache: 'no-store' })).json().catch(() => ({}));
          const target = (list.tags || []).find((x) => x.slug === s);
          if (target) await fetch(`/api/admin/tags?id=${target.id}`, { method: 'DELETE' });
          const spacesJson = await (await fetch('/api/admin/spaces', { cache: 'no-store' })).json().catch(() => ({}));
          const temp = (spacesJson.spaces || []).find((x) => x.slug === spaceSlug);
          if (temp) await fetch(`/api/admin/spaces/${temp.id}`, { method: 'DELETE' });
        }, [slug, tempSpaceSlug])
        .catch(() => {});
      await context.close();
    }
  });

  test('访问统计展示登录用户信息与活跃度', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/admin', 800);
      const pwInput = page.locator('input[type="password"]');
      if (await pwInput.count()) {
        await pwInput.fill(password);
        await page.locator('button[type="submit"]').click();
      }
      await page.getByRole('button', { name: '访问统计' }).waitFor({ state: 'visible', timeout: 15000 });
      // 登录状态下访问公开页，埋点应由服务端会话关联到当前账号
      await goto(page, '/spaces', 1200);
      await page.waitForTimeout(500);
      await goto(page, '/admin', 800);
      await page.getByRole('button', { name: '访问统计' }).click();
      const usersCard = page.locator('[data-analytics-users]');
      await usersCard.waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForTimeout(600);
      const cardText = await usersCard.innerText();
      assert.match(cardText, /登录用户活跃度/);
      assert.match(cardText, /活跃\s*\d+\/7\s*天/, '应展示用户活跃天数');
      const rows = await page.locator('[data-analytics-user-row]').allInnerTexts();
      assert.ok(rows.some((r) => r.includes('站点管理员') || r.includes('@admin')), `活跃用户列表应包含当前登录管理员：${rows.join(' | ')}`);
      const recentUsers = await page.locator('[data-recent-user]').allInnerTexts();
      assert.ok(
        recentUsers.some((x) => x.includes('站点管理员')),
        `最近访问应展示登录用户而不是匿名访客：${recentUsers.join(' | ')}`,
      );
      const pageText = await page.locator('body').innerText();
      assert.ok(pageText.includes('登录用户浏览'), '概览卡片应包含登录用户浏览数据');
    } finally {
      await context.close();
    }
  });
});
