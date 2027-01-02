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

  test('旧版 bd_admin Cookie 不再授予管理员权限（避免未登录出现管理后台与上传目标）', async () => {
    const { context, page } = await openPage(browser);
    try {
      await context.addCookies([
        { name: 'bd_admin', value: 'admin.9999999999.invalid', url: BASE_URL },
      ]);
      await goto(page, '/', 700);
      assert.equal(await page.locator('header nav a[href="/admin"]').count(), 0, '残留 bd_admin 不应显示管理后台入口');
      assert.ok((await page.locator('header a[href="/login"]').count()) > 0, '未登录时应显示登录入口');
      await goto(page, '/admin', 700);
      const adminBody = await page.locator('body').innerText();
      assert.ok(adminBody.includes('管理员密码'), '/admin 应停留在应急密码登录页');
      assert.ok(!adminBody.includes('站点管理'), '旧 Cookie 不应直接进入站点管理后台');
      await goto(page, '/library', 900);
      assert.equal(await page.locator('#library-upload-space').count(), 0, '未登录不应显示上传空间选择');
      assert.equal(await page.locator('#library-upload-target').count(), 0, '未登录不应显示目标牌集选择');
      const status = await page.evaluate(async () => (await fetch('/api/admin/users', { cache: 'no-store' })).status);
      assert.equal(status, 401, '旧 Cookie 不应能访问管理接口');
      const createSpaceStatus = await page.evaluate(async () => {
        const res = await fetch('/api/admin/spaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: '未授权空间', slug: 'unauthorized-space' }),
        });
        return res.status;
      });
      assert.equal(createSpaceStatus, 401, '未授权请求不能新建空间');
      const deleteSpaceStatus = await page.evaluate(async () => (await fetch('/api/admin/spaces/1', { method: 'DELETE' })).status);
      assert.equal(deleteSpaceStatus, 401, '未授权请求不能删除空间');
    } finally {
      await context.close();
    }
  });

  test('管理员密码应急登录签发真实管理员会话，退出后不残留管理入口', async () => {
    const password = readAdminPassword();
    if (!password) return;
    const { context, page } = await openPage(browser);
    try {
      await goto(page, '/admin', 700);
      await page.locator('input[type="password"]').fill(password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await page.getByRole('button', { name: '空间管理' }).waitFor({ state: 'visible', timeout: 15000 });
      assert.ok((await page.locator('header a[href="/me"]').count()) > 0, '应急登录后顶栏应显示管理员账号而非登录/注册');
      assert.equal(await page.locator('header a[href="/login"]').count(), 0, '应急登录后不应再显示登录按钮');
      const me = await page.evaluate(async () => (await fetch('/api/auth/me', { cache: 'no-store' })).json());
      assert.equal(me.user?.role, 'admin', '应急登录应拥有真实管理员账号会话');
      assert.equal(me.user?.username, process.env.E2E_ADMIN_USERNAME || 'admin');

      await page.getByRole('button', { name: '退出登录' }).click();
      await page.waitForTimeout(1600);
      assert.equal(await page.locator('header nav a[href="/admin"]').count(), 0, '退出后管理后台入口应隐藏');
      const afterLogout = await page.locator('body').innerText();
      assert.ok(afterLogout.includes('管理员密码'), '退出后应回到管理员登录页');
      await goto(page, '/library', 800);
      assert.equal(await page.locator('#library-upload-space').count(), 0, '退出后本地牌库不应显示上传选择');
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
      const tabLabels = (await page.locator('[data-admin-tabs] button').allInnerTexts()).map((t) => t.trim());
      assert.deepEqual(
        tabLabels,
        ['空间管理', '牌集管理', '牌局管理', '导入 PBN', '用户管理', '打赏墙', 'AI 与额度', '练习场配置', '牌例标签', '访问统计', '反馈', '服务器状态'],
        '后台标签应按空间 → 牌集 → 牌局 → 导入 → 用户 → 打赏墙 → AI 与额度 → 练习场配置 → 牌例标签 → 统计/反馈 → 服务器状态排序',
      );
      const adminText = await page.locator('body').innerText();
      assert.ok(adminText.includes('站点管理'), '后台主标题应为更通用的「站点管理」');
      assert.ok(!adminText.includes('牌谱与牌集管理'), '后台主标题不应再局限于牌谱与牌集管理');
      assert.ok(adminText.includes('管理空间、牌集与牌局'), '后台说明应覆盖空间、牌集与牌局管理');
      assert.ok(adminText.includes('维护用户与成员权限'), '后台说明应覆盖用户与成员权限');
      assert.ok(adminText.includes('访问统计、反馈及服务器状态'), '后台说明应覆盖统计、反馈与服务器状态');
      await page.getByRole('button', { name: '用户管理' }).click();
      await page.waitForTimeout(900);
      const usersText = await page.locator('body').innerText();
      assert.ok(usersText.includes('待审核'), '用户管理应有待审核筛选');
      assert.ok(usersText.includes('admin'), '用户管理应列出内置管理员');
      const builtinRow = page.locator('[data-admin-users-list] li', { hasText: '@admin' }).first();
      await builtinRow.waitFor({ state: 'visible', timeout: 8000 });
      await builtinRow.getByRole('button', { name: '编辑' }).click();
      const userModal = page.locator('[data-admin-user-modal]');
      await userModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await userModal.getByRole('button', { name: '禁用' }).isDisabled(), true, '内置管理员账号不可禁用');
      assert.equal(await userModal.getByRole('button', { name: '设为普通用户' }).isDisabled(), true, '内置管理员账号不可降级');
      await userModal.getByRole('button', { name: '关闭用户编辑弹窗' }).click();
      await page.waitForTimeout(300);
      const spaceSelect = page.locator('select[aria-label="按空间筛选用户"]');
      await spaceSelect.waitFor({ state: 'visible', timeout: 8000 });
      const spaceOptions = (await spaceSelect.locator('option').allTextContents()).map((t) => t.trim());
      for (const expected of ['全部空间', '专业赛事空间', 'Oozora空间', '合工之家空间', '未加入空间']) {
        assert.ok(spaceOptions.includes(expected), `用户管理空间筛选应包含「${expected}」，实际：${spaceOptions.join(' / ')}`);
      }
      // 按当前真实数据校验空间筛选（生产环境管理员可能已被加入空间，不能写死假设）
      const filterData = await page.evaluate(async () => {
        const res = await fetch('/api/admin/users', { cache: 'no-store' });
        return res.json();
      });
      const allUsers = filterData.users ?? [];
      const hegongSpace = (filterData.spaces ?? []).find((sp) => sp.slug === 'hegong');
      assert.ok(hegongSpace, '用户管理接口应返回合工之家空间');
      const noneNames = allUsers.filter((u) => (u.memberships ?? []).length === 0).map((u) => u.username);
      const hegongNames = allUsers
        .filter((u) => (u.memberships ?? []).some((m) => m.spaceId === hegongSpace.id))
        .map((u) => u.username);
      await spaceSelect.selectOption('none');
      await page.waitForTimeout(400);
      let userCards = await page.locator('[data-admin-users-list] li').allInnerTexts();
      assert.equal(userCards.length, noneNames.length, '筛选「未加入空间」应只显示没有空间的用户');
      for (const name of noneNames) {
        assert.ok(userCards.some((t) => t.includes(`@${name}`)), `未加入空间筛选应包含 @${name}`);
      }
      await spaceSelect.selectOption({ label: '合工之家空间' });
      await page.waitForTimeout(400);
      userCards = await page.locator('[data-admin-users-list] li').allInnerTexts();
      assert.equal(userCards.length, hegongNames.length, '按合工之家空间筛选结果数量应与成员数一致');
      for (const name of hegongNames) {
        assert.ok(userCards.some((t) => t.includes(`@${name}`)), `合工之家空间筛选应包含 @${name}`);
      }
      await spaceSelect.selectOption('all');
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: '空间管理' }).click();
      await page.waitForTimeout(900);
      const spacesText = await page.locator('body').innerText();
      for (const word of ['合工之家空间', '开放注册', '允许上传']) {
        assert.ok(spacesText.includes(word), `空间管理应包含「${word}」`);
      }
      const openSpaceEditor = async (title) => {
        const card = page.locator('[data-admin-space-card]', { hasText: title }).first();
        await card.waitFor({ state: 'visible', timeout: 8000 });
        await card.getByRole('button', { name: '编辑空间' }).click();
        const modal = page.locator('[data-admin-space-modal]');
        await modal.waitFor({ state: 'visible', timeout: 8000 });
        return modal;
      };
      const closeSpaceEditor = async () => {
        const modal = page.locator('[data-admin-space-modal]');
        await modal.getByRole('button', { name: '关闭', exact: true }).click();
        await page.waitForTimeout(300);
      };
      const switchState = async (title) => {
        const modal = await openSpaceEditor(title);
        const modalText = await modal.innerText();
        for (const word of ['关联牌集', '空间成员']) {
          assert.ok(modalText.includes(word), `空间编辑弹窗应包含「${word}」`);
        }
        const state = {
          isPublic: await modal.getByRole('switch', { name: '公开空间' }).getAttribute('aria-checked'),
          allowRegister: await modal.getByRole('switch', { name: '开放注册' }).getAttribute('aria-checked'),
          allowMemberUpload: await modal.getByRole('switch', { name: '允许上传' }).getAttribute('aria-checked'),
        };
        await closeSpaceEditor();
        return state;
      };
      for (const title of ['专业赛事空间', 'Oozora空间']) {
        const state = await switchState(title);
        assert.deepEqual(state, { isPublic: 'true', allowRegister: 'false', allowMemberUpload: 'false' }, `「${title}」默认开关状态不正确`);
      }
      const hegongState = await switchState('合工之家空间');
      assert.deepEqual(hegongState, { isPublic: 'true', allowRegister: 'true', allowMemberUpload: 'true' }, '合工之家空间应默认公开、开放注册与允许上传');

      // 空间编辑弹窗应展示每个空间的关联牌集，并标出「开启上传但空间未开启上传」的牌集
      const adminSpaceData = await page.evaluate(async () => {
        const res = await fetch('/api/admin/spaces', { cache: 'no-store' });
        return (await res.json()).spaces ?? [];
      });
      for (const sp of adminSpaceData) {
        const modal = await openSpaceEditor(sp.title);
        const collectionBox = modal.locator('[data-admin-space-collections]');
        await collectionBox.waitFor({ state: 'visible', timeout: 8000 });
        const boxText = await collectionBox.innerText();
        for (const c of sp.collections ?? []) {
          assert.ok(boxText.includes(c.title), `空间编辑弹窗「${sp.title}」应展示关联牌集「${c.title}」`);
        }
        if (!sp.allowMemberUpload && (sp.collections ?? []).some((c) => c.allowUpload && c.isPublic && !c.isPersonal)) {
          assert.ok(boxText.includes('上传开关未生效'), `空间关闭上传时应标注「${sp.title}」中未生效的上传牌集`);
        }
        await closeSpaceEditor();
      }

      // 即使站点管理员登录，空间关闭上传时也不能向该空间内牌集上传
      const blockedTarget = adminSpaceData
        .flatMap((sp) =>
          (sp.collections ?? [])
            .filter((c) => !sp.allowMemberUpload && c.allowUpload && c.isPublic && !c.isPersonal)
            .map((c) => ({ slug: c.slug, title: c.title, spaceTitle: sp.title })),
        )[0];
      if (blockedTarget) {
        const blockedRes = await page.evaluate(async (slug) => {
          const res = await fetch('/api/admin/publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              collectionSlug: slug,
              title: 'E2E 空间关闭上传校验',
              files: [{ name: 'e2e.pbn', content: '% PBN 1.0\n[Event "x"]\n' }],
            }),
          });
          return { status: res.status, json: await res.json() };
        }, blockedTarget.slug);
        assert.equal(
          blockedRes.status,
          403,
          `管理员也不应能上传到关闭上传的空间牌集「${blockedTarget.spaceTitle} / ${blockedTarget.title}」：${JSON.stringify(blockedRes.json)}`,
        );
      }
      await page.getByRole('button', { name: '服务器状态' }).click();
      await page.waitForTimeout(1200);
      const systemText = await page.locator('body').innerText();
      for (const word of ['CPU', '内存', '磁盘', 'Node 进程', '数据库与备份']) {
        assert.ok(systemText.includes(word), `服务器状态应包含「${word}」`);
      }
      const layout = await page.evaluate(() => {
        const sections = Array.from(document.querySelectorAll('section.card'));
        return {
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
          overflowing: sections
            .map((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, text: (el.textContent || '').slice(0, 16) }))
            .filter((c) => c.sw > c.cw + 1),
        };
      });
      assert.ok(layout.docOverflow <= 1, `服务器状态页面不应横向溢出：${layout.docOverflow}`);
      assert.equal(layout.overflowing.length, 0, `状态卡片内容不应超出卡片：${JSON.stringify(layout.overflowing)}`);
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
      const registerBody = await user.page.locator('body').innerText();
      assert.ok(registerBody.includes('没有找到所需空间'), '注册页应提示未找到所需空间可联系管理员');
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
      const headerBadge = admin.page.locator('header nav a[href="/admin"] [data-pending-badge]');
      await headerBadge.waitFor({ state: 'visible', timeout: 8000 });
      assert.ok(Number(await headerBadge.innerText()) >= 1, '顶栏管理后台入口应显示待审核角标');
      const pendingAdminText = await admin.page.locator('body').innerText();
      assert.match(pendingAdminText, /位新注册用户待审核/, '后台顶部应显示待审核提醒横幅');
      assert.ok((await admin.page.locator('[data-admin-tabs] [data-pending-badge]').count()) > 0, '用户管理标签应显示待审核角标');
      await admin.page.getByRole('button', { name: '用户管理' }).click();
      const row = admin.page.locator('[data-admin-users-list] li', { hasText: username }).first();
      await row.waitFor({ state: 'visible', timeout: 10000 });
      assert.ok((await row.innerText()).includes('待审核'), '新注册用户应显示待审核');
      await row.getByRole('button', { name: '编辑' }).click();
      const userModal = admin.page.locator('[data-admin-user-modal]');
      await userModal.waitFor({ state: 'visible', timeout: 8000 });
      assert.ok((await userModal.innerText()).includes('待审核'), '用户编辑弹窗应显示待审核状态');
      admin.page.once('dialog', (d) => void d.accept());
      await userModal.getByRole('button', { name: '审核通过' }).click();
      await admin.page.waitForFunction(
        (name) => {
          const li = Array.from(document.querySelectorAll('[data-admin-users-list] li')).find((el) => el.textContent?.includes(name));
          return Boolean(li && li.textContent?.includes('正常'));
        },
        username,
        { timeout: 12000 },
      );
      await userModal.getByRole('button', { name: '关闭用户编辑弹窗' }).click();
      await userModal.waitFor({ state: 'hidden', timeout: 5000 });

      // 2.1 将用户加入 Oozora空间后，在用户管理中更改其主空间
      const join = await admin.page.evaluate(async (name) => {
        const usersRes = await fetch('/api/admin/users');
        const data = await usersRes.json();
        const target = data.users.find((u) => u.username === name);
        const oozora = data.spaces.find((s) => s.slug === 'oozora');
        if (!target || !oozora) return { status: 0 };
        const res = await fetch(`/api/admin/spaces/${oozora.id}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: target.id, role: 'viewer' }),
        });
        return { status: res.status, spaceId: oozora.id };
      }, username);
      assert.equal(join.status, 200, '管理员应能把用户加入 Oozora空间');
      await admin.page.getByRole('button', { name: '刷新' }).click();
      await admin.page.waitForTimeout(700);
      const userRow = admin.page.locator('[data-admin-users-list] li', { hasText: username }).first();
      await userRow.getByRole('button', { name: '编辑' }).click();
      const primaryModal = admin.page.locator('[data-admin-user-modal]');
      await primaryModal.waitFor({ state: 'visible', timeout: 8000 });
      const primarySelect = primaryModal.locator('select[aria-label^="更改"]');
      await primarySelect.waitFor({ state: 'visible', timeout: 8000 });
      const primaryOptions = (await primarySelect.locator('option').allTextContents()).map((t) => t.trim());
      assert.ok(primaryOptions.includes('合工之家空间') && primaryOptions.includes('Oozora空间'), `主空间切换应包含已加入空间：${primaryOptions.join(' / ')}`);
      assert.ok(primaryOptions.some((t) => t.startsWith('专业赛事空间') && t.includes('未加入')), `主空间选择应列出未加入空间并注明选择后加入：${primaryOptions.join(' / ')}`);
      await primarySelect.selectOption({ label: 'Oozora空间' });
      await admin.page.waitForFunction(
        (spaceId) => {
          const modal = document.querySelector('[data-admin-user-modal]');
          if (!modal) return false;
          const select = modal.querySelector('select[aria-label^="更改"]');
          const primaryChip = Array.from(modal.querySelectorAll('span')).some(
            (el) => el.textContent?.includes('Oozora空间') && el.textContent?.includes('（主）'),
          );
          return Boolean(select && select.value === String(spaceId) && primaryChip);
        },
        join.spaceId,
        { timeout: 12000 },
      );
      await primaryModal.getByRole('button', { name: '关闭用户编辑弹窗' }).click();
      await primaryModal.waitFor({ state: 'hidden', timeout: 5000 });

      // 3. 用户刷新 /me：已通过审核，自动创建个人牌集
      await goto(user.page, '/me', 800);
      await user.page.locator('button', { hasText: '设为私密' }).first().waitFor({ state: 'visible', timeout: 10000 });
      const activeText = await user.page.locator('body').innerText();
      assert.ok(!activeText.includes('账号待审核'), '审核通过后不再显示待审核提示');
      assert.ok(activeText.includes(`${username}的牌集`), '审核通过后应自动创建「{显示名称}的牌集」');
      const personalHref = await user.page.locator('a[href^="/events/u-"]').first().getAttribute('href');
      assert.ok(personalHref, '应能看到个人牌集链接');
      const personalSlug = personalHref.replace('/events/', '');

      // 4. 本地牌库先选空间再选牌集：空间只列出有上传权限的空间，牌集列出有权限编辑的牌集
      await goto(user.page, '/library', 800);
      const spaceOptions = await user.page.locator('#library-upload-space option').allTextContents();
      assert.ok(
        spaceOptions.some((t) => t.includes('合工之家空间')),
        `上传空间应包含允许成员上传的合工之家空间，实际：${spaceOptions.join(' / ')}`,
      );
      assert.ok(
        spaceOptions.every((t) => !t.includes('Oozora空间')),
        `不允许成员上传的空间不应出现在上传目标中，实际：${spaceOptions.join(' / ')}`,
      );
      const targetOptions = await user.page.locator('#library-upload-target option').allTextContents();
      assert.ok(
        targetOptions.some((t) => t.includes(`${username}的牌集`)),
        `目标牌集应列出用户有权限编辑的个人牌集，实际：${targetOptions.join(' / ')}`,
      );

      // 4.1 即使被设为空间编辑者，未开启「允许本地牌库上传」的牌集仍不可选、不可上传
      const promote = await admin.page.evaluate(async (name) => {
        const data = await (await fetch('/api/admin/users', { cache: 'no-store' })).json();
        const target = data.users.find((u) => u.username === name);
        const hegong = data.spaces.find((s) => s.slug === 'hegong');
        if (!target || !hegong) return 0;
        const res = await fetch(`/api/admin/spaces/${hegong.id}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: target.id, role: 'editor' }),
        });
        return res.status;
      }, username);
      assert.equal(promote, 200, '管理员应能把用户设为空间编辑者');
      await goto(user.page, '/library', 800);
      const editorTargets = await user.page.locator('#library-upload-target option').allTextContents();
      assert.ok(
        editorTargets.every((t) => !t.includes('经开桥协线下牌局')),
        `未开启「允许上传」的牌集不应出现在编辑者目标列表，实际：${editorTargets.join(' / ')}`,
      );
      const blockedPublish = await user.page.evaluate(async () => {
        const pbn = await (await fetch('/api/export?board=8461')).text();
        const res = await fetch('/api/admin/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collectionSlug: 'jingkai-261220',
            title: 'E2E 越权上传',
            files: [{ name: 'e2e.pbn', content: pbn }],
          }),
        });
        return { status: res.status, json: await res.json() };
      });
      assert.equal(blockedPublish.status, 403, `未开启上传的牌集应拒绝空间编辑者上传：${JSON.stringify(blockedPublish.json)}`);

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
