import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Response } from '@playwright/test';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';

test.skip(process.env.GROUPSYNC_AI_E2E !== '1', 'Cần frontend và Spring Boot local ở chế độ AI mock.');
test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

function isSearch(response: Response, filters?: { interest: string; maxDistanceKm: number; maxBudgetVnd: number }) {
  if (response.url() !== `${api}/recommendations/search` || response.request().method() !== 'POST') return false;
  if (!filters) return true;
  const sent = response.request().postDataJSON();
  return sent.interest === filters.interest && sent.maxDistanceKm === filters.maxDistanceKm
    && sent.maxBudgetVnd === filters.maxBudgetVnd;
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const results = page.getByRole('region', { name: 'Kết quả Khám phá' });
  await expect(results).toBeVisible();
  expect(await results.evaluate((element) => Array.from(element.children).every((card) =>
    card.getBoundingClientRect().right <= element.getBoundingClientRect().right + 1))).toBe(true);
}

test('lọc Khám phá qua Spring Boot, đổi ngân sách và chọn một địa điểm', async ({ page, request }, info) => {
  test.setTimeout(90_000);
  const email = `recommendations-${randomUUID()}@example.test`;
  const password = `Test-${randomUUID()}`;
  const registered = await request.post(`${api}/auth/register`, {
    data: { email, password, fullName: 'Kiểm thử Khám phá' },
  });
  expect(registered.status()).toBe(201);

  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);

  let releaseInitial: () => void = () => {};
  const allowInitial = new Promise<void>((resolve) => { releaseInitial = resolve; });
  await page.route(`${api}/recommendations/search`, async (route) => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().interest === 'Tất cả') {
      await allowInitial;
    }
    await route.continue();
  });
  const initial = page.waitForResponse((response) => isSearch(response));
  await page.goto('/app/discover');
  await expect(page.getByText('Đang tìm địa điểm phù hợp…', { exact: true })).toBeVisible();
  releaseInitial();
  expect((await initial).headers()['x-trace-id']).toBeTruthy();

  const drawer = page.getByRole('dialog', { name: 'Bộ lọc Khám phá' });
  const compact = (info.project.use.viewport?.width ?? 1440) < 1024;
  if (compact) await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  const controls = compact ? drawer : page;
  const cafe = page.waitForResponse((response) => isSearch(response,
    { interest: 'Cà phê', maxDistanceKm: 5, maxBudgetVnd: 200000 }));
  await controls.getByRole('button', { name: 'Cà phê', exact: true }).click();
  await controls.getByLabel('Khoảng cách tối đa').selectOption('5');
  const original = await cafe;
  expect(original.headers()['x-trace-id']).toBeTruthy();
  const originalBody = await original.json();
  expect(originalBody.data.length).toBeGreaterThan(0);

  const final = page.waitForResponse((response) => isSearch(response,
    { interest: 'Cà phê', maxDistanceKm: 5, maxBudgetVnd: 70000 }));
  await controls.getByLabel('Ngân sách tối đa / người').selectOption('100000');
  await controls.getByLabel('Ngân sách tối đa / người').selectOption('70000');
  const finalResponse = await final;
  expect(finalResponse.status()).toBe(200);
  expect(finalResponse.headers()['x-trace-id']).toBeTruthy();
  const finalBody = await finalResponse.json();
  const first = finalBody.data[0];
  expect(first.aiSource).toBe('MOCK');
  expect(finalBody.data.every((place: { category: string; distanceKm: number; estimatedCostVnd: number | null }) =>
    place.category === 'Cà phê' && place.distanceKm <= 5 && (place.estimatedCostVnd == null || place.estimatedCostVnd <= 70000))).toBe(true);
  if (first.dataSource === 'Danh mục mẫu GROUPSYNC') {
    expect(originalBody.data[0].name).toBe('Cà phê Yên');
    expect(first.name).toBe('Cà phê Sân Nhỏ (mẫu)');
  }
  if (compact) {
    expect(await drawer.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await drawer.getByRole('button', { name: 'Xem kết quả' }).click();
  }
  await expect(page.getByText('Gợi ý từ chế độ mô phỏng', { exact: true })).toBeVisible();
  const results = page.getByRole('region', { name: 'Kết quả Khám phá' });
  await expect(results.getByRole('heading').first()).toHaveText(first.name);
  if (first.dataSource === 'OpenStreetMap') {
    await expect(results.getByRole('link', { name: '© OpenStreetMap contributors' }).first())
      .toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  } else {
    await expect(results.getByText('Nguồn: Danh mục mẫu GROUPSYNC', { exact: true }).first()).toBeVisible();
    if (finalBody.message !== 'OK') await expect(page.getByText(finalBody.message, { exact: true })).toBeVisible();
  }
  await expectNoOverflow(page);
  await results.getByRole('button', { name: 'Chi tiết', exact: true }).first().click();
  const details = page.getByRole('dialog', { name: first.name, exact: true });
  await expect(details).toBeVisible();
  if (first.estimatedCostVnd == null) await expect(details.getByText('Chưa rõ chi phí')).toBeVisible();
  await details.getByRole('button', { name: 'Thêm vào lịch trình' }).click();
  await expect(page.getByRole('dialog', { name: `Thêm “${first.name}” vào lịch trình` })).toBeVisible();

  await page.goto('/app/discover?interest=C%C3%A0+ph%C3%AA&q=khong-co-dia-diem-kiem-thu');
  await expect(page.getByText('Không tìm thấy địa điểm khớp bộ lọc', { exact: true })).toBeVisible();
});

