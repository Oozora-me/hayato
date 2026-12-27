import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_URL, clickBidPad, goto, launchBrowser, openPage } from './helpers.mjs';

let browser;

before(async () => {
  browser = await launchBrowser();
});

after(async () => {
  await browser?.close();
});

describe('牌局工作台', () => {
  test('遮挡手牌按钮在牌桌内，可遮挡/恢复并跨刷新保持', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/boards/8461');

      // 按钮必须在牌桌（.bt）内部，而不是顶部操作栏
      const placement = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button[aria-label="遮挡玩家手牌"]'));
        return btns.map((b) => Boolean(b.closest('.bt')));
      });
      assert.equal(placement.length, 1, '应只有一个遮挡手牌按钮');
      assert.equal(placement[0], true, '遮挡手牌按钮应位于牌桌内部');

      await page.locator('button[aria-label="遮挡玩家手牌"]').click();
      const dialog = page.locator('[role="dialog"][aria-label="遮挡玩家手牌"]');
      await dialog.waitFor({ state: 'visible' });
      await dialog.locator('button').filter({ hasText: '东家' }).click();
      await page.waitForTimeout(300);

      const masked = await page.evaluate(() => {
        const e = document.querySelector('.bt-pos-E');
        return {
          masked: e?.className.includes('is-masked'),
          text: e?.innerText.includes('手牌已遮挡'),
          hasHcp: Boolean(e?.querySelector('.bt-hcp')),
          buttons: e?.querySelectorAll('button').length,
        };
      });
      assert.deepEqual(masked, { masked: true, text: true, hasHcp: false, buttons: 0 });

      // 菜单 Esc 关闭
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      assert.equal(await dialog.count(), 0, 'Esc 后遮挡菜单应关闭');

      // 刷新后保持遮挡
      await goto(page, '/boards/8461');
      const persisted = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.bt-hand.is-masked')).map((el) => el.className.match(/bt-pos-([NESW])/)?.[1]),
      );
      assert.deepEqual(persisted, ['E']);

      // 全部显示
      await page.locator('button[aria-label="遮挡玩家手牌"]').click();
      await page.locator('[role="dialog"][aria-label="遮挡玩家手牌"] button').filter({ hasText: '全部显示' }).click();
      await page.waitForTimeout(250);
      const remaining = await page.locator('.bt-hand.is-masked').count();
      assert.equal(remaining, 0, '全部显示后不应有遮挡手牌');
    } finally {
      await page.evaluate(() => localStorage.removeItem('bd-masked-seats')).catch(() => undefined);
      await context.close();
    }
  });

  test('投屏模式牌桌内可遮挡手牌，Esc 先关菜单再退出投屏', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/boards/8461');
      await page.locator('button[aria-label="投屏演示"]').first().click();
      await page.waitForTimeout(700);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.present), '1');

      const inBoard = await page.evaluate(() => {
        const btn = document.querySelector('button[aria-label="遮挡玩家手牌"]');
        return Boolean(btn && btn.closest('.bt'));
      });
      assert.equal(inBoard, true, '投屏模式下遮挡按钮也应在牌桌上');

      await page.locator('button[aria-label="遮挡玩家手牌"]').click();
      await page.locator('[role="dialog"][aria-label="遮挡玩家手牌"] button').filter({ hasText: '西家' }).click();
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.bt-pos-W.is-masked').count(), 1);

      // 遮挡后投屏右侧「双明手」面板也不展示结果
      const presentDd = await page.evaluate(() => {
        const aside = document.querySelector('aside');
        return {
          text: aside?.innerText.replace(/\s+/g, ' ') || '',
          tables: aside?.querySelectorAll('table').length ?? 0,
          badges: document.querySelectorAll('.bt-rank-delta').length,
        };
      });
      assert.match(presentDd.text, /手牌遮挡中.*已隐藏双明手结果/);
      assert.equal(presentDd.tables, 0, '遮挡时不应出现双明手墩数表');
      assert.equal(presentDd.badges, 0, '遮挡时牌桌不应出现双明手徽标');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      assert.equal(await page.locator('[role="dialog"][aria-label="遮挡玩家手牌"]').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.present), '1', '第一次 Esc 只关菜单');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(350);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.present), undefined, '第二次 Esc 退出投屏');
    } finally {
      await page.evaluate(() => localStorage.removeItem('bd-masked-seats')).catch(() => undefined);
      await context.close();
    }
  });

  test('编辑器仅保留牌型/叫牌，4♣ 庄家 E 保存演示后首攻为 S', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/boards/8461?edit=1', 1000);

      const tabs = await page.evaluate(() =>
        Array.from(document.querySelectorAll('aside button'))
          .map((b) => b.textContent?.replace(/\s+/g, ' ').trim() || '')
          .filter((t) => /^(牌型|叫牌|打牌|标签)/.test(t)),
      );
      assert.ok(tabs.some((t) => t.startsWith('牌型')), '应有牌型页签');
      assert.ok(tabs.some((t) => t.startsWith('叫牌')), '应有叫牌页签');
      assert.ok(!tabs.some((t) => t.startsWith('打牌')), '不应有打牌页签');
      assert.ok(!tabs.some((t) => t === '标签'), '不应有标签页签');

      await page.getByRole('button', { name: /^叫牌/ }).first().click();
      await page.waitForTimeout(300);
      // 原牌局可能有叫牌（需要清空），也可能本来就是空叫牌（不同数据源 id 内容可能不同）
      const cleared = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '清空');
        if (!btn) return 'missing';
        if (btn.disabled) return 'disabled';
        btn.click();
        return 'clicked';
      });
      assert.ok(['clicked', 'disabled', 'missing'].includes(cleared), '清空按钮状态应正常');
      await page.waitForTimeout(300);

      // 起始 N：N Pass、E 1♣、S Pass、W 4♣、N/E/S Pass → 4♣ 庄家 E
      for (const bid of ['Pass', '1♣', 'Pass', '4♣', 'Pass', 'Pass', 'Pass']) {
        const ok = await clickBidPad(page, bid);
        assert.equal(ok, true, `叫品 ${bid} 应可点击`);
      }
      await page.waitForTimeout(300);

      const asideText = await page.evaluate(() => document.querySelector('aside')?.innerText.replace(/\s+/g, ' ') || '');
      assert.match(asideText, /4♣/, '编辑后应推导出 4♣ 定约');
      assert.match(asideText, /庄家\s*E|E\s*主打/, '编辑后庄家应为 E');

      await page.getByRole('button', { name: '保存演示' }).click();
      await page.waitForTimeout(1000);

      // 保存演示（序列化→重新解析）后，无出牌记录时分析模式首攻应为庄家左手 S
      await page.waitForFunction(() => document.querySelectorAll('.bt-pos-S .bt-rank-delta').length > 0, null, {
        timeout: 15000,
      });
      const result = await page.evaluate(() => ({
        activeSeat: document.querySelector('.bt-hand.is-active')?.className.match(/bt-pos-([NESW])/)?.[1] ?? null,
        declarerSeat: document.querySelector('.bt-hand.is-declarer')?.className.match(/bt-pos-([NESW])/)?.[1] ?? null,
        sBadges: document.querySelectorAll('.bt-pos-S .bt-rank-delta').length,
      }));
      assert.equal(result.declarerSeat, 'E');
      assert.equal(result.activeSeat, 'S', '首攻高亮应在 S（庄家 E 的左手）');
      assert.ok(result.sBadges > 0, 'S 的手牌应显示双明手候选徽标');

      // 遮挡一家手牌后：即便仍处于分析模式，也要隐藏所有双明手结果
      await page.locator('button[aria-label="遮挡玩家手牌"]').click();
      await page.locator('[role="dialog"][aria-label="遮挡玩家手牌"] button').filter({ hasText: '北家' }).click();
      await page.waitForTimeout(400);
      const maskedState = await page.evaluate(() => ({
        badges: document.querySelectorAll('.bt-rank-delta').length,
        pending: document.querySelectorAll('.bt-rank-delta.is-pending, .is-pending').length,
        notice:
          Array.from(document.querySelectorAll('span, div'))
            .filter((el) => !el.closest('aside'))
            .map((el) => el.textContent?.trim() || '')
            .find((t) => t.includes('手牌遮挡中') && t.includes('已隐藏双明手结果')) || '',
        hintsDisabled: document.querySelector('button[aria-label="双明手结果开关"]')?.getAttribute('aria-disabled'),
      }));
      assert.equal(maskedState.badges, 0, '遮挡时牌桌不应显示双明手徽标');
      assert.equal(maskedState.pending, 0, '遮挡时不应显示双明手计算占位');
      assert.ok(maskedState.notice.includes('手牌遮挡中'), '应显示已隐藏双明手结果的提示');
      assert.equal(maskedState.hintsDisabled, 'true', '遮挡时双明手结果开关应禁用');

      // 右侧「双明手」面板显示隐藏占位，不出现墩数表
      await page.getByRole('tab', { name: /双明手/ }).first().click();
      await page.waitForTimeout(300);
      const ddMasked = await page.evaluate(() => {
        const aside = document.querySelector('aside');
        return {
          text: aside?.innerText.replace(/\s+/g, ' ') || '',
          tables: aside?.querySelectorAll('table').length ?? 0,
        };
      });
      assert.match(ddMasked.text, /手牌遮挡中.*已隐藏双明手结果/);
      assert.equal(ddMasked.tables, 0, '遮挡时双明手面板不应出现墩数表');

      // 取消遮挡后：结果自动恢复
      await page.locator('button[aria-label="遮挡玩家手牌"]').click();
      await page.locator('[role="dialog"][aria-label="遮挡玩家手牌"] button').filter({ hasText: '全部显示' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.bt-rank-delta').length > 0, null, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector('aside')?.querySelectorAll('table').length ?? 0) > 0, null, {
        timeout: 15000,
      });
      const restored = await page.evaluate(() => ({
        badges: document.querySelectorAll('.bt-rank-delta').length,
        notice: document.querySelector('aside')?.innerText.includes('手牌遮挡中') ?? false,
        hintsDisabled: document.querySelector('button[aria-label="双明手结果开关"]')?.getAttribute('aria-disabled'),
      }));
      assert.ok(restored.badges > 0, '取消遮挡后双明手徽标应恢复');
      assert.equal(restored.notice, false, '取消遮挡后不应再显示遮挡提示');
      assert.notEqual(restored.hintsDisabled, 'true', '取消遮挡后双明手结果开关应恢复可用');
    } finally {
      await context.close();
    }
  });

  test('双明手表格点击格子直接按假设定约开始出牌分析', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/boards/8461', 1000);
      await page.getByRole('tab', { name: /双明手/ }).first().click().catch(() => undefined);
      const cell = page.locator('[data-dd-denom="NT"][data-dd-seat="E"]');
      await cell.waitFor({ state: 'visible', timeout: 30000 });
      const title = (await cell.getAttribute('title')) || '';
      const matched = /以 (\d+)NT 开始出牌分析（E 主打，首攻 S）/.exec(title);
      assert.ok(matched, `格子 title 应说明假设定约与首攻，实际：${title}`);

      await cell.click();
      await page.waitForTimeout(1200);
      const chip = await page.evaluate(
        () =>
          Array.from(document.querySelectorAll('span'))
            .map((s) => s.textContent?.trim() || '')
            .find((t) => t.startsWith('假设 ')) || '',
      );
      assert.match(chip, new RegExp(`假设 ${matched[1]}NT · E 主打`));

      await page.waitForFunction(() => document.querySelectorAll('.bt-pos-S .bt-rank-delta').length > 0, null, {
        timeout: 20000,
      });
      const state = await page.evaluate(() => ({
        center: document.querySelector('.bt-center-card')?.innerText.replace(/\n+/g, ' ') || '',
        declarer: document.querySelector('.bt-hand.is-declarer')?.className.match(/bt-pos-([NESW])/)?.[1],
        active: document.querySelector('.bt-hand.is-active')?.className.match(/bt-pos-([NESW])/)?.[1],
        badges: document.querySelectorAll('.bt-pos-S .bt-rank-delta').length,
      }));
      assert.match(state.center, new RegExp(`${matched[1]}NT`));
      assert.match(state.center, /庄家 E/);
      assert.equal(state.declarer, 'E');
      assert.equal(state.active, 'S', '庄家 E 的左手 S 应为首攻并轮到出牌');
      assert.ok(state.badges > 0, 'S 手牌应出现双明手候选结果');

      // 点击候选牌可直接开始推演
      await page.locator('.bt-pos-S .bt-rank-btn').first().click();
      await page.waitForTimeout(700);
      const play = await page.evaluate(() => ({
        trick: document.querySelector('.bt-trick')?.innerText.replace(/\n+/g, ' ') || '',
        active: document.querySelector('.bt-hand.is-active')?.className.match(/bt-pos-([NESW])/)?.[1] ?? null,
        transport:
          Array.from(document.querySelectorAll('div'))
            .map((d) => d.textContent?.replace(/\s+/g, ' ') || '')
            .find((t) => t.includes('推演中') && t.includes('张')) || '',
      }));
      assert.match(play.trick, /第 1 墩/, '出牌后牌桌中央应显示第 1 墩');
      assert.equal(play.active, 'W', '首攻 S 之后轮到左手 W');
      assert.match(play.transport, /1\s*\/\s*52\s*张/, '推演进度应为 1 张（52 张推演线）');
      assert.match(play.transport, /推演中/);

      // 恢复原定约
      await page.getByRole('button', { name: '恢复原定约' }).first().click();
      await page.waitForTimeout(500);
      const chips = await page.evaluate(
        () => Array.from(document.querySelectorAll('span')).filter((s) => s.textContent?.trim().startsWith('假设 ')).length,
      );
      assert.equal(chips, 0, '恢复后假设定约标记应消失');
    } finally {
      await context.close();
    }
  });

  test('全局悬浮提示对普通与 aria-disabled 按钮均可显示', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/boards/8461');

      const editBtn = page.locator('button[title^="编辑牌局"]').first();
      await editBtn.hover();
      await page.waitForTimeout(400);
      let tip = await page.evaluate(() => document.querySelector('[role="tooltip"]')?.textContent?.trim() || '');
      assert.match(tip, /编辑牌局/, '编辑按钮应显示自定义悬浮提示');

      const prevBtn = page.locator('button[aria-label="上一副"]').first();
      await prevBtn.hover();
      await page.waitForTimeout(400);
      tip = await page.evaluate(() => document.querySelector('[role="tooltip"]')?.textContent?.trim() || '');
      assert.match(tip, /已经是第一副/, '禁用态（aria-disabled）的上一副按钮也应显示提示');
    } finally {
      await context.close();
    }
  });
});

