import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';

test.skip(process.env.GROUPSYNC_REAL_E2E !== '1', 'Cần bật API thật cho Auth, Lịch và Nhóm.');
test.use({ trace: 'off', screenshot: 'off', video: 'off', actionTimeout: 10_000 });

async function request<T>(page: Page, path: string, method = 'GET', body?: object) {
  return page.evaluate(async ({ url, method, body }) => {
    const session = JSON.parse(sessionStorage.getItem('groupsync_auth_session') ?? 'null') as { accessToken: string } | null;
    const response = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${session?.accessToken}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json();
    return { status: response.status, code: payload.error?.code as string | undefined, data: payload.data as T };
  }, { url: apiBase + path, method, body });
}

function membersTab(page: Page) {
  return page.getByRole('tab', { name: 'Thành viên & Lời mời' });
}

async function signIn(page: Page, email: string, password: string) {
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

async function register(page: Page, fullName: string, email: string, password: string) {
  await page.goto('/register');
  await page.getByLabel('Họ và tên').fill(fullName);
  await page.locator('#register-email').fill(email);
  await page.locator('#register-password').fill(password);
  await page.getByLabel('Xác nhận mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng ký tài khoản' }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
}

test('bảng điều khiển và cài đặt phản ánh dữ liệu thật ở hai giao diện', async ({ page }) => {
  test.setTimeout(90_000);
  const apiCalls = new Set<string>();
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) apiCalls.add(url.origin + url.pathname);
  });
  await register(page, 'An Kiểm Thử', `alpha-${randomUUID()}@example.test`, `Qa-${randomUUID()}`);
  const name = 'Nhóm kiểm thử ' + randomUUID().slice(0, 6);
  const created = await request<{ id: number }>(page, '/groups', 'POST', { name });
  expect(created.status).toBe(201);
  for (const mode of ['light', 'dark']) {
    await page.evaluate((theme) => localStorage.setItem('groupsync-theme', theme), mode);
    await page.goto('/app/dashboard');
    const html = page.locator('html');
    if (mode === 'dark') await expect(html).toHaveClass(/dark/);
    else await expect(html).not.toHaveClass(/dark/);
    await expect(page.getByRole('heading', { name: 'Xin chào, An Kiểm Thử' })).toBeVisible();
    await expect(page.getByText('Chưa có lịch trình.')).toBeVisible();
    await expect(page.getByText(/Weekend Explorers/)).toHaveCount(0);
    const group = page.getByRole('link', { name: new RegExp(name) });
    await expect(group).toHaveAttribute('href', `/app/groups/${created.data.id}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await group.click();
    await expect(page.getByRole('heading', { name: 'Thành viên tham gia gần đây' })).toBeVisible();
    await expect(page.getByText('Đã đồng bộ', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto('/app/settings');
    await page.getByRole('tab', { name: 'Thông báo & Push' }).click();
    await expect(page.getByText(/Web Push và tùy chọn chung chưa khả dụng/)).toBeVisible();
    await page.getByRole('tab', { name: /Cài đặt ứng dụng/ }).click();
    await expect(page.getByText(/Trình duyệt có kết nối mạng/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect([...apiCalls].every((url) => url.startsWith(apiBase + '/'))).toBe(true);
  expect([...apiCalls].some((url) => /analytics|notification-preferences|places/.test(url))).toBe(false);
});

async function inviteFromWorkspace(page: Page, inviteType = 'MEMBER_JOIN') {
  await page.getByRole('button', { name: 'Mời tham gia' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').first().selectOption(inviteType);
  await dialog.getByRole('button', { name: 'Tạo liên kết', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sao chép liên kết mời' })).toBeVisible();
  await page.getByRole('button', { name: 'Sao chép liên kết mời' }).click();
  await expect(page.getByText('Đã sao chép liên kết mời!')).toBeVisible();
  return page.evaluate(() => navigator.clipboard.readText());
}

test('hai phiên Chrome tạo, chia sẻ, quản lý và tải lại nhóm trên MySQL', async ({ page: owner, browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const mobile = info.project.name === 'mobile';
  const viewport = owner.viewportSize() ?? undefined;
  const browserOptions = { baseURL, viewport, isMobile: mobile, hasTouch: mobile };
  const memberContext = await browser.newContext(browserOptions);
  const member = await memberContext.newPage();
  member.setDefaultTimeout(10_000);
  const suffix = randomUUID().slice(0, 12);
  const password = `Qa-${randomUUID()}`;
  const ownerEmail = `qa-a-${suffix}@example.test`;
  const memberEmail = `qa-b-${suffix}@example.test`;
  const ownerName = 'Người thử A';
  const memberName = 'Người thử B';
  const name = `Nhóm thử ${suffix}`;
  const updatedName = `Nhóm đã đổi tên ${suffix}`;
  const observedNetwork = new Set<string>();
  for (const page of [owner, member]) {
    page.on('response', (response) => {
      if (!response.url().startsWith(apiBase) || !response.headers()['x-trace-id']?.startsWith('req_')) return;
      const path = new URL(response.url()).pathname.replace('/api/v1', '')
        .replace(/\/public\/invites\/[^/]+/, '/public/invites/:token')
        .replace(/\/\d+(?=\/|$)/g, '/:id');
      observedNetwork.add(`${response.request().method()} ${path}`);
    });
  }

  let groupId = 0;
  let groupPath = '';
  let inviteUrl = '';
  let acceptPath = '';
  await owner.context().grantPermissions(['clipboard-read', 'clipboard-write']);

  try {
    await test.step('1. Tạo nhóm, đăng nhập lại và tải lại', async () => {
      await register(owner, ownerName, ownerEmail, password);
      await register(member, memberName, memberEmail, password);
      await owner.goto('/app/groups');
      await expect(owner.getByText('Bạn chưa có nhóm')).toBeVisible();
      await owner.getByRole('button', { name: 'Tạo nhóm mới', exact: true }).click();
      await owner.getByRole('dialog').getByLabel('Tên nhóm').fill(name);
      const createdResponse = owner.waitForResponse((response) =>
        response.url() === apiBase + '/groups' && response.request().method() === 'POST');
      await owner.getByRole('dialog').getByRole('button', { name: 'Tạo nhóm', exact: true }).click();
      const created = await createdResponse;
      expect(created.status()).toBe(201);
      const group = (await created.json()).data;
      groupId = group.id;
      groupPath = `/app/groups/${groupId}`;
      expect({ role: group.myRole, memberCount: group.memberCount }).toEqual({ role: 'OWNER', memberCount: 1 });
      await expect(owner.getByRole('heading', { name, exact: true })).toBeVisible();
      await owner.getByRole('button', { name: 'Mở menu tài khoản' }).click();
      await owner.getByText('Đăng xuất', { exact: true }).click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Đăng xuất' }).click();
      await expect(owner).toHaveURL(/\/login$/);
      await signIn(owner, ownerEmail, password);
      await expect(owner).toHaveURL(/\/app\/dashboard$/);
      await owner.goto('/app/groups');
      await expect(owner.getByRole('heading', { name, exact: true })).toHaveCount(1);
      await owner.getByRole('link', { name: 'Vào nhóm' }).click();
      await owner.reload();
      await expect(owner.getByText('1 thành viên', { exact: true })).toBeVisible();
      await member.goto(groupPath);
      await expect(member.getByText('Bạn không có quyền truy cập nhóm này.')).toBeVisible();
    });

    await test.step('2. Đổi tên và kiểm tra workspace, danh sách sau tải lại', async () => {
      await membersTab(owner).click();
      await owner.getByRole('button', { name: 'Sửa nhóm' }).click();
      await owner.getByRole('dialog').getByLabel('Tên nhóm').fill(updatedName);
      await owner.getByRole('button', { name: 'Lưu thay đổi' }).click();
      await expect(owner.getByRole('heading', { name: updatedName })).toBeVisible();
      await owner.reload();
      await expect(owner.getByRole('heading', { name: updatedName })).toBeVisible();
      await owner.goto('/app/groups');
      await expect(owner.getByRole('heading', { name: updatedName })).toBeVisible();
      await owner.getByRole('link', { name: 'Vào nhóm' }).click();
    });

    await test.step('3. Sao chép liên kết, B đăng nhập từ lời mời rồi tham gia', async () => {
      inviteUrl = await inviteFromWorkspace(owner);
      acceptPath = `/public/invites/${new URL(inviteUrl).pathname.split('/').pop()}/accept`;
      await member.getByRole('button', { name: 'Mở menu tài khoản' }).click();
      await member.getByText('Đăng xuất', { exact: true }).click();
      await member.getByRole('dialog').getByRole('button', { name: 'Đăng xuất' }).click();
      await expect(member).toHaveURL(/\/login$/);
      await member.goto(inviteUrl);
      await expect(member.getByText(updatedName, { exact: true }).first()).toBeVisible();
      await member.getByRole('link', { name: 'Đăng nhập để tham gia' }).click();
      await signIn(member, memberEmail, password);
      await expect(member.getByRole('heading', { name: 'Lời mời tham gia nhóm' })).toBeVisible();
      await member.getByRole('button', { name: 'Tham gia nhóm' }).click();
      await expect(member).toHaveURL(new RegExp(groupPath + '$'));
      await member.goto('/app/groups');
      await expect(member.getByRole('heading', { name: updatedName })).toBeVisible();
      await owner.reload();
      await expect(owner.getByText('2 thành viên', { exact: true })).toBeVisible();
      await membersTab(owner).click();
      await expect(owner.getByText(memberName, { exact: true })).toBeVisible();
      const storedMembers = await request<Array<{ role: string }>>(owner, `/groups/${groupId}/members`);
      expect(storedMembers.data.map(({ role }) => role)).toEqual(['OWNER', 'MEMBER']);
      console.info(`[${info.project.name}] Nhóm thử #${groupId}: 1 → 2 thành viên, tải lại vẫn có B.`);
      await owner.getByRole('tab', { name: 'Giờ rảnh chung' }).click();
      await expect(owner.getByText('Bản đồ giờ rảnh chung (Heatmap)')).toBeVisible();
      await owner.getByRole('tab', { name: /Bình chọn/ }).click();
      await expect(owner.getByRole('heading', { name: updatedName })).toBeVisible();
      await membersTab(owner).click();
    });

    await test.step('4. Tham gia lại, sau đó gửi hai yêu cầu khi B chưa thuộc nhóm', async () => {
      await member.goto(inviteUrl);
      await member.getByRole('button', { name: 'Tham gia nhóm' }).click();
      await expect(member.getByText('Bạn đã là thành viên của nhóm.')).toBeVisible();
      expect((await request(member, `/groups/${groupId}/leave`, 'POST')).status).toBe(200);
      const responses = await Promise.all([
        request<{ alreadyMember: boolean }>(member, acceptPath, 'POST'),
        request<{ alreadyMember: boolean }>(member, acceptPath, 'POST'),
      ]);
      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      expect(responses.map((response) => response.data.alreadyMember).sort()).toEqual([false, true]);
      await owner.reload();
      await expect(owner.getByText('2 thành viên', { exact: true })).toBeVisible();
    });

    const groupEndpoint = `/groups/${groupId}`;
    await test.step('6 và 7. Kiểm quyền, rời nhóm, xóa thành viên và giữ owner', async () => {
      await member.goto(groupPath);
      await membersTab(member).click();
      await expect(member.getByRole('button', { name: 'Sửa nhóm' })).toHaveCount(0);
      await expect(member.getByRole('button', { name: 'Mời tham gia' })).toHaveCount(0);
      expect((await request(member, groupEndpoint, 'PUT', { name: 'Không được đổi' })).status).toBe(403);
      expect((await request(member, groupEndpoint, 'DELETE')).status).toBe(403);
      expect((await request(member, groupEndpoint + '/invites')).status).toBe(403);
      expect((await request(owner, groupEndpoint + '/leave', 'POST')).status).toBe(403);
      await member.getByRole('button', { name: 'Rời nhóm', exact: true }).click();
      await member.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();
      await expect(member.getByText('2 thành viên', { exact: true })).toBeVisible();
      await member.getByRole('button', { name: 'Rời nhóm', exact: true }).click();
      await member.getByRole('dialog').getByRole('button', { name: 'Rời nhóm' }).click();
      await expect(member.getByText('Bạn chưa có nhóm')).toBeVisible();
      await member.goto(groupPath);
      await expect(member.getByText('Bạn không có quyền truy cập nhóm này.')).toBeVisible();
      expect((await request(member, acceptPath, 'POST')).status).toBe(200);
      await owner.reload();
      await membersTab(owner).click();
      await owner.getByRole('button', { name: `Xóa thành viên ${memberName}` }).click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();
      await expect(owner.getByText(memberName, { exact: true })).toBeVisible();
      await owner.getByRole('button', { name: `Xóa thành viên ${memberName}` }).click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Xóa thành viên' }).click();
      await expect(owner.getByText(memberName, { exact: true })).toHaveCount(0);
      await member.goto('/app/groups');
      await expect(member.getByText('Bạn chưa có nhóm')).toBeVisible();
    });

    await test.step('5. Thử link sai, hết hạn và thu hồi khi B chưa tham gia', async () => {
      await member.goto('/guest/invite/khong-ton-tai');
      await expect(member.getByText('Liên kết mời không hợp lệ.')).toBeVisible();
      const temporary = await request<{ inviteUrl: string }>(owner, groupEndpoint + '/invites', 'POST', {
        inviteType: 'MEMBER_JOIN', expiresAt: new Date(Date.now() + 5000).toISOString(),
      });
      expect(temporary.status).toBe(201);
      const expiryPath = temporary.data.inviteUrl;
      const previewPath = '/public/invites/' + expiryPath.split('/').pop();
      await expect.poll(async () => (await request(member, previewPath)).code, { timeout: 10_000 }).toBe('INVITE_EXPIRED');
      await member.goto(expiryPath);
      await expect(member.getByText('Liên kết mời đã hết hạn.')).toBeVisible();
      await owner.getByRole('button', { name: 'Thu hồi liên kết mời' }).first().click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();
      expect((await request(member, acceptPath.replace('/accept', ''))).status).toBe(200);
      await owner.getByRole('button', { name: 'Thu hồi liên kết mời' }).first().click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Thu hồi lời mời' }).click();
      await expect(owner.getByText('Đã thu hồi liên kết mời.')).toBeVisible();
      await member.goto(inviteUrl);
      await expect(member.getByText('Liên kết mời đã bị thu hồi.')).toBeVisible();
      expect((await request(member, acceptPath, 'POST')).code).toBe('INVITE_REVOKED');
      expect((await request<unknown[]>(owner, groupEndpoint + '/members')).data).toHaveLength(1);
    });

    await test.step('9. Lỗi tải/lưu, giữ nội dung, kiểm tra nút trên viewport hiện tại', async () => {
      const groupsUrl = (url: URL) => url.href.startsWith(apiBase + '/groups') && url.pathname.endsWith('/groups');
      await owner.context().route(groupsUrl, (route) => route.abort());
      await owner.goto('/app/groups');
      await expect(owner.getByText('Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng.')).toBeVisible();
      await expect(owner.getByText('Bạn chưa có nhóm')).toHaveCount(0);
      await owner.getByRole('button', { name: 'Tạo nhóm mới', exact: true }).click();
      await owner.getByRole('dialog').getByLabel('Tên nhóm').fill('Giữ tên nhóm khi mất mạng');
      await owner.getByRole('dialog').getByRole('button', { name: 'Tạo nhóm', exact: true }).click();
      await expect(owner.getByRole('dialog').getByRole('alert')).toContainText('Không thể kết nối');
      await expect(owner.getByRole('dialog').getByLabel('Tên nhóm')).toHaveValue('Giữ tên nhóm khi mất mạng');
      const noOverflow = await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      expect(noOverflow).toBe(true);
      await owner.context().unroute(groupsUrl);
      await owner.goto(groupPath);
      await expect(owner.getByRole('heading', { name: updatedName })).toBeVisible();
    });

    if (mobile) {
      await test.step('Khách chưa đăng nhập mở đúng nhóm trên giao diện tối', async () => {
        const guestUrl = await inviteFromWorkspace(owner, 'GUEST_ACCESS');
        await member.goto('/app/groups');
        await member.getByRole('button', { name: 'Mở menu tài khoản' }).click();
        await member.getByText('Đăng xuất', { exact: true }).click();
        await member.getByRole('dialog').getByRole('button', { name: 'Đăng xuất' }).click();
        await expect(member).toHaveURL(/\/login$/);
        await member.goto(guestUrl);
        await expect(member.getByText(updatedName, { exact: true }).first()).toBeVisible();
        await member.getByRole('button', { name: 'Chuyển giao diện sáng tối' }).click();
        await expect(member.locator('html')).toHaveClass(/dark/);
        await member.getByLabel('Tên hiển thị của bạn').fill('Khách thử');
        await member.getByRole('button', { name: 'Vào không gian khách mời' }).click();
        await expect(member.getByRole('heading', { name: 'Xin chào, Khách thử' })).toBeVisible();
        await expect(member.getByText(`Không gian khách mời của nhóm ${updatedName}`)).toBeVisible();
        expect((await request<unknown[]>(owner, groupEndpoint + '/members')).data).toHaveLength(1);
        await owner.getByRole('button', { name: 'Thu hồi liên kết mời' }).click();
        await owner.getByRole('dialog').getByRole('button', { name: 'Thu hồi lời mời' }).click();
        await expect(owner.getByText('Chưa có lời mời đang hoạt động.')).toBeVisible();
        await member.reload();
        await expect(member.getByText('Liên kết mời đã bị thu hồi.')).toBeVisible();
      });
    }

    await test.step('8. Hủy giải tán rồi xác nhận và thử lại link', async () => {
      const finalInvite = await inviteFromWorkspace(owner);
      await owner.getByRole('button', { name: 'Giải tán nhóm', exact: true }).click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();
      await expect(owner.getByRole('heading', { name: updatedName })).toBeVisible();
      await owner.getByRole('button', { name: 'Giải tán nhóm', exact: true }).click();
      await owner.getByRole('dialog').getByRole('button', { name: 'Giải tán nhóm' }).click();
      await expect(owner.getByText('Bạn chưa có nhóm')).toBeVisible();
      expect((await request(owner, groupEndpoint)).status).toBe(404);
      await member.goto(finalInvite);
      await expect(member.getByText('Liên kết mời đã bị thu hồi.')).toBeVisible();
    });

    await test.step('10. CRUD Lịch cá nhân và xác nhận Network tới Spring Boot', async () => {
      const title = `Lịch thử ${suffix}`;
      await owner.goto('/app/calendar');
      await owner.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
      await owner.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill(title);
      const createEvent = owner.waitForResponse((response) =>
        response.url() === apiBase + '/events' && response.request().method() === 'POST');
      await owner.getByRole('button', { name: 'Lưu sự kiện' }).click();
      const eventResponse = await createEvent;
      expect(eventResponse.status()).toBe(201);
      const eventId = (await eventResponse.json()).data.id;
      const eventPath = `/events/${eventId}`;
      await owner.reload();
      await expect(owner.getByRole('button', { name: new RegExp(title) }).first()).toBeVisible();
      expect((await request(owner, eventPath)).status).toBe(200);
      expect((await request(owner, eventPath, 'PUT', { title: `${title} đã sửa` })).status).toBe(200);
      expect((await request(owner, eventPath, 'DELETE')).status).toBe(200);
      expect((await request(owner, eventPath)).status).toBe(404);
      for (const endpoint of [
        'POST /auth/register', 'POST /auth/login', 'POST /auth/logout', 'GET /groups', 'POST /groups',
        'GET /groups/:id', 'PUT /groups/:id', 'DELETE /groups/:id', 'POST /groups/:id/leave',
        'GET /groups/:id/members', 'DELETE /groups/:id/members/:id',
        'GET /groups/:id/invites', 'POST /groups/:id/invites', 'DELETE /groups/:id/invites/:id',
        'GET /public/invites/:token', 'POST /public/invites/:token/accept',
        'GET /events', 'POST /events', 'GET /events/:id', 'PUT /events/:id', 'DELETE /events/:id',
      ]) {
        expect(observedNetwork.has(endpoint), endpoint).toBe(true);
      }
    });
  } finally {
    await memberContext.close();
  }
});