test('Khám phá phân biệt nguồn lỗi, quá hạn, danh sách rỗng và dữ liệu sau thử lại', async ({ page, request }) => {
  test.setTimeout(75_000);
  const email = `source-${randomUUID()}@example.test`;
  const password = randomUUID();
  const signup = await request.post(`${api}/auth/register`, {
    data: { email, password, fullName: 'Kiểm thử nguồn địa điểm' },
  });
  expect(signup.status()).toBe(201);
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);

  let attempt = 0;
  let release: () => void = () => {};
  const stalled = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`${api}/recommendations/search`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    attempt++;
    if (attempt === 1) {
      return route.fulfill({ status: 503, json: {
        success: false, error: { code: 'EXTERNAL_SERVICE_UNAVAILABLE', message: 'Nguồn địa điểm đang gián đoạn.' },
      } });
    }
    if (attempt === 2) {
      await stalled;
      return route.abort('timedout');
    }
    if (attempt === 3) return route.fulfill({ json: { success: true, data: [], message: 'OK' } });
    await route.continue();
  });
  await page.goto('/app/discover');
  await expect(page.getByText('Nguồn địa điểm đang gián đoạn.')).toBeVisible();
  const results = page.getByRole('region', { name: 'Kết quả Khám phá' });
  await expect(results).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Thử lại', exact: true });
  try {
    await retry.click();
    await expect(page.getByText('Đang tìm địa điểm phù hợp…')).toBeVisible();
    await expect(page.getByText('Không thể tải địa điểm')).toBeVisible({ timeout: 21_000 });
    await expect(results).toHaveCount(0);
  } finally {
    release();
  }
  await retry.click();
  await expect(page.getByText('Không tìm thấy địa điểm khớp bộ lọc')).toBeVisible();
  await expect(results).toHaveCount(0);
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  const success = page.waitForResponse((response) => isSearch(response) && response.status() === 200);
  await page.reload();
  const restored = await success;
  expect(restored.headers()['x-trace-id']).toBeTruthy();
  const source = (await restored.json()).data[0].dataSource;
  expect(source).toBe('Danh mục mẫu GROUPSYNC');
  await expect(results.getByText('Nguồn: Danh mục mẫu GROUPSYNC', { exact: true }).first()).toBeVisible();
  await expect(results.getByRole('link', { name: '© OpenStreetMap contributors' })).toHaveCount(0);
  await expectNoOverflow(page);
});
