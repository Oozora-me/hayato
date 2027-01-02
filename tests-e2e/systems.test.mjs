import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_URL, goto, launchBrowser, openPage, readAdminPassword } from './helpers.mjs';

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

describe('体系模块', () => {
  test('匿名浏览体系库：卡片信息完整；规则树可视化可点；无编辑入口；点创建跳登录', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/systems', 800);
      const listText = await page.locator('body').innerText();
      assert.match(listText, /体系库/);
      assert.match(listText, /2\/1 Game Forcing/);
      assert.match(listText, /官方预置/);
      assert.match(listText, /查看规则树/);
      assert.equal(await page.locator('[data-testid="system-card-two-over-one-gf"]').count(), 1);
      assert.equal(await page.getByTestId('systems-page-header').count(), 1, '体系库头部应与其它页面同一套页头');
      assert.equal(await page.getByTestId('systems-page-header').evaluate((el) => el.classList.contains('card')), false, '体系库页头不应再套一层卡片');

      await goto(page, '/systems/two-over-one-gf', 900);
      const detailText = await page.locator('body').innerText();
      assert.match(detailText, /规则森林/);
      assert.match(detailText, /约定叫开关/);
      assert.match(detailText, /共享子树/);
      assert.equal(await page.getByTestId('system-page-header').count(), 1, '体系详情头部应与其它页面同一套页头');
      assert.equal(await page.getByTestId('system-page-header').evaluate((el) => el.classList.contains('card')), false, '体系详情页头不应再套一层卡片');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
      assert.equal(mobileOverflow, false, '体系详情在窄屏不应横向溢出');
      assert.equal(await page.getByTestId('state-select-mobile').isVisible(), true, '移动端应提供局面下拉选择（不把长局面列表堆在规则前）');
      await page.getByTestId('state-select-mobile').selectOption('main|resp_1h');
      await page.waitForTimeout(200);
      assert.match(await page.locator('body').innerText(), /1H - P - \?/, '移动端下拉切局面后应显示该局面规则');
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByTestId('state-node-main-st_opening').click();
      await page.waitForTimeout(200);
      assert.equal(await page.getByTestId('system-json-edit-btn').count(), 0, '匿名不应看到规则定义编辑');
      assert.equal(await page.getByTestId('edit-r_open_1nt').count(), 0, 'D9 匿名不可改规则');
      assert.equal(await page.getByRole('button', { name: '编辑信息' }).count(), 0);

      // 默认选中开叫状态：规则卡默认紧凑，点开可看 requires / shows / Alert 说明
      await page.getByTestId('rule-r_open_2c_strong').waitFor({ state: 'visible', timeout: 8000 });
      await page.getByTestId('rule-toggle-r_open_2c_strong').click();
      const ruleText = await page.getByTestId('rule-r_open_2c_strong').innerText();
      assert.match(ruleText, /强开叫 2♣/);
      assert.match(ruleText, /Alert 说明/);
      assert.match(ruleText, /手牌要求 requires/i);
      assert.match(ruleText, /叫品显示 shows/i);
      assert.match(ruleText, /22 点以上/);

      // 点击规则里的 child 跳转到应叫状态
      const childBtn = page.getByTestId('rule-r_open_1s').getByRole('button', { name: /resp_1s/ });
      await childBtn.click();
      await page.waitForTimeout(250);
      assert.match(await page.locator('body').innerText(), /1S - P - \?/);

      // 共享子树状态可点
      // 校验报告可见 + 学习模式导览
      await page.getByTestId('validation-panel').waitFor({ state: 'visible', timeout: 5000 });
      assert.match(await page.getByTestId('validation-status').innerText(), /通过/);
      await page.getByTestId('validation-toggle').click();
      await page.getByTestId('validation-details').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await page.getByTestId('system-guide').count(), 0, '学习模式默认不应铺在页面上');
      await page.getByTestId('system-guide-open').click();
      await page.getByTestId('system-guide').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('guide-step-4').click();
      await page.waitForTimeout(250);
      assert.match(await page.locator('body').innerText(), /1m-1M-1NT 续叫|1m-1M-1NT 后应叫人/);
      await page.getByTestId('guide-open-rules').click();
      await page.getByTestId('system-guide').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('guide-state-rules').waitFor({ state: 'visible', timeout: 5000 });
      assert.match(await page.getByTestId('guide-state-rules').innerText(), /1m-1M-1NT|checkback|再应叫|应叫人|2H|3H/);
      await page.getByTestId('system-guide').getByRole('button', { name: '关闭学习模式' }).click();
      await page.getByTestId('system-guide').waitFor({ state: 'hidden', timeout: 5000 });

      await page.getByTestId('state-node-template-nt_response-st_1nt_response').click();
      await page.waitForTimeout(250);
      assert.match(await page.locator('body').innerText(), /共享模板 · 1NT 应叫|1NT - P - \?/);

      // 规则森林图（可视化）：默认收起，展开后校验节点数量、点击节点切换右侧、点共享子树、收起/展开
      await page.getByTestId('forest-graph-toggle').click();
      await page.getByTestId('forest-graph-main').waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await page.getByTestId('forest-graph-main').locator('svg[data-testid="forest-flow-svg"]').count(), 1, '规则森林应保留流转图');
      assert.equal(await page.getByTestId('forest-graph-main').locator('[data-testid^="graph-node-"]').count(), 0, '图下方不应再重复铺一排局面卡片');
      assert.equal(await page.getByTestId('forest-isolated-main').count(), 0, '不应再把无关入口堆成一大坨');
      assert.equal(await page.locator('[data-testid="state-node-main-st_opening"] .state-child-chip').count(), 0, '局面列表不应再把后续局面芯片堆在卡片里');
      await page.getByTestId('system-tab-conventions').click();
      await page.waitForTimeout(200);
      await page.getByTestId('system-review').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('convention-detail-stayman').click();
      await page.getByTestId('convention-detail').waitFor({ state: 'visible', timeout: 5000 });
      assert.match(await page.getByTestId('convention-detail').innerText(), /Stayman|2♣|后续/);
      await page.getByTestId('convention-detail').getByRole('button', { name: '关闭' }).click();
      await page.getByTestId('convention-detail').waitFor({ state: 'hidden', timeout: 5000 });

      // 回到规则森林：关闭的 RKCB 路径不应出现在默认局面列表
      await page.getByTestId('system-tab-rules').click();
      await page.waitForTimeout(200);
      assert.equal(await page.getByTestId('state-node-main-rkcb_reply_1h').count(), 0, '关闭的 RKCB 路径不应出现在默认局面列表');

      await page.getByTestId('state-node-main-st_opening').click();
      await page.waitForTimeout(250);
      await page.getByTestId('state-node-main-gen_preempt_advancer').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByTestId('state-node-main-gen_preempt_advancer').click();
      await page.waitForTimeout(250);
      assert.match(await page.locator('body').innerText(), /3C\|3D\|3H\|3S\|4C\|4D\|4H\|4S/);

      await page.getByTestId('state-node-main-resp_1h').click();
      await page.waitForTimeout(250);
      assert.match(await page.locator('body').innerText(), /1H - P - \?/);
      await page.getByTestId('state-node-template-nt_response-st_1nt_response').click();
      await page.waitForTimeout(250);
      assert.match(await page.locator('body').innerText(), /共享模板 · 1NT|1NT - \?/);
      await page.getByTestId('forest-graph-toggle').click();
      await page.waitForTimeout(200);
      assert.equal(await page.locator('[data-testid="rule-forest-graph"]').count(), 0, '收起后图应隐藏');
      await page.getByTestId('forest-graph-toggle').click();
      await page.getByTestId('forest-graph-main').waitFor({ state: 'visible', timeout: 5000 });

      // 匿名点创建 → 跳登录
      await goto(page, '/systems', 700);
      await page.getByTestId('systems-create-btn').click();
      await page.waitForURL(/\/login\?next=/, { timeout: 8000 });
    } finally {
      await context.close();
    }
  });

  test('D9/D10/D37：创建副本→单规则校验试叫与版本保存→同一练习页重发即时生效→删除', async (t) => {
    const password = readAdminPassword();
    if (!password) {
      t.skip('未找到 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const { context, page } = await openPage(browser);
    const unique = `我的 2/1 测试体系 ${Date.now().toString(36)}`;
    try {
      await adminLogin(page);
      await goto(page, '/systems', 900);
      await page.getByTestId('systems-create-btn').click();
      await page.getByTestId('system-create-dialog').waitFor({ state: 'visible', timeout: 5000 });

      // 选预置作为来源
      const baseSelect = page.getByTestId('system-create-base');
      const options = await baseSelect.locator('option').allTextContents();
      assert.ok(options.some((o) => o.includes('2/1 Game Forcing')), '来源模板应包含 2/1 Game Forcing');
      await page.getByTestId('system-create-name').fill(unique);
      await page.getByTestId('system-create-submit').click();
      await page.waitForURL(/\/systems\//, { timeout: 10000 });
      await page.getByRole('heading', { level: 1, name: unique }).waitFor({ state: 'visible', timeout: 10000 });
      const slug = new URL(page.url()).pathname.split('/').pop();
      assert.ok(slug && slug.length > 0);
      let detailText = await page.locator('body').innerText();
      assert.match(detailText, /私有/);
      assert.match(detailText, /规则森林/);
      const apiDetail2 = await (await fetch(`${BASE_URL}/api/systems/two-over-one-gf`)).json();
      const conventions = apiDetail2.definition.conventions ?? {};
      const expectedStates2 = apiDetail2.definition.trees[0].states.filter((state) => {
        if (state.id.startsWith('ogust') && conventions.ogust?.enabled === false) return false;
        if (state.id.startsWith('rkcb_reply') && conventions.rkcb?.enabled === false) return false;
        if ((state.id === 'checkback_2c_reply' || state.id === 'checkback_2d_reply') && conventions.two_way_checkback?.enabled === false) return false;
        const visible = (state.rules ?? []).filter((rule) => !rule.convention || conventions[rule.convention]?.enabled !== false);
        return (state.rules ?? []).length === 0 || visible.length > 0;
      }).length;
      assert.equal(await page.locator('[data-testid^="state-node-main-"]').count(), expectedStates2, `应显示 ${expectedStates2} 个当前启用的主树状态节点`);

      // 编辑信息：改名 + 公开
      await page.getByRole('button', { name: '编辑信息' }).click();
      await page.getByTestId('system-info-name').fill(`${unique} 改`);
      const pubSwitch = page.getByTestId('system-info-public');
      assert.equal(await pubSwitch.getAttribute('aria-checked'), 'false');
      await pubSwitch.click();
      assert.equal(await pubSwitch.getAttribute('aria-checked'), 'true');
      await page.getByTestId('system-info-save').click();
      await page.waitForSelector('text=体系信息已保存', { timeout: 8000 });
      await page.waitForTimeout(600);
      await page.getByRole('heading', { level: 1, name: `${unique} 改` }).waitFor({ state: 'visible', timeout: 8000 });
      detailText = await page.locator('body').innerText();
      assert.match(detailText, /公开/);

      // 约定叫开关：RKCB 默认关闭，启用后保存为新版本 v2
      await page.getByTestId('system-tab-conventions').click();
      await page.waitForTimeout(200);
      const rkcbSwitch = page.getByTestId('convention-toggle-rkcb');
      await rkcbSwitch.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await rkcbSwitch.getAttribute('aria-checked'), 'false', 'RKCB 默认关闭');
      await rkcbSwitch.click();
      await page.waitForSelector('text=约定叫「关键张问叫（RKCB 4NT）」已启用', { timeout: 8000 });
      await page.waitForTimeout(600);
      assert.equal(await page.getByTestId('convention-toggle-rkcb').getAttribute('aria-checked'), 'true');
      assert.match(await page.locator('body').innerText(), /v2/);

      // 回到规则森林，查看当前局面的规则说明
      await page.getByTestId('system-tab-rules').click();
      await page.waitForTimeout(200);

      // 规则 JSON：非法 JSON 报错；合法修改通过校验并升版本
      await page.getByTestId('system-json-edit-btn').click();
      const textarea = page.getByTestId('system-json-textarea');
      await textarea.waitFor({ state: 'visible', timeout: 5000 });
      const original = await textarea.inputValue();
      await textarea.fill('{bad json');
      await page.getByTestId('system-json-save').click();
      await page.waitForSelector('text=JSON 解析失败', { timeout: 5000 });
      const parsed = JSON.parse(original);
      parsed.trees[0].states[0].description = 'E2E 修改后的状态说明';
      await textarea.evaluate((el, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, JSON.stringify(parsed, null, 2));
      await page.getByTestId('system-json-save').click();
      await page.waitForSelector('text=规则定义已保存并通过校验', { timeout: 8000 });
      await page.waitForTimeout(700);
      const afterText = await page.locator('body').innerText();
      assert.match(afterText, /E2E 修改后的状态说明/);
      assert.match(afterText, /v3/);

      // D9/D37：直接改一条规则，先校验试叫，再保存并从服务器重新加载。
      const practice = await context.newPage();
      await goto(practice, '/practice', 800);
      await practice.getByTestId('practice-ns').selectOption(slug);
      await practice.getByTestId('practice-seat').selectOption('S');
      await practice.getByTestId('practice-dealer').selectOption('N');
      await practice.getByTestId('practice-advanced-toggle').click();
      await practice.getByTestId('practice-setup-drawer').waitFor({ state: 'visible', timeout: 5000 });
      await practice.getByTestId('practice-predeal').fill('N: SA SQ SJ S5 S2 HK HJ H4 DQ DT D9 CK C7');
      await practice.getByTestId('practice-setup-drawer-close').click();
      await practice.getByTestId('practice-seed').fill('d37-system-edit');
      await practice.getByTestId('practice-start').click();
      const opening = practice.getByTestId('auction-cell-0');
      await opening.filter({ hasText: /1\s*NT/ }).waitFor({ timeout: 10000 });
      await page.bringToFront();
      await page.getByTestId('edit-r_open_1nt').click({ timeout: 15000 });
      const editor = page.getByTestId('rule-editor');
      const min = editor.getByTestId('requires').getByLabel('下限').first();
      await min.fill('18');
      assert.ok(await editor.getByTestId('save-rule').isDisabled());
      await min.fill('17');
      await editor.getByLabel('试叫手牌').fill('AQJ52.KJ4.QT9.K7');
      await editor.getByLabel('叫牌序列').fill('');
      await editor.getByTestId('trial-result').getByText(/r_open_1s/).first().waitFor({ timeout: 6000 });
      await editor.getByLabel('规则说明').fill('17 点均型测试');
      await editor.getByTestId('save-rule').click();
      await page.getByTestId('rule-r_open_1nt').getByText('17 点均型测试').waitFor({ timeout: 10000 });
      await page.reload();
      assert.match(await page.getByTestId('rule-r_open_1nt').innerText(), /17 点均型测试/);
      const saved = await (await page.request.get(`${BASE_URL}/api/systems/${slug}`)).json();
      assert.equal(saved.version, 4);
      assert.equal(saved.definition.trees[0].states[0].rules.find(r => r.id === 'r_open_1nt').requires.of[0].min, 17);
      await practice.bringToFront();
      await practice.getByTestId('practice-start').click();
      await opening.filter({ hasText: /1\s*♠/ }).waitFor({ timeout: 10000 });
      await practice.getByTestId('call-btn-P').click();
      const confirm = practice.getByTestId('call-confirm-accept');
      if (await confirm.isVisible()) await confirm.click();
      // D37: the systems list is still at v3. History must capture the v4 actually played.
      await practice.route('**/api/practice/sessions', route => route.fulfill({ json: { id: 1 } }));
      const posted = practice.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/practice/sessions'));
      await practice.getByRole('button', { name: '保存练习记录' }).click({ timeout: 8000 });
      const snapshot = (await posted).postDataJSON();
      assert.equal(snapshot.ns.systemId, saved.id);
      assert.equal(snapshot.ns.version, saved.version);
      await practice.close();

      // 删除（确认弹窗）
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: '删除' }).click();
      await page.waitForURL(/\/systems$/, { timeout: 10000 });
      await page.waitForTimeout(500);
      assert.equal(await page.locator(`[data-testid="system-card-${slug}"]`).count(), 0, '删除后列表不应再出现该体系');
      assert.doesNotMatch(await page.locator('body').innerText(), new RegExp(`${unique} 改`));
    } finally {
      await context.close();
    }
  });
});