describe('AI 接口', () => {
  test('模型列表接口可用，非法请求返回 400 而非 500', async () => {
    const listRes = await fetch(`${BASE_URL}/api/ai/chat`);
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.equal(list.ok, true);
    assert.ok(Array.isArray(list.providers) && list.providers.length >= 1);

    const badRes = await fetch(`${BASE_URL}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'deepseek', messages: [] }),
    });
    assert.equal(badRes.status, 400);
  });

  test('游客 GLM 实际调用返回正文，游客请求 DeepSeek 被权限拒绝', { skip: process.env.E2E_LIVE_AI !== '1' }, async () => {
    const res = await fetch(`${BASE_URL}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'zhipu',
        model: 'glm-4-flash-250414',
        messages: [{ role: 'user', content: '请用一句话点评：4♣ 由 E 主打，首攻 S，双方无局。' }],
      }),
    });
    const json = await res.json().catch(() => ({}));
    assert.equal(res.status, 200, JSON.stringify(json));
    assert.equal(json.ok, true);
    assert.ok(typeof json.content === 'string' && json.content.trim().length > 0, '应返回非空正文');

    const denied = await fetch(`${BASE_URL}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'deepseek',
        messages: [{ role: 'user', content: '游客不应能直接调用 DeepSeek。' }],
      }),
    });
    const deniedJson = await denied.json().catch(() => ({}));
    assert.equal(denied.status, 403, JSON.stringify(deniedJson));
    assert.equal(deniedJson.error, 'MODEL_FORBIDDEN');
  });

  test('AI 点评聊天记录切换标签后保留，请求进行中切走再切回也能收到回复', async () => {
    const { context, page } = await openPage(browser);
    try {
      let postCount = 0;
      await page.route('**/api/ai/chat', async (route) => {
        const req = route.request();
        if (req.method() === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              providers: [
                { id: 'zhipu', label: '智谱 GLM', model: 'GLM-4-Flash', configured: true },
                { id: 'deepseek', label: 'DeepSeek', model: 'deepseek-flash', configured: true },
              ],
              defaultProvider: 'zhipu',
            }),
          });
        }
        postCount += 1;
        await new Promise((resolve) => setTimeout(resolve, postCount === 1 ? 900 : 0));
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            content: postCount === 1 ? '这是切换标签也不会丢失的点评' : '第二轮点评回复',
            provider: 'zhipu',
            providerLabel: '智谱 GLM',
            model: 'GLM-4-Flash',
            fallbackFrom: null,
          }),
        });
      });

      await goto(page, '/boards/8461', 1000);
      await page.getByRole('tab', { name: /AI 点评/ }).first().click();
      await page.getByRole('button', { name: '点评这副牌' }).first().click();
      // 发送后立即切到「叫牌」，模拟请求还没返回就离开
      await page.getByRole('tab', { name: /叫牌/ }).first().click();
      await page.waitForTimeout(1200);
      await page.getByRole('tab', { name: /AI 点评/ }).first().click();
      await page.waitForTimeout(300);
      const firstText = await page.locator('aside').innerText();
      assert.match(firstText, /点评这副牌：叫牌过程是否合理/, '用户提问应保留');
      assert.match(firstText, /这是切换标签也不会丢失的点评/, '切换期间返回的 AI 回复应保留');

      // 回复完成后再切一次标签，记录仍应保留
      await page.getByRole('tab', { name: /叫牌/ }).first().click();
      await page.getByRole('tab', { name: /AI 点评/ }).first().click();
      await page.waitForTimeout(250);
      const secondText = await page.locator('aside').innerText();
      assert.match(secondText, /这是切换标签也不会丢失的点评/, '再次切换后历史回复应保留');
      assert.equal(postCount, 1, '切换标签不应重复发送请求');
    } finally {
      await context.close();
    }
  });
});
