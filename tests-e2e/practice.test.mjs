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

async function adminLogin(page) {
  const password = readAdminPassword();
  if (!password) return false;
  await goto(page, '/admin', 1000);
  const pwInput = page.locator('input[type="password"]');
  if (await pwInput.count()) {
    await pwInput.fill(password);
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(1200);
  }
  return true;
}

async function clickEnabled(page, name) {
  const btn = page.getByTestId('call-pad').getByRole('button', { name, exact: true }).first();
  if (!(await btn.count()) || (await btn.isDisabled())) return false;
  await btn.click();
  await page.waitForTimeout(160);
  if (await page.getByTestId('call-confirm-dialog').count()) {
    await page.getByTestId('call-confirm-accept').click();
    await page.waitForTimeout(220);
  } else {
    await page.waitForTimeout(80);
  }
  return true;
}

/** 用户回合任意叫：优先 1♣，其次 Pass，再退而求其次点任一可用叫品 */
async function makeAnyCall(page) {
  for (const name of ['1♣', 'Pass', '1♦', '1♥', '1♠', '1NT', '2♣', '2♦', '2♥', '2♠', '2NT', '3♣']) {
    if (await clickEnabled(page, name)) return name;
  }
  return null;
}

async function startDeal(page) {
  if (await page.getByTestId('practice-setup-drawer').count()) {
    await page.getByTestId('practice-setup-drawer-close').click();
    await page.getByTestId('practice-setup-drawer').waitFor({ state: 'hidden', timeout: 5000 });
  }
  await page.getByTestId('practice-start').click();
  await page.waitForSelector('text=牌桌 · 你坐', { timeout: 20000 });
  await page.locator('.bt').waitFor({ state: 'visible', timeout: 10000 });
}

