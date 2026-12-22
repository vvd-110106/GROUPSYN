import { expect, test } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const adminEmail = process.env.T84_ADMIN_EMAIL ?? '';
const adminPassword = process.env.T84_ADMIN_PASSWORD ?? '';
const providedUserEmail = process.env.T84_USER_EMAIL ?? '';
const providedUserPassword = process.env.T84_USER_PASSWORD ?? '';

test.skip(
  process.env.GROUPSYNC_REAL_E2E !== '1' || !adminEmail || !adminPassword,
  'Cần bật GROUPSYNC_REAL_E2E=1 cùng tài khoản thử ADMIN (T84_ADMIN_EMAIL/T84_ADMIN_PASSWORD) để chạy kiểm thử T84 nối backend thật.',
);
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth, label).toBeLessThanOrEqual(dims.clientWidth + 2);
}

test('luồng đầy đủ T84 trên Spring Boot thật: 403 USER, danh sách/tìm kiếm/chi tiết/khóa-mở khóa, chặn khóa Admin cuối và responsive Light/Dark', async ({
  context,
  page,
  request,
}, testInfo) => {
  test.setTimeout(60_000);
  const tag = `${testInfo.project.name}-${Date.now().toString(36)}`;
  // Chủ động tạo tài khoản USER thử cách ly cho từng lượt chạy để không phụ thuộc dữ liệu cũ hay va chạm giữa các viewport.
  let userEmail = providedUserEmail;
  let userPassword = providedUserPassword;
  if (!userEmail || !userPassword) {
    userEmail = `t84-user-${tag}@groupsync.test`;
    userPassword = 'UserPass!T84#2026';
    const regResp = await request.post(`${apiBase}/auth/register`, {
      data: { email: userEmail, password: userPassword, fullName: `Người dùng thử T84 ${tag}` },
    });
    expect(regResp.status()).toBe(201);
  }

  const userPage = await context.newPage();
  await userPage.goto('/login');

  // 1. USER đăng nhập thật qua Spring Boot và bị chặn 403 khi mở /admin/users
  const userLoginResp = userPage.waitForResponse(
    (resp) => resp.url() === `${apiBase}/auth/login` && resp.request().method() === 'POST',
  );
  await userPage.locator('#login-email').fill(userEmail);
  await userPage.locator('#login-password').fill(userPassword);
  await userPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const userLogin = await userLoginResp;
  expect(userLogin.status()).toBe(200);
  expect(userLogin.headers()['x-trace-id']).toBeTruthy();
  await expect(userPage).toHaveURL(/\/app\/dashboard$/);

  await userPage.goto('/admin/users');
  await expect(userPage).toHaveURL(/\/403$/);
  await expect(userPage.getByText('403 Forbidden')).toBeVisible();
  await expectNoHorizontalOverflow(userPage, '403 page');
  await userPage.close();
  await context.clearCookies();

  // 2. ADMIN đăng nhập thật và mở /admin/users nối GET /api/v1/admin/users
  await page.goto('/login');

  const adminLoginResp = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/auth/login` && resp.request().method() === 'POST',
  );
  await page.locator('#login-email').fill(adminEmail);
  await page.locator('#login-password').fill(adminPassword);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const adminLogin = await adminLoginResp;
  expect(adminLogin.status()).toBe(200);
  expect(adminLogin.headers()['x-trace-id']).toBeTruthy();
  const adminSession = (await adminLogin.json()) as {
    data: { accessToken: string; user: { id: number; email: string } };
  };
  await expect(page).toHaveURL(/\/admin\/dashboard$/);

  const listRespPromise = page.waitForResponse(
    (resp) => resp.url().startsWith(`${apiBase}/admin/users?`) && resp.request().method() === 'GET',
  );
  await page.goto('/admin/users');
  const listResp = await listRespPromise;
  expect(listResp.status()).toBe(200);
  expect(listResp.headers()['x-trace-id']).toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Quản lý người dùng' })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin users list light');

  // 3. Chủ động đưa hệ thống thử về đúng trạng thái 1 ADMIN hoạt động để kiểm tra quy tắc chặn khóa ADMIN cuối (403),
  // đồng thời xác minh nếu có ADMIN hoạt động thứ hai thì khóa ADMIN thứ hai hợp lệ (200) rồi khôi phục lại ở finally.
  const activeAdminsResp = await request.get(`${apiBase}/admin/users`, {
    headers: { Authorization: `Bearer ${adminSession.data.accessToken}` },
    params: { role: 'ADMIN', status: 'ACTIVE', size: '100' },
  });
  expect(activeAdminsResp.status()).toBe(200);
  const activeAdmins = (
    (await activeAdminsResp.json()) as {
      data: { items: Array<{ id: number; email: string }> };
    }
  ).data.items;
  const otherActiveAdmins = activeAdmins.filter((item) => item.id !== adminSession.data.user.id);
  const temporarilyLockedAdminIds: number[] = [];

  try {
    for (const otherAdmin of otherActiveAdmins) {
      const lockOtherResp = await request.patch(`${apiBase}/admin/users/${otherAdmin.id}/status`, {
        headers: { Authorization: `Bearer ${adminSession.data.accessToken}` },
        data: { status: 'LOCKED', reason: `Tạm khóa Admin phụ để kiểm tra quy tắc Admin cuối (${tag})` },
      });
      expect(lockOtherResp.status()).toBe(200);
      temporarilyLockedAdminIds.push(otherAdmin.id);
    }

    const adminSearchResp = page.waitForResponse(
      (resp) =>
        resp.url().startsWith(`${apiBase}/admin/users?`) &&
        resp.url().includes(encodeURIComponent(adminEmail)) &&
        resp.request().method() === 'GET',
    );
    await page.getByRole('searchbox').fill(adminEmail);
    expect((await adminSearchResp).status()).toBe(200);
    await page.getByRole('button', { name: 'Khóa', exact: true }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
    await expect(page.getByText('Bắt buộc nhập lý do thay đổi trạng thái.')).toBeVisible();
    await page.getByLabel('Lý do thực hiện').fill('Kiểm tra chặn khóa admin cuối');
    const lockAdminResp = page.waitForResponse(
      (resp) => resp.url().includes('/admin/users/') && resp.url().endsWith('/status') && resp.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
    const lockAdmin = await lockAdminResp;
    expect(lockAdmin.status()).toBe(403);
    expect(lockAdmin.headers()['x-trace-id']).toBeTruthy();
    await expect(page.getByText('Không thể khóa tài khoản quản trị viên cuối cùng')).toBeVisible();
    await page.keyboard.press('Escape');
    await page
      .getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })
      .getByRole('button', { name: 'Bỏ thay đổi', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    for (const lockedAdminId of temporarilyLockedAdminIds) {
      const restoreResp = await request.patch(`${apiBase}/admin/users/${lockedAdminId}/status`, {
        headers: { Authorization: `Bearer ${adminSession.data.accessToken}` },
        data: { status: 'ACTIVE', reason: `Khôi phục Admin phụ sau kiểm thử T84 (${tag})` },
      });
      expect(restoreResp.status()).toBe(200);
    }
  }

  // 4. Tìm kiếm USER thử nghiệm -> vào trang chi tiết -> khóa -> xác minh trạng thái -> mở khóa
  const userSearchResp = page.waitForResponse(
    (resp) =>
      resp.url().startsWith(`${apiBase}/admin/users?`) &&
      resp.url().includes(encodeURIComponent(userEmail)) &&
      resp.request().method() === 'GET',
  );
  await page.getByRole('searchbox').fill(userEmail);
  expect((await userSearchResp).status()).toBe(200);

  const detailRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().startsWith(`${apiBase}/admin/users/`) &&
      /\/\d+$/.test(resp.url()) &&
      resp.request().method() === 'GET',
  );
  await page.getByRole('link', { name: new RegExp(userEmail) }).click();
  const detailResp = await detailRespPromise;
  expect(detailResp.status()).toBe(200);
  expect(detailResp.headers()['x-trace-id']).toBeTruthy();
  expect(await detailResp.json()).toMatchObject({ data: { email: userEmail, role: 'USER' } });
  await expect(page).toHaveURL(/\/admin\/users\/\d+$/);
  await expectNoHorizontalOverflow(page, 'admin user detail light');
  const detailUrl = detailResp.url();

  await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
  await page.getByLabel('Lý do thực hiện').fill('Kiểm thử T84 khóa từ trang chi tiết');
  const lockUserResp = page.waitForResponse(
    (resp) => resp.url() === `${detailUrl}/status` && resp.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Xác nhận khóa', exact: true }).click();
  expect((await lockUserResp).status()).toBe(200);
  await expect(page.getByText('Đã khóa')).toBeVisible();
  await expect(page.getByText('Kiểm thử T84 khóa từ trang chi tiết')).toBeVisible();

  const reloadDetailResp = page.waitForResponse(
    (resp) => resp.url() === detailUrl && resp.request().method() === 'GET',
  );
  await page.reload();
  expect((await reloadDetailResp).status()).toBe(200);
  await expect(page.getByText('Đã khóa', { exact: true })).toBeVisible();
  await expect(page.getByText('Kiểm thử T84 khóa từ trang chi tiết')).toBeVisible();

  // Chuyển Dark mode kiểm tra responsive không tràn ngang
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expectNoHorizontalOverflow(page, 'admin user detail dark');

  // Mở khóa lại để giữ trạng thái sạch cho các viewport tiếp theo
  await page.getByRole('button', { name: 'Mở khóa tài khoản', exact: true }).click();
  await page.getByLabel('Lý do thực hiện').fill('Mở khóa sau kiểm thử T84');
  const unlockUserResp = page.waitForResponse(
    (resp) => resp.url() === `${detailUrl}/status` && resp.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Xác nhận mở khóa', exact: true }).click();
  expect((await unlockUserResp).status()).toBe(200);
  await expect(page.getByText('Hoạt động', { exact: true })).toBeVisible();

  const reloadedActiveResp = page.waitForResponse(
    (resp) => resp.url() === detailUrl && resp.request().method() === 'GET',
  );
  await page.reload();
  expect((await reloadedActiveResp).status()).toBe(200);
  await expect(page.getByText('Hoạt động', { exact: true })).toBeVisible();
});
