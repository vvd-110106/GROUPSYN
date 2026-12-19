import { expect, test } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const loginUrl = `${apiBase}/auth/login`;
const adminEmail = process.env.T82_ADMIN_EMAIL ?? '';
const adminPassword = process.env.T82_ADMIN_PASSWORD ?? '';
const userEmail = process.env.T82_USER_EMAIL ?? '';
const userPassword = process.env.T82_USER_PASSWORD ?? '';

test.skip(
  process.env.GROUPSYNC_REAL_E2E !== '1' || !adminEmail || !adminPassword || !userEmail || !userPassword,
  'Cần bật GROUPSYNC_REAL_E2E=1 cùng tài khoản thử USER/ADMIN để chạy kiểm thử RBAC thật.',
);
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('đăng nhập USER và ADMIN đi tới Spring Boot và áp đúng quyền truy cập màn hình', async ({ page }) => {
  await page.goto('/login');

  const userLoginResp = page.waitForResponse(
    (resp) => resp.url() === loginUrl && resp.request().method() === 'POST',
  );
  await page.locator('#login-email').fill(userEmail);
  await page.locator('#login-password').fill(userPassword);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  const userResp = await userLoginResp;
  expect(userResp.status()).toBe(200);
  expect(userResp.headers()['x-trace-id']).toBeTruthy();
  expect(await userResp.json()).toMatchObject({ data: { user: { email: userEmail, role: 'USER' } } });
  await expect(page).toHaveURL(/\/app\/dashboard$/);

  await page.goto('/admin/dashboard');
  await expect(page).toHaveURL(/\/403$/);
  await expect(page.getByText('403 Forbidden')).toBeVisible();

  await page.evaluate(() => {
    window.localStorage.removeItem('groupsync-auth');
  });
  await page.goto('/login');

  const adminLoginResp = page.waitForResponse(
    (resp) => resp.url() === loginUrl && resp.request().method() === 'POST',
  );
  await page.locator('#login-email').fill(adminEmail);
  await page.locator('#login-password').fill(adminPassword);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  const adminResp = await adminLoginResp;
  expect(adminResp.status()).toBe(200);
  expect(adminResp.headers()['x-trace-id']).toBeTruthy();
  expect(await adminResp.json()).toMatchObject({ data: { user: { email: adminEmail, role: 'ADMIN' } } });
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Tổng quan quản trị' })).toBeVisible();
});
