import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const date = '2027-01-12';
const timezoneId = 'Asia/Ho_Chi_Minh';

test.skip(process.env.GROUPSYNC_REAL_E2E !== '1', 'Cần Vite, Spring Boot và MySQL local.');
test.use({ timezoneId, trace: 'off', screenshot: 'off', video: 'off' });

async function register(request: APIRequestContext, fullName: string) {
  const email = `availability-${randomUUID()}@example.test`;
  const password = `Test-${randomUUID()}`;
  const response = await request.post(`${api}/auth/register`, { data: { fullName, email, password } });
  expect(response.status()).toBe(201);
  const { data } = await response.json();
  return { email, password, fullName, headers: { Authorization: `Bearer ${data.accessToken}` } };
}

async function login(page: Page, account: Pick<Awaited<ReturnType<typeof register>>, 'email' | 'password'>) {
  await page.goto('/login');
  await page.locator('#login-email').fill(account.email);
  await page.locator('#login-password').fill(account.password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
}

function waitForDay(page: Page, groupId: number) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return response.request().method() === 'GET' && url.searchParams.get('date') === date &&
      `${url.origin}${url.pathname}` === `${api}/groups/${groupId}/common-slots`;
  });
}

async function openAvailability(page: Page, groupId: number) {
  await page.goto(`/app/groups/${groupId}`);
  await page.getByRole('tab', { name: 'Giờ rảnh chung', exact: true }).click();
  const loaded = waitForDay(page, groupId);
  await page.getByLabel('Ngày xem giờ rảnh').fill(date);
  const response = await loaded;
  expect(response.status()).toBe(200);
  expect(response.headers()['x-trace-id']).toBeTruthy();
  await expect(page.getByRole('form', { name: 'Giờ rảnh của tôi' })).toBeVisible();
}

async function save(page: Page, groupId: number, start: string, end: string) {
  const form = page.getByRole('form', { name: 'Giờ rảnh của tôi' });
  await form.getByLabel('Bắt đầu 1').fill(start);
  await form.getByLabel('Kết thúc 1').fill(end);
  const saved = page.waitForResponse((response) =>
    response.request().method() === 'PUT' && response.url() === `${api}/groups/${groupId}/availability`,
  );
  await form.getByRole('button', { name: 'Lưu giờ rảnh' }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  expect(response.headers()['x-trace-id']).toBeTruthy();
  return (await response.json()).data;
}

async function reloadDay(page: Page, groupId: number) {
  const loaded = waitForDay(page, groupId);
  await page.reload();
  const response = await loaded;
  expect(response.status()).toBe(200);
  expect(response.headers()['x-trace-id']).toBeTruthy();
  await expect(page.getByLabel('Ngày xem giờ rảnh')).toHaveValue(date);
}

test('hai thành viên lưu giờ Việt Nam, xem giao nhau và tải lại sau khi hai khoảng chỉ chạm', async ({
  browser, request, page: owner, baseURL,
}, info) => {
  test.setTimeout(80_000);
  const a = await register(request, 'Thành viên A');
  const b = await register(request, 'Thành viên B');
  const created = await request.post(`${api}/groups`, {
    headers: a.headers, data: { name: `Kiểm thử giờ rảnh ${randomUUID().slice(0, 8)}` },
  });
  expect(created.status()).toBe(201);
  const groupId = (await created.json()).data.id as number;
  const memberContext = await browser.newContext({
    baseURL, timezoneId, viewport: owner.viewportSize(),
    isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch,
  });
  const member = await memberContext.newPage();

  try {
    const invited = await request.post(`${api}/groups/${groupId}/invites`, {
      headers: a.headers,
      data: { inviteType: 'MEMBER_JOIN', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), maxUses: 1 },
    });
    expect(invited.status()).toBe(201);
    const inviteToken = (await invited.json()).data.inviteUrl.split('/').at(-1);
    const joined = await request.post(`${api}/public/invites/${inviteToken}/accept`, { headers: b.headers });
    expect(joined.status()).toBe(200);

    await login(owner, a);
    await login(member, b);
    await openAvailability(owner, groupId);
    await openAvailability(member, groupId);
    await member.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
    await expect(member.locator('html')).toHaveClass(/dark/);

    const first = await save(owner, groupId, '19:00', '21:00');
    expect(first.mySlots).toEqual([{ startTimeUtc: `${date}T12:00:00Z`, endTimeUtc: `${date}T14:00:00Z` }]);
    await expect(owner.getByText('Còn thiếu giờ rảnh của Thành viên B.')).toBeVisible();
    await expect(owner.getByRole('list', { name: 'Xếp hạng giờ rảnh' })).toContainText('1/2 người rảnh');

    await save(member, groupId, '20:00', '22:00');
    for (const page of [owner, member]) {
      await reloadDay(page, groupId);
      const ranking = page.getByRole('list', { name: 'Xếp hạng giờ rảnh' });
      const best = ranking.getByRole('listitem').first();
      await expect(best).toContainText('20:00–21:00');
      await expect(best).toContainText('Tất cả thành viên cùng rảnh');
      await expect(best).toContainText('2/2 người rảnh');
      await expect(page.getByText('Còn thiếu giờ rảnh của', { exact: false })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await expect(owner.getByLabel('Bắt đầu 1')).toHaveValue('19:00');
    await expect(member.getByLabel('Bắt đầu 1')).toHaveValue('20:00');

    await save(member, groupId, '21:00', '22:00');
    for (const page of [owner, member]) {
      await reloadDay(page, groupId);
      const ranking = page.getByRole('list', { name: 'Xếp hạng giờ rảnh' });
      await expect(ranking.getByText('20:00–21:00', { exact: true })).toHaveCount(0);
      await expect(ranking.getByText('2/2 người rảnh')).toHaveCount(0);
      await expect(ranking.getByText('Chỉ một số thành viên rảnh')).toHaveCount(2);
      await expect(page.getByText('Không có khung giờ tương lai tất cả thành viên cùng rảnh.')).toBeVisible();
    }
    await expect(owner.getByLabel('Bắt đầu 1')).toHaveValue('19:00');
    await expect(member.getByLabel('Bắt đầu 1')).toHaveValue('21:00');

    // Kiểm tra Dark Mode + Responsive + validation lỗi + ngày quá khứ trên Desktop/Tablet/Mobile
    await owner.evaluate(() => localStorage.setItem('groupsync-theme', 'dark'));
    await reloadDay(owner, groupId);
    await expect(owner.locator('html')).toHaveClass(/\bdark\b/);
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await owner.getByLabel('Bắt đầu 1').fill('20:00');
    await owner.getByLabel('Kết thúc 1').fill('19:00');
    await owner.getByRole('button', { name: 'Lưu giờ rảnh' }).click();
    await expect(owner.getByText(/Giờ kết thúc phải sau giờ bắt đầu/i).first()).toBeVisible();
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // VAL-019: chọn ngày quá khứ chỉ cho xem lịch sử, ẩn nút Lưu giờ rảnh
    await owner.getByLabel('Ngày xem giờ rảnh').fill('2025-01-10');
    await expect(owner.getByText(/chỉ có thể xem lại lịch sử giờ rảnh/i)).toBeVisible();
    await expect(owner.getByRole('button', { name: 'Lưu giờ rảnh' })).toHaveCount(0);
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await memberContext.close();
    await request.delete(`${api}/groups/${groupId}`, { headers: a.headers });
  }
});
