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

function solveCaptchaSvg(svgText) {
  const text = String(svgText || '').replace(/\s+/g, '');
  const m = /(\d+)([+−-])(\d+)=\?/.exec(text);
  if (!m) throw new Error(`无法解析图形验证码：${text}`);
  const a = Number(m[1]);
  const b = Number(m[3]);
  return String(m[2] === '+' ? a + b : a - b);
}

async function fillCaptcha(page) {
  await page.waitForSelector('.auth-captcha svg', { timeout: 10000 });
  const text = await page.locator('.auth-captcha svg').textContent();
  await page.locator('input[aria-label="图形验证码答案"]').fill(solveCaptchaSvg(text));
}

async function loginByAccount(page, identifier, password, next = '') {
  await goto(page, `/login${next ? `?next=${encodeURIComponent(next)}` : ''}`, 800);
  await page.locator('input[autocomplete="username"]').fill(identifier);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.locator('button[type="submit"]').click();
}

describe('用户体系与权限', () => {
  test('匿名访问不显示管理后台入口；登录/注册页可正常打开', async () => {
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/', 800);
      assert.equal(await page.locator('header nav a[href="/admin"]').count(), 0, '匿名顶栏不应显示管理后台');
      assert.equal(await page.locator('footer a[href="/admin"]').count(), 0, '匿名页脚不应显示管理后台');
      assert.ok((await page.locator('header a[href="/login"]').count()) > 0, '顶栏应有登录入口');
      assert.ok((await page.locator('header a[href="/register"]').count()) > 0, '顶栏应有注册入口');

      const loginRes = await page.goto(`${BASE_URL}/login`, { waitUntil: 'load' });
      assert.equal(loginRes?.status(), 200);
      await page.locator('input[autocomplete="username"]').waitFor({ state: 'visible' });
      const registerRes = await page.goto(`${BASE_URL}/register`, { waitUntil: 'load' });
      assert.equal(registerRes?.status(), 200);
      await page.waitForTimeout(700);
      const body = await page.locator('body').innerText();
      assert.ok(/注册|暂未开放/.test(body));
    } finally {
      await context.close();
    }
  });

  test('管理员账号登录后显示管理后台入口，可进入用户管理与空间管理', async () => {
    const password = readAdminPassword();
    if (!password) {
      return;
    }
    const { context, page } = await openPage(browser);
    try {
      await loginByAccount(page, process.env.E2E_ADMIN_USERNAME || 'admin', password, '/admin');
      await page.waitForURL(/\/admin/, { timeout: 15000 });
      await page.getByRole('button', { name: '用户管理' }).waitFor({ state: 'visible', timeout: 10000 });
      assert.ok((await page.locator('header nav a[href="/admin"]').count()) > 0, '管理员登录后顶栏应显示管理后台');
      await page.getByRole('button', { name: '用户管理' }).click();
      await page.waitForTimeout(900);
      const usersText = await page.locator('body').innerText();
      assert.ok(usersText.includes('待审核'), '用户管理应有待审核筛选');
      assert.ok(usersText.includes('admin'), '用户管理应列出内置管理员');
      await page.getByRole('button', { name: '空间管理' }).click();
      await page.waitForTimeout(900);
      const spacesText = await page.locator('body').innerText();
      for (const word of ['合工之家空间', '开放注册', '成员可上传', '空间成员']) {
        assert.ok(spacesText.includes(word), `空间管理应包含「${word}」`);
      }
      await page.getByRole('button', { name: '服务器状态' }).click();
      await page.waitForTimeout(1200);
      const systemText = await page.locator('body').innerText();
      for (const word of ['CPU', '内存', '磁盘', 'Node 进程', '数据库与备份']) {
        assert.ok(systemText.includes(word), `服务器状态应包含「${word}」`);
      }
      await page.getByRole('button', { name: '退出登录' }).click();
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('header nav a[href="/admin"]').count(), 0, '退出后管理后台入口应隐藏');
    } finally {
      await context.close();
    }
  });

  test('注册→待审核只读→管理员审核通过→自动创建个人牌集并可上传', async (t) => {
    if (process.env.E2E_ALLOW_REGISTER !== '1') {
      t.skip('设置 E2E_ALLOW_REGISTER=1 才创建真实账号（建议在 stg / 本地运行）');
      return;
    }
    const password = readAdminPassword();
    if (!password) {
      t.skip('缺少 ADMIN_PASSWORD（可通过 E2E_ADMIN_PASSWORD 指定）');
      return;
    }
    const suffix = String(Date.now()).slice(-7);
    const username = `e2e${suffix}`;
    const phone = `139${suffix}00`.slice(0, 11);
    const user = await openPage(browser);
    const admin = await openPage(browser);
    const anon = await openPage(browser);
    try {
      // 1. 注册（图形验证码从 SVG 算式解析）
      await goto(user.page, '/register', 700);
      await user.page.locator('input[autocomplete="username"]').fill(username);
      await user.page.locator('input[autocomplete="tel"]').fill(phone);
      await user.page.locator('input[autocomplete="new-password"]').nth(0).fill('Bridge1234');
      await user.page.locator('input[autocomplete="new-password"]').nth(1).fill('Bridge1234');
      await fillCaptcha(user.page);
      await user.page.locator('button[type="submit"]').click();
      await user.page.waitForURL(/\/me/, { timeout: 15000 });
      await user.page.locator('text=账号待审核').first().waitFor({ state: 'visible', timeout: 10000 });
      const pendingText = await user.page.locator('body').innerText();
      assert.ok(pendingText.includes('账号待审核'), '注册后应进入待审核状态');
      assert.ok(!pendingText.includes('设为公开'), '待审核阶段不应出现个人牌集管理按钮');
      assert.equal(await user.page.locator('a[href^="/events/u-"]').count(), 0, '审核前不应创建个人牌集');

      // 待审核写操作被拒绝
      const blocked = await user.page.evaluate(async () => {
        const me = await fetch('/api/me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: 'blocked' }),
        });
        const publish = await fetch('/api/admin/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ collectionSlug: 'x', title: 'x', files: [{ name: 'a.pbn', content: 'x' }] }),
        });
        return { me: me.status, publish: publish.status };
      });
      assert.equal(blocked.me, 403, '待审核用户不能修改资料');
      assert.equal(blocked.publish, 403, '待审核用户不能上传牌局');

      // 2. 管理员在用户管理中审核通过
      await loginByAccount(admin.page, process.env.E2E_ADMIN_USERNAME || 'admin', password, '/admin');
      await admin.page.waitForURL(/\/admin/, { timeout: 15000 });
      await admin.page.getByRole('button', { name: '用户管理' }).click();
      const row = admin.page.locator('li', { hasText: username }).first();
      await row.waitFor({ state: 'visible', timeout: 10000 });
      assert.ok((await row.innerText()).includes('待审核'), '新注册用户应显示待审核');
      admin.page.once('dialog', (d) => void d.accept());
      await row.getByRole('button', { name: '审核通过' }).click();
      await admin.page.waitForFunction(
        (name) => {
          const li = Array.from(document.querySelectorAll('li')).find((el) => el.textContent?.includes(name));
          return Boolean(li && li.textContent?.includes('正常'));
        },
        username,
        { timeout: 12000 },
      );

      // 3. 用户刷新 /me：已通过审核，自动创建个人牌集
      await goto(user.page, '/me', 800);
      await user.page.locator('button', { hasText: '设为私密' }).first().waitFor({ state: 'visible', timeout: 10000 });
      const activeText = await user.page.locator('body').innerText();
      assert.ok(!activeText.includes('账号待审核'), '审核通过后不再显示待审核提示');
      assert.ok(activeText.includes(`${username}的牌集`), '审核通过后应自动创建「{显示名称}的牌集」');
      const personalHref = await user.page.locator('a[href^="/events/u-"]').first().getAttribute('href');
      assert.ok(personalHref, '应能看到个人牌集链接');
      const personalSlug = personalHref.replace('/events/', '');

      // 4. 本地牌库上传目标包含个人牌集
      await goto(user.page, '/library', 800);
      const optionTexts = await user.page.locator('#library-upload-target option').allTextContents();
      assert.ok(optionTexts.some((t) => t.includes(`${username}的牌集`)), `上传目标应包含个人牌集，实际：${optionTexts.join(' / ')}`);

      // 5. 上传牌局到自己的个人牌集
      const upload = await user.page.evaluate(async (slug) => {
        const pbn = await (await fetch('/api/export?board=8461')).text();
        const res = await fetch('/api/admin/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collectionSlug: slug,
            title: 'E2E 个人牌集上传',
            files: [{ name: 'e2e.pbn', content: pbn }],
          }),
        });
        return { status: res.status, json: await res.json() };
      }, personalSlug);
      assert.equal(upload.status, 200, `上传应成功：${JSON.stringify(upload.json)}`);
      assert.ok(upload.json.ok && upload.json.boardsInserted >= 1, '应至少写入 1 副牌');
      assert.ok(upload.json.roundHref?.startsWith('/rounds/'), '应返回新轮次链接');

      // 6. 切换私密后匿名不可访问，再切回公开
      await goto(user.page, '/me', 700);
      await user.page.getByRole('button', { name: '设为私密' }).click();
      await user.page.getByRole('button', { name: '设为公开' }).waitFor({ state: 'visible', timeout: 10000 });
      const anonRes = await anon.page.goto(`${BASE_URL}${personalHref}`, { waitUntil: 'load' });
      assert.equal(anonRes?.status(), 404, '私密个人牌集对匿名用户应为 404');
      await user.page.getByRole('button', { name: '设为公开' }).click();
      await user.page.getByRole('button', { name: '设为私密' }).waitFor({ state: 'visible', timeout: 10000 });
      const anonRes2 = await anon.page.goto(`${BASE_URL}${personalHref}`, { waitUntil: 'load' });
      assert.equal(anonRes2?.status(), 200, '重新公开后匿名用户可访问');
    } finally {
      await user.context.close();
      await admin.context.close();
      await anon.context.close();
    }
  });
});
