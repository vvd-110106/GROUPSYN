import { expect, test } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const adminEmail = process.env.T84_ADMIN_EMAIL ?? '';
const adminPassword = process.env.T84_ADMIN_PASSWORD ?? '';
const userEmail = process.env.T84_USER_EMAIL ?? '';
const userPassword = process.env.T84_USER_PASSWORD ?? '';

test.skip(
  process.env.GROUPSYNC_REAL_E2E !== '1' || !adminEmail || !adminPassword || !userEmail || !userPassword,
  'Cần bật GROUPSYNC_REAL_E2E=1 cùng tài khoản thử USER/ADMIN để chạy kiểm thử T84 nối backend thật.',
);
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth, label).toBeLessThanOrEqual(dims.clientWidth + 2);
}

test('luồng đầy đủ T84 trên Spring Boot thật: 403 USER, danh sách/tìm kiếm/chi tiết/khóa-mở khóa và responsive Light/Dark', async ({
  context,
  page,
}) => {
  const userPage = await context.newPage();
  await userPage.goto('/login');

  // 1. USER đăng nhập thật qua Spring Boot 8080 và bị chặn 403 khi mở /admin/users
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

  // 2. ADMIN đăng nhập thật và mở /admin/users nối GET /api/v1/admin/users trên Spring Boot 8080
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

  // 3. Kiểm tra chặn khóa ADMIN cuối ngay trong modal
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
