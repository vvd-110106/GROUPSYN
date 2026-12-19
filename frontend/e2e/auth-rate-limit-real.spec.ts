import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const loginUrl = `${apiBase}/auth/login`;

test.skip(process.env.GROUPSYNC_REAL_E2E !== '1', 'Cần bật API thật cho Auth.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('đăng nhập hiển thị lỗi mật khẩu và thời gian chờ do backend trả về', async ({ page, request }) => {
  const fullName = 'Kiểm thử giới hạn đăng nhập';
  const password = `Test-${randomUUID()}`;
  const blockedEmail = `login-${randomUUID()}@example.test`;
  const validEmail = `login-${randomUUID()}@example.test`;
  for (const email of [blockedEmail, validEmail]) {
    const created = await request.post(`${apiBase}/auth/register`, {
      data: { email, password, fullName },
    });
    expect(created.status()).toBe(201);
  }

  await page.goto('/login');
  const emailInput = page.locator('#login-email');
  const passwordInput = page.locator('#login-password');
  const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await emailInput.fill(blockedEmail);
  await passwordInput.fill(`Wrong-${randomUUID()}`);

  for (let attempt = 0; attempt < 5; attempt++) {
    const rejected = page.waitForResponse((response) => response.url() === loginUrl && response.request().method() === 'POST');
    await submit.click();
    expect((await rejected).status()).toBe(401);
    await expect(page.getByText('Email hoặc mật khẩu không chính xác.')).toBeVisible();
  }

  await passwordInput.fill(password);
  const limited = page.waitForResponse((response) => response.url() === loginUrl && response.request().method() === 'POST');
  await submit.click();
  const response = await limited;
  expect(response.status()).toBe(429);
  const wait = Number(await response.headerValue('retry-after'));
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThanOrEqual(60);
  await expect(page.getByText(`Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${wait} giây.`)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  await emailInput.fill(validEmail);
  await submit.click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await page.goto('/app/settings');
  const reloadedProfile = page.waitForResponse(
    (profile) => profile.url() === `${apiBase}/users/me` && profile.request().method() === 'GET',
  );
  await page.reload();
  const profile = await reloadedProfile;
  expect(profile.status()).toBe(200);
  expect(await profile.json()).toMatchObject({ data: { email: validEmail } });
  await expect(page.getByText(validEmail, { exact: true })).toBeVisible();
});
