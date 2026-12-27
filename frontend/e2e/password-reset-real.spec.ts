import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const mailbox = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const healthOrigin = process.env.GROUPSYNC_TEST_HEALTH_ORIGIN ?? new URL(apiBase).origin;

test.skip(process.env.GROUPSYNC_RESET_E2E !== '1', 'Cần Spring Boot, Redis và hộp thư Mailpit ở local.');
test.use({ trace: 'off', screenshot: 'off', video: 'off', actionTimeout: 10_000 });

interface MailSummary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
}

async function findMail(request: APIRequestContext, email: string, subject: string) {
  const response = await request.get(`${mailbox}/api/v1/search`, { params: { query: `to:${email}` } });
  const { messages } = await response.json() as { messages: MailSummary[] };
  return messages.find((message) => message.Subject === subject && message.To.some(({ Address }) => Address === email));
}

async function login(page: Page, email: string, password: string) {
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

test('nhận OTP qua Mailpit, đặt lại mật khẩu rồi đăng nhập bằng mật khẩu mới', async ({ page, request }, info) => {
  test.setTimeout(60_000);
  for (const url of [healthOrigin, apiBase, mailbox]) {
    expect(new URL(url).hostname, 'Chỉ gửi OTP thử trên máy cục bộ').toMatch(/^(localhost|127\.0\.0\.1)$/);
  }
  const health = await request.get(`${healthOrigin}/actuator/health`);
  expect(health.status()).toBe(200);
  expect(health.headers()['content-type']).toContain('json');
  const { components } = await health.json() as {
    components?: { mail?: { status?: string; details?: { location?: string } } };
  };
  expect(components?.mail?.details?.location ?? '', 'Test này yêu cầu SMTP Mailpit local')
    .toMatch(/^(localhost|127\.0\.0\.1|mailbox):1025$/);
  expect(components?.mail?.status, 'SMTP Mailpit phải sẵn sàng').toBe('UP');

  const email = `otp-e2e-${randomUUID()}@example.test`;
  const oldPassword = `Old-${randomUUID()}`;
  const newPassword = `New-${randomUUID()}`;
  const created = await request.post(`${apiBase}/auth/register`, {
    data: { email, password: oldPassword, fullName: 'Kiểm thử khôi phục' },
  });
  expect(created.status()).toBe(201);

  await page.goto('/reset-password');
  await expect(page.getByRole('alert')).toContainText('Bạn cần xác minh mã gửi về email');
  await expect(page.locator('#reset-password')).toHaveCount(0);
  await page.goto('/login');
  if (info.project.name === 'mobile') {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('button', { name: 'Chuyển giao diện sáng tối' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
  }
  await page.getByRole('link', { name: 'Quên mật khẩu?' }).click();
  if (info.project.name === 'mobile') {
    const mistypedEmail = `nham-${email}`;
    await page.locator('#forgot-email').fill(mistypedEmail);
    await page.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await expect(page.getByText(mistypedEmail, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sửa email' }).click();
    await expect(page.locator('#forgot-email')).toHaveValue(mistypedEmail);
  }
  await page.locator('#forgot-email').fill(email);
  const sent = page.waitForResponse((response) =>
    response.url() === `${apiBase}/auth/forgot-password` && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Gửi mã xác minh' }).click();
  const sentResponse = await sent;
  expect(sentResponse.status()).toBe(200);
  expect(sentResponse.headers()['x-trace-id']).toMatch(/^req_/);
  await expect(page.getByText('Nếu email này đã đăng ký với GROUPSYNC, bạn sẽ nhận được mã xác minh.')).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sửa email' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Gửi lại mã sau/ })).toBeDisabled();
  await expect(page.locator('#reset-code')).toHaveAttribute('inputmode', 'numeric');
  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(noOverflow).toBe(true);

  const resetSubject = 'Mã xác minh đặt lại mật khẩu GROUPSYNC';
  await expect.poll(async () => Boolean(await findMail(request, email, resetSubject))).toBe(true);
  const message = await findMail(request, email, resetSubject);
  if (!message) throw new Error('Không tìm thấy email đặt lại mật khẩu trong Mailpit');
  const response = await request.get(`${mailbox}/api/v1/message/${message.ID}`);
  const body = await response.json() as { Text: string };
  expect(body.Text.includes('10 phút')).toBe(true);
  const code = body.Text.match(/\b[0-9]{6}\b/)?.[0];
  if (!code) throw new Error('Email không có mã xác minh 6 chữ số');
  const wrong = code === '000001' ? '000002' : '000001';
  await page.locator('#reset-code').focus();
  await page.keyboard.insertText(wrong);
  await expect(page.locator('#reset-code')).toHaveValue(wrong);
  await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
  await expect(page.getByText('Mã xác minh không đúng. Vui lòng nhập lại.')).toBeVisible();

  await page.locator('#reset-code').fill(code);
  await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.locator('#reset-password').fill(newPassword);
  await page.locator('#reset-confirm-password').fill(newPassword);
  await page.getByRole('button', { name: 'Hiện mật khẩu xác nhận' }).click();
  await expect(page.locator('#reset-password')).toHaveAttribute('type', 'password');
  await expect(page.locator('#reset-confirm-password')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Ẩn mật khẩu xác nhận' }).click();
  await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Đã đặt lại mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới.')).toBeVisible();
  await expect.poll(async () => Boolean(await findMail(request, email, 'Mật khẩu GROUPSYNC đã được đổi'))).toBe(true);

  await login(page, email, oldPassword);
  await expect(page.getByText('Email hoặc mật khẩu không chính xác.')).toBeVisible();
  await login(page, email, newPassword);
  await expect(page).toHaveURL(/\/app\/dashboard$/);
});

test('cập nhật hồ sơ và xác nhận đổi mật khẩu qua phiên hiện tại', async ({ page, request }) => {
  test.setTimeout(85_000);
  const email = `settings-${randomUUID()}@example.test`;
  const password = randomUUID();
  const replacement = randomUUID();
  const signup = await request.post(`${apiBase}/auth/register`, {
    data: { email, password, fullName: 'Hồ sơ ban đầu' },
  });
  expect(signup.status()).toBe(201);
  const accountId = (await signup.json()).data.user.id;
  await page.goto('/login');
  // VAL-015: đăng nhập với email có khoảng trắng đầu/cuối phải được chuẩn hóa và thành công
  await login(page, `  ${email}  `, password);
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await page.goto('/app/settings');
  const name = page.getByLabel('Họ và tên');
  await expect(name).toHaveValue('Hồ sơ ban đầu');
  const save = page.getByRole('button', { name: 'Lưu thay đổi', exact: true });
  await name.fill('   ');
  await save.click();
  await expect(page.getByText('Vui lòng nhập họ và tên từ 2 đến 120 ký tự.')).toBeVisible();
  await name.fill('  A  ');
  await save.click();
  await expect(page.getByText('Vui lòng nhập họ và tên từ 2 đến 120 ký tự.')).toBeVisible();
  await name.fill('An');
  const twoCharChange = page.waitForResponse((r) => r.url() === `${apiBase}/users/me` && r.request().method() === 'PUT');
  await save.click();
  expect((await twoCharChange).status()).toBe(200);
  await expect(name).toHaveValue('An');
  await name.fill('Hồ sơ đã cập nhật');
  await page.getByLabel('Múi giờ hiển thị').selectOption('UTC');
  const change = page.waitForResponse((r) => r.url() === `${apiBase}/users/me` && r.request().method() === 'PUT');
  await save.click();
  const changed = await change;
  expect(changed.status()).toBe(200);
  expect((await changed.json()).data).toMatchObject({ id: accountId, fullName: 'Hồ sơ đã cập nhật', timezone: 'UTC' });
  await page.reload();
  await expect(name).toHaveValue('Hồ sơ đã cập nhật');
  await expect(page.getByLabel('Múi giờ hiển thị')).toHaveValue('UTC');
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  const open = page.getByRole('button', { name: 'Đổi mật khẩu', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Đổi mật khẩu' });
  await dialog.getByRole('button', { name: 'Hủy' }).click();
  await expect(dialog).toHaveCount(0);
  await open.click();
  const current = dialog.getByLabel('Mật khẩu hiện tại', { exact: true });
  const next = dialog.getByLabel('Mật khẩu mới', { exact: true });
  const confirm = dialog.getByLabel('Xác nhận mật khẩu mới', { exact: true });
  const submit = dialog.getByRole('button', { name: 'Đổi mật khẩu' });
  await current.fill(randomUUID());
  await next.fill('short');
  await confirm.fill('short');
  await submit.click();
  await expect(dialog.getByText(/Mật khẩu mới cần ít nhất 8 ký tự/)).toBeVisible();
  await next.fill(replacement);
  await confirm.fill('khong-khop-1234');
  await submit.click();
  await expect(dialog.getByText('Mật khẩu xác nhận không khớp.')).toBeVisible();
  await confirm.fill(replacement);
  await submit.click();
  await expect(dialog.getByText('Mật khẩu hiện tại không chính xác.')).toBeVisible();
  await current.fill(password);
  await next.fill(password);
  await confirm.fill(password);
  await submit.click();
  await expect(dialog.getByText('Mật khẩu mới phải khác mật khẩu hiện tại.')).toBeVisible();
  await next.fill(replacement);
  await confirm.fill(replacement);
  const confirmation = page.waitForResponse((r) => r.url() === `${apiBase}/users/me/password` && r.request().method() === 'PUT');
  await submit.click();
  expect((await confirmation).ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(name).toHaveValue('Hồ sơ đã cập nhật');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.context().clearCookies();
  await page.goto('/login');
  await login(page, email, password);
  await expect(page.getByText('Email hoặc mật khẩu không chính xác.')).toBeVisible();
  await login(page, email, replacement);
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await page.goto('/app/settings');
  await expect(name).toHaveValue('Hồ sơ đã cập nhật');
});