describe('练习场', () => {
  test('D28/D36: 脚本拒绝无效条件，结合 DD 过滤开始练习', async t => {
    const { context, page } = await openPage(browser);
    try {
      if (!await adminLogin(page)) return t.skip('未配置管理员');
      await goto(page, '/practice', 800);
      await page.getByTestId('practice-advanced-toggle').click();
      await page.getByTestId('practice-setup-drawer').waitFor({ state: 'visible', timeout: 5000 });
      const script = page.getByTestId('deal-script');
      await script.fill('1');
      await page.getByTestId('practice-setup-drawer-close').click();
      await page.getByTestId('practice-start').click();
      await page.getByText(/accept 必须返回布尔值/).first().waitFor({ timeout: 20000 });
      await page.getByTestId('practice-advanced-toggle').click();
      await page.getByTestId('practice-setup-drawer').waitFor({ state: 'visible', timeout: 5000 });
      await script.fill('d.S.hcp >= 10 && d.dd.S.S >= 7');
      await page.getByTestId('deal-dd-enable').check();
      await page.getByTestId('deal-dd-min').fill('7');
      await startDeal(page);
      assert.match(await page.getByTestId('practice-setup-summary').innerText(), /双明手/);
    } finally {
      await context.close();
    }
  });

  test('匿名访问：默认白名单仅管理员时 /practice 显示未开放；/systems 公开可看', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/practice', 800);
      assert.match(await page.locator('body').innerText(), /练习场暂未开放/);

      await goto(page, '/systems', 800);
      const systemsText = await page.locator('body').innerText();
      assert.match(systemsText, /叫牌体系/);
      assert.match(systemsText, /2\/1 Game Forcing/);

      await goto(page, '/systems/two-over-one-gf', 800);
      const detailText = await page.locator('body').innerText();
      assert.match(detailText, /2\/1|2C|Open|开叫/i);
    } finally {
      await context.close();
    }
  });

  test('管理员完整流程：自定义发牌→已有牌桌展示的遮挡/亮牌→叫牌→撤回→双明手→保存记录→保存为牌局', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await adminLogin(page);
      await goto(page, '/practice', 900);
      const body = await page.locator('body').innerText();
      assert.match(body, /练习设置/);
      assert.match(body, /发牌条件/);
      assert.equal(await page.getByTestId('practice-advanced-panel').count(), 0, '高级模式默认收起');

      // 先验证条件校验（展开高级模式后）：下限大于上限
      await page.getByTestId('practice-advanced-toggle').click();
      await page.getByTestId('practice-advanced-panel').waitFor({ state: 'visible' });
      await page.getByTestId('hcp-min-S').fill('20');
      await page.getByTestId('hcp-max-S').fill('10');
      await page.getByTestId('practice-setup-drawer-close').click();
      await page.getByTestId('practice-start').click();
      await page.waitForTimeout(300);
      const errText = await page.locator('body').innerText();
      assert.match(errText, /发牌条件有误/);
      assert.match(errText, /下限 20 大于上限 10/);

      // 用快捷模板：南家 15-17 点均型 + 固定牌张 SA SK SQ
      await page.getByTestId('practice-advanced-toggle').click();
      await page.getByTestId('practice-setup-drawer').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('preset-select').selectOption('s-15-17-balanced');
      await page.waitForTimeout(150);
      await page.getByTestId('hcp-min-S').fill('15');
      await page.getByTestId('hcp-max-S').fill('17');
      await page.getByTestId('shape-S').fill('(4333)|(4432)|(5332)');
      await page.getByTestId('practice-predeal').fill('S: SA SK SQ');
      const summaryText = await page.locator('body').innerText();
      assert.match(summaryText, /15-17 点/);
      assert.match(summaryText, /预置牌 S：SA SK SQ/);
      await page.getByTestId('practice-setup-drawer-close').click();
      await page.getByTestId('practice-setup-drawer').waitFor({ state: 'hidden', timeout: 5000 });

      // 本局约定叫覆盖：可切换启用/停用，不改体系本身
      const roundConv = page.getByTestId('round-conventions');
      await roundConv.waitFor({ state: 'visible', timeout: 8000 });
      const rkcbChip = page.getByTestId('round-conv-rkcb');
      assert.equal(await rkcbChip.isChecked(), false, 'RKCB 默认关闭');
      await rkcbChip.check();
      assert.equal(await rkcbChip.isChecked(), true);
      assert.match(await roundConv.innerText(), /本局/);
      await rkcbChip.uncheck();
      assert.equal(await rkcbChip.isChecked(), false);
      assert.equal(await page.getByTestId('practice-setup-configured').count(), 1, '配置过四家条件或脚本后应有标记');

      await page.getByTestId('practice-seed').fill('e2e-practice-seed-1');
      await startDeal(page);

      // 复用站点 BridgeTable：3 家遮挡、1 家可见；PC 端牌桌与叫牌进程左右并排
      assert.equal(await page.locator('.bt-hand.is-masked').count(), 3, '非本人三家手牌应遮挡');
      const btBox = await page.locator('.bt').boundingBox();
      const atBox = await page.getByTestId('auction-table').boundingBox();
      assert.ok(btBox && atBox, '应能获取牌桌与叫牌进程位置');
      assert.ok(atBox.x >= btBox.x + btBox.width - 4, `PC 端叫牌进程应在牌桌右侧并排：bt=${JSON.stringify(btBox)} table=${JSON.stringify(atBox)}`);
      assert.equal(await page.getByTestId('practice-undo-last').isDisabled(), true, '尚未叫牌时撤回上一步应禁用');
      const hcpText = await page.locator('.bt-pos-S .bt-hcp').innerText();
      const hcpValue = Number.parseInt(hcpText, 10);
      assert.ok(hcpValue >= 15 && hcpValue <= 17, `南家 HCP 应为 15-17，实际 ${hcpText}`);
      const spadeRow = (await page.locator('.bt-pos-S .bt-suit-row').first().innerText()).replace(/\s+/g, '');
      assert.match(spadeRow, /AKQ/, '预置牌 SA SK SQ 应出现在南家黑桃中');

      // 应轮到用户 S
      await page.waitForSelector('text=轮到 S（南）叫牌', { timeout: 10000 });

      // 叫牌预校验：15-17 均型手 Pass 不符合体系 → 弹二次确认；取消后不产生叫品
      const cellsBefore = await page.locator('[data-testid^="auction-cell-"]').count();
      await page.getByTestId('call-btn-P').click();
      await page.getByTestId('call-confirm-dialog').waitFor({ state: 'visible', timeout: 5000 });
      const confirmReason = await page.getByTestId('call-confirm-reason').innerText();
      assert.ok(confirmReason.length > 3, '二次确认应给出不符合体系的原因');
      await page.getByTestId('call-confirm-cancel').click();
      await page.waitForTimeout(200);
      assert.equal(await page.locator('[data-testid^="auction-cell-"]').count(), cellsBefore, '取消二次确认不应产生叫品');

      // 用户叫牌后：进程表更新；点表格单元格弹出 popover 查看详情（不撑开页面），可关闭
      const first = await makeAnyCall(page);
      assert.ok(first, '应能点击一个合法叫品');
      await page.waitForTimeout(300);
      assert.equal(await page.getByTestId('call-popover').count(), 0, '默认不应自动展开详情');
      await page.getByTestId('auction-cell-0').click();
      const popover = page.getByTestId('call-popover');
      await popover.waitFor({ state: 'visible', timeout: 5000 });
      const popText = await popover.innerText();
      assert.match(popText, /^N · /);
      assert.match(popText, /候选与排除/);
      assert.equal(await popover.evaluate((el) => getComputedStyle(el).position), 'absolute', '详情应为浮层 popover');
      await page.locator('h1').click();
      await page.waitForTimeout(150);
      assert.equal(await popover.count(), 0, '点击外部任意区域应关闭 popover');
      await page.getByTestId('auction-cell-0').click();
      await popover.waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('call-popover-close').click();
      await page.waitForTimeout(150);
      assert.equal(await popover.count(), 0, '关闭按钮也能关闭 popover');

      // 撤回上一步：移除用户上次叫牌并自动回到 S 回合
      const undo = page.getByTestId('practice-undo-last');
      assert.equal(await undo.isDisabled(), false, '用户已叫牌后撤回上一步应可用');
      await undo.click();
      await page.waitForTimeout(400);
      assert.match(await page.locator('body').innerText(), /轮到 S（南）叫牌/);
      assert.equal(await undo.isDisabled(), true, '撤回后不再有用户叫牌，按钮应禁用');

      // 一直叫到结束
      for (let i = 0; i < 24; i++) {
        if (await page.getByTestId('auction-ended-panel').count()) break;
        const call = await makeAnyCall(page);
        if (!call) break;
      }
      await page.getByTestId('auction-ended-panel').waitFor({ state: 'visible', timeout: 10000 });

      // 叫牌结束仍未亮牌
      assert.equal(await page.locator('.bt-hand.is-masked').count(), 3, '未看双明手前仍应遮挡');

      // 推断面板展开
      await page.getByRole('button', { name: '叫牌含义' }).click();
      await page.waitForTimeout(200);
      assert.match(await page.locator('body').innerText(), /叫牌含义/);
      assert.match(await page.locator('body').innerText(), /叫牌过程/);
      assert.equal(await page.getByTestId('inference-drawer').count(), 1, '推断面板应以抽屉形式出现');
      await page.getByRole('button', { name: '关闭推断面板' }).click();

      // 双明手：出结果后自动亮出四家；Par 有独立样式；小眼睛可隐藏/显示
      await page.getByTestId('practice-dd-btn').click();
      await page.getByTestId('dd-panel').waitFor({ state: 'visible', timeout: 25000 });
      assert.equal(await page.locator('.bt-hand.is-masked').count(), 0, '查看双明手后应亮出四家');
      const ddText = await page.locator('body').innerText();
      assert.match(ddText, /四明手/);
      assert.match(ddText, /最佳定约 · PAR/);
      assert.match(ddText, /读法：定约 \+ 主打方/);
      // 点击双明手墩数格子进入分析模式（可逐张推演，复用牌局工作台 BridgeTable）
      const ddCell = page.locator('[data-testid="dd-panel"] [data-dd-denom]').first();
      await ddCell.waitFor({ state: 'visible', timeout: 10000 });
      await ddCell.click();
      await page.getByTestId('practice-analysis-modal').waitFor({ state: 'visible', timeout: 8000 });
      assert.match(await page.getByTestId('practice-analysis-modal').innerText(), /双明手分析模式/);
      await page.getByTestId('practice-analysis-close').click();
      await page.getByTestId('practice-analysis-modal').waitFor({ state: 'detached', timeout: 5000 });
      const eye = page.getByTestId('practice-dd-eye');
      await eye.waitFor({ state: 'visible', timeout: 5000 });
      await eye.click();
      await page.waitForTimeout(250);
      assert.equal(await page.locator('.bt-hand.is-masked').count(), 3, '隐藏双明手后其他三家应重新遮挡');
      assert.equal(await page.getByTestId('dd-panel').count(), 0, '隐藏后面板不显示');
      await eye.click();
      await page.getByTestId('dd-panel').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await page.locator('.bt-hand.is-masked').count(), 0, '再次显示后四家亮牌');

      // 保存记录 + 保存为牌局
      await page.getByRole('button', { name: '保存练习记录' }).click();
      await page.waitForSelector('text=练习记录已保存', { timeout: 10000 });
      await page.getByRole('button', { name: '保存为牌局' }).click();
      await page.waitForSelector('text=已保存为牌局', { timeout: 10000 });
      const boardLink = page.locator('a', { hasText: /查看牌局 #\d+/ }).first();
      await boardLink.waitFor({ state: 'visible', timeout: 5000 });
      const href = await boardLink.getAttribute('href');
      assert.match(href ?? '', /^\/boards\/\d+$/);

      // 记录页可见
      await goto(page, '/practice/records', 800);
      const recordsText = await page.locator('body').innerText();
      assert.match(recordsText, /我的练习记录/);
      assert.match(recordsText, /无对手/);
      assert.match(recordsText, /已看双明手/);
    } finally {
      await context.close();
    }
  });

  test('多场景叫牌进程：不同座位/发牌人/局况/模式/牌条件均能发牌并叫到结束，且同种子可复现', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await adminLogin(page);
      const scenarios = [
        { mode: 'no-opponent', seat: 'S', dealer: 'N', vul: 'None', cat: 'nt', preset: 'preset-s-15-17-balanced', seed: 'e2e-sc-1' },
        { mode: 'no-opponent', seat: 'W', dealer: 'E', vul: 'NS', cat: 'nt', preset: 'preset-n-15-17-balanced', seed: 'e2e-sc-2' },
        { mode: 'with-opponent', seat: 'S', dealer: 'S', vul: 'EW', cat: 'opening', preset: 'preset-s-1s-opening', seed: 'e2e-sc-3' },
        { mode: 'with-opponent', seat: 'E', dealer: 'N', vul: 'All', cat: 'opening', preset: 'preset-n-1h-opening', seed: 'e2e-sc-4' },
      ];
      for (const sc of scenarios) {
        await goto(page, '/practice', 700);
        await page.getByTestId('practice-mode').selectOption(sc.mode);
        await page.getByTestId('practice-seat').selectOption(sc.seat);
        await page.getByTestId('practice-dealer').selectOption(sc.dealer);
        await page.getByTestId('practice-vul').selectOption(sc.vul);
        await page.getByTestId('preset-category').selectOption(sc.cat);
        await page.waitForTimeout(120);
        await page.getByTestId('preset-select').selectOption(sc.preset.replace(/^preset-/, ''));
        await page.getByTestId('practice-seed').fill(sc.seed);
        await page.getByTestId('practice-start').click();
        await page.waitForSelector('text=牌桌 · 你坐', { timeout: 20000 });
        await page.locator('.bt').waitFor({ state: 'visible', timeout: 10000 });
        const ownSeat = sc.seat;
        if (sc.seed === 'e2e-sc-1') {
          const handBefore = await page.locator(`.bt-pos-${ownSeat}`).innerText();
          // 同种子重新发牌，手牌应完全一致
          await page.getByTestId('practice-start').click();
          await page.waitForTimeout(900);
          const handAfter = await page.locator(`.bt-pos-${ownSeat}`).innerText();
          assert.equal(handAfter, handBefore, '相同设置+种子重发应得到同一手牌');
        }
        for (let i = 0; i < 32; i++) {
          if (await page.getByTestId('auction-ended-panel').count()) break;
          const call = await makeAnyCall(page);
          if (!call) break;
        }
        await page.getByTestId('auction-ended-panel').waitFor({ state: 'visible', timeout: 12000 });
        const text = await page.locator('body').innerText();
        assert.doesNotMatch(text, /引擎无匹配规则|发牌失败|发牌条件有误|体系未定义/, `${sc.seed} 不应出现引擎/发牌错误`);
        assert.ok((await page.locator('[data-testid^="auction-cell-"]').count()) >= 3, `${sc.seed} 叫牌进程应有记录`);
      }
    } finally {
      await context.close();
    }
  });

  test('首屏布局与弱二开叫：设置区紧凑可收起；弱二开叫不弹未定义；Alert 角标 A；同伴加叫后 4♥ 可叫', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await adminLogin(page);
      await goto(page, '/practice', 900);
      // 展开态设置+发牌条件应紧凑（不再占满首屏）
      const expandedH = await page.getByTestId('practice-setup').evaluate((el) => el.getBoundingClientRect().height);
      assert.ok(expandedH < 1180, `展开态设置区应能放下约定叫和发牌条件，实际高度 ${Math.round(expandedH)}`);
      const fieldLayout = await page.getByTestId('practice-setup').evaluate(() => {
        const ids = ['practice-mode', 'practice-seat', 'practice-dealer', 'practice-vul', 'practice-ns', 'practice-seed'];
        return ids.map((id) => {
          const control = document.querySelector(`[data-testid="${id}"]`);
          const field = control?.closest('[data-practice-field]');
          const label = field?.querySelector('[data-practice-label]');
          const controlBox = control?.getBoundingClientRect();
          const labelBox = label?.getBoundingClientRect();
          return {
            id,
            stacked: Boolean(labelBox && controlBox && controlBox.top >= labelBox.bottom + 6),
            height: controlBox ? Math.round(controlBox.height) : 0,
            width: controlBox ? Math.round(controlBox.width) : 0,
          };
        });
      });
      for (const field of fieldLayout) {
        assert.equal(field.stacked, true, `${field.id} 的标签应在输入框上方，并留出间距`);
        assert.ok(field.height >= 42 && field.height <= 48, `${field.id} 高度应统一，实际 ${field.height}`);
      }
      const modeW = fieldLayout.find((f) => f.id === 'practice-mode')?.width ?? 0;
      const seatW = fieldLayout.find((f) => f.id === 'practice-seat')?.width ?? 0;
      assert.ok(Math.abs(modeW - seatW) <= 8, `模式和座位输入框宽度应接近，实际 ${modeW} vs ${seatW}`);

      await page.getByTestId('practice-seat').selectOption('S');
      await page.getByTestId('practice-dealer').selectOption('S');
      await page.getByTestId('preset-category').selectOption('opening');
      await page.waitForTimeout(120);
      await page.getByTestId('preset-select').selectOption('s-weak-two-h');
      await page.getByTestId('practice-seed').fill('e2e-weak-two');
      await page.getByTestId('practice-advanced-toggle').click();
      await page.getByTestId('practice-setup-drawer').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('practice-predeal').fill('N: H2 H3 H4 S2 S3 S4 D2 D3 D4 C2 C3');
      await startDeal(page);

      // 开始后设置区自动收起为一行，牌桌进入首屏
      const collapsed = page.getByTestId('practice-setup-collapsed');
      await collapsed.waitFor({ state: 'visible', timeout: 8000 });
      const collapsedH = await page.getByTestId('practice-setup').evaluate((el) => el.getBoundingClientRect().height);
      assert.ok(collapsedH < 80, `开始后设置条应收起为一行，实际高度 ${Math.round(collapsedH)}`);
      const btTop = await page.locator('.bt').evaluate((el) => el.getBoundingClientRect().top);
      assert.ok(btTop < 380, `牌桌应出现在首屏上方，实际 top=${Math.round(btTop)}`);
      // 可展开修改设置，再收起
      await page.getByTestId('practice-setup-toggle').click();
      await page.getByTestId('practice-mode').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('practice-setup-toggle').click();
      await collapsed.waitFor({ state: 'visible', timeout: 5000 });

      // 弱二开叫 2♥：不弹确认/未定义，且带 Alert 角标 A
      await page.waitForSelector('text=轮到 S（南）叫牌', { timeout: 10000 });
      await page.getByTestId('call-pad').getByRole('button', { name: '2♥', exact: true }).click();
      await page.waitForTimeout(350);
      assert.equal(await page.getByTestId('call-confirm-dialog').count(), 0, '弱二开叫不应弹不符合/未定义确认');
      const alertBadge = page.locator('[data-testid="auction-cell-0"] [aria-label="Alert"]');
      await alertBadge.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal((await alertBadge.innerText()).trim(), 'A', 'Alert 应显示为角标 A');

      // 西家（对手）自动 Pass 后，同伴（引擎）加叫 3♥；回到 S 后 4♥ 有定义，可直接叫出并结束
      assert.match(await page.getByTestId('auction-cell-1').innerText(), /Pass/);
      const cell2 = page.getByTestId('auction-cell-2');
      await cell2.waitFor({ state: 'visible', timeout: 8000 });
      assert.match(await cell2.innerText(), /3/);
      assert.match(await cell2.innerText(), /♥/);
      const four = page.getByTestId('call-pad').getByRole('button', { name: '4♥', exact: true });
      await four.waitFor({ state: 'visible', timeout: 8000 });
      await four.click();
      await page.waitForTimeout(350);
      assert.equal(await page.getByTestId('call-confirm-dialog').count(), 0, '弱二后续 4♥ 应有规则定义');
      await page.getByTestId('auction-ended-panel').waitFor({ state: 'visible', timeout: 10000 });
      assert.match(await page.getByTestId('auction-ended-panel').innerText(), /定约\s*4♥/);
      assert.doesNotMatch(await page.getByTestId('auction-table').innerText(), /叫牌结果/);
    } finally {
      await context.close();
    }
  });

  test('有敌手模式：EW 体系可选，能完整叫到结束且无引擎缺陷报错', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await adminLogin(page);
      await goto(page, '/practice', 900);
      await page.getByTestId('practice-mode').selectOption('with-opponent');
      await page.waitForTimeout(200);
      assert.equal(await page.getByTestId('practice-ew').count(), 1, '有敌手模式应显示 EW 体系下拉');
      await page.getByTestId('preset-select').selectOption('n-15-17-balanced');
      await page.getByTestId('practice-seed').fill('e2e-practice-seed-2');
      await startDeal(page);

      for (let i = 0; i < 30; i++) {
        if (await page.getByTestId('auction-ended-panel').count()) break;
        const call = await makeAnyCall(page);
        if (!call) break;
      }
      await page.getByTestId('auction-ended-panel').waitFor({ state: 'visible', timeout: 10000 });
      const text = await page.locator('body').innerText();
      assert.doesNotMatch(text, /引擎无匹配规则/);
      assert.doesNotMatch(text, /发牌失败/);
    } finally {
      await context.close();
    }
  });

  test('管理后台：练习场配置（访问范围/登录/白名单/LLM 开关）可见并可保存', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await adminLogin(page);
      await goto(page, '/admin', 900);
      await page.getByRole('button', { name: '练习场配置' }).click();
      await page.getByTestId('admin-practice').waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await page.getByTestId('admin-practice-allow').count(), 1);
      assert.equal(await page.getByTestId('admin-practice-require-login').count(), 1);
      assert.equal(await page.getByTestId('admin-practice-llm').count(), 1);
      await page.getByTestId('admin-practice-save').click();
      await page.waitForSelector('text=练习场配置已保存', { timeout: 8000 });
    } finally {
      await context.close();
    }
  });
});
