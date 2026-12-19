import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const timezoneId = 'Asia/Ho_Chi_Minh';
test.skip(process.env.GROUPSYNC_REAL_E2E !== '1', 'Cần Vite, Spring Boot và MySQL local.');
test.use({ timezoneId, trace: 'off', screenshot: 'off', video: 'off' });

function waitForApi(page: Page, path: string, method: string) {
  return page.waitForResponse((response) =>
    response.url().split('?')[0] === api + path && response.request().method() === method,
  );
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const link = page.getByRole('link', { name: 'Xem tất cả thông báo' });
  if (await link.isVisible()) {
    const box = await link.locator('../..').boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}

test('job nhắc lịch, chuông, quyền hai tài khoản và tải lại trạng thái đã đọc', async ({ page, request }, info) => {
  test.setTimeout(210_000);
  await page.emulateMedia({ colorScheme: 'light' });
  async function register() {
    const email = `reminder-${randomUUID()}@example.test`;
    const password = `Test-${randomUUID()}`;
    const signup = await request.post(api + '/auth/register', { data: { email, password, fullName: 'Thử nhắc lịch' } });
    expect(signup.status()).toBe(201);
    return { email, password, headers: { Authorization: `Bearer ${(await signup.json()).data.accessToken}` } };
  }
  async function login(account: Awaited<ReturnType<typeof register>>) {
    await page.locator('#login-email').fill(account.email);
    await page.locator('#login-password').fill(account.password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
  }
  const owner = await register();
  const other = await register();
  const bell = page.getByRole('button', { name: /Xem nhanh thông báo/ });
  const title = `F14-${info.project.name}-${randomUUID().slice(0, 8)}` + (info.project.name === 'mobile' ? 'A'.repeat(80) : '');
  await page.goto('/login');
  await login(owner);
  await page.goto('/app/calendar');
  await expect(bell).toHaveAccessibleName('Xem nhanh thông báo');
  await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
  const form = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
  const minutes = info.project.name === 'desktop' ? 16 : 10;
  const start = (Math.floor(Date.now() / 60000) + minutes) * 60000;
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: timezoneId });
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timezoneId, hour: '2-digit', minute: '2-digit' });
  const end = start + 1800000;
  await form.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill(title);
  await form.locator('#event-start-date').fill(date.format(start));
  await form.locator('#event-start-time').fill(time.format(start));
  await form.locator('#event-end-date').fill(date.format(end));
  await form.locator('#event-end-time').fill(time.format(end));
  const saved = waitForApi(page, '/events', 'POST');
  await form.getByRole('button', { name: 'Lưu sự kiện' }).click();
  const result = await saved;
  expect(result.status()).toBe(201);
  const event = (await result.json()).data;
  expect(event.reminderMinutes).toBe(15);
  expect(Date.parse(event.startTimeUtc)).toBe(start);
  await expect(form).toBeHidden();
  await expect(bell).toHaveAccessibleName('Xem nhanh thông báo, 1 chưa đọc', { timeout: 115_000 });
  const list = await request.get(api + '/notifications', { headers: owner.headers });
  expect(list.headers()['x-trace-id']).toBeTruthy();
  const inbox = (await list.json()).data;
  expect(inbox.items).toHaveLength(1);
  const item = inbox.items[0];
  expect(item.referenceId).toBe(event.id);
  expect(Date.parse(item.createdAt)).toBeGreaterThanOrEqual(start - 900000);
  const readPath = `/notifications/${item.id}/read`;
  expect((await request.patch(api + readPath, { headers: other.headers })).status()).toBe(404);
  expect((await request.get(api + '/events/' + event.id, { headers: other.headers })).status()).toBe(403);
  await bell.click();
  await expect(page.locator('header').getByRole('button', { name: new RegExp(title) })).toBeVisible();
  await fits(page);
  await page.keyboard.press('Escape');
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  await bell.click();
  await page.locator('h1').first().click({ position: { x: 1, y: 1 } });
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  await bell.click();
  await page.getByRole('link', { name: 'Xem tất cả thông báo' }).click();
  await expect(page.getByText('Chưa đọc (1)')).toBeVisible();
  await page.getByRole('tab', { name: 'Chưa đọc (1)' }).click();
  await expect(page.getByText(new RegExp(title))).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await fits(page);
  await page.evaluate(() => localStorage.setItem('groupsync-theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.getByText('Chưa đọc (1)')).toBeVisible();
  await fits(page);
  await bell.click();
  await fits(page);
  const marked = waitForApi(page, readPath, 'PATCH');
  await page.locator('header').getByRole('button', { name: new RegExp(title) }).click();
  expect((await marked).status()).toBe(200);
  await expect(page.getByRole('dialog', { name: title })).toBeVisible();
  await expect(bell).toHaveAccessibleName('Xem nhanh thông báo');
  await page.goto('/app/notifications');
  const refreshed = waitForApi(page, '/notifications', 'GET');
  await page.reload();
  const data = (await (await refreshed).json()).data;
  expect(data.unreadCount).toBe(0);
  expect(data.items).toHaveLength(1);
  expect(data.items[0]).toMatchObject({ id: item.id, read: true });
  await expect(page.getByText('Chưa đọc (0)')).toBeVisible();

  if (info.project.name === 'desktop') {
    const extra = await request.post(api + '/events', { headers: owner.headers, data: {
      title: 'F14-Lịch thử xóa', startTimeUtc: new Date(Date.now() + 420000).toISOString(),
      endTimeUtc: new Date(Date.now() + 540000).toISOString(), timezone: timezoneId, reminderMinutes: 15,
    } });
    expect(extra.status()).toBe(201);
    const extraId = (await extra.json()).data.id;
    await expect(page.getByText('Chưa đọc (1)')).toBeVisible({ timeout: 55_000 });
    const all = waitForApi(page, '/notifications/read-all', 'PATCH');
    await page.getByRole('button', { name: /Đánh dấu tất cả đã đọc/ }).click();
    expect((await all).status()).toBe(200);
    await expect(bell).toHaveAccessibleName('Xem nhanh thông báo');
    expect((await request.delete(api + '/events/' + extraId, { headers: owner.headers })).status()).toBe(200);
    await page.getByRole('button', { name: 'Mở sự kiện', exact: true }).first().click();
    await expect(page.getByText(/Sự kiện không còn tồn tại/)).toBeVisible();
    await page.getByRole('button', { name: 'Mở menu tài khoản' }).click();
    await page.getByText('Đăng xuất', { exact: true }).click();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login(other);
    await bell.click();
    await expect(page.getByText('Chưa có thông báo.')).toBeVisible();
    await page.getByRole('link', { name: 'Xem tất cả thông báo' }).click();
    await expect(page.getByText('Không có thông báo nào')).toBeVisible();
    await expect(page.getByText(new RegExp(title))).toHaveCount(0);
  }
});
