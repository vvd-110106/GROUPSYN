import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';

test.skip(process.env.GROUPSYNC_BUDGET_E2E !== '1', 'Cần frontend, Spring Boot và MySQL local.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

function responseFor(page: Page, path: string, method: string) {
  return page.waitForResponse((response) => response.url() === `${api}${path}` && response.request().method() === method);
}

test('sửa khoản chi trên web, kiểm tra phần dư, giá thiếu và cảnh báo qua MySQL', async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: 'light' });
  const email = `budget-${randomUUID()}@example.test`;
  const password = `Test-${randomUUID()}`;
  const signup = await request.post(`${api}/auth/register`, { data: { email, password, fullName: 'Kiểm thử ngân sách' } });
  expect(signup.status()).toBe(201);
  const headers = { Authorization: `Bearer ${(await signup.json()).data.accessToken}` };
  const plan = await request.post(`${api}/itineraries`, { headers, data: { title: 'Ngân sách kiểm thử', planDate: '2027-02-19' } });
  expect(plan.status()).toBe(201);
  const id = (await plan.json()).data.id;
  const path = `/itineraries/${id}/budget`;

  async function addExpense(title: string, estimate?: string, repeat = false) {
    await page.getByRole('button', { name: 'Thêm khoản chi', exact: true }).click();
    const box = page.getByRole('dialog', { name: 'Thêm khoản chi mới' });
    await box.locator('#budget-expense-title').fill(title);
    if (estimate !== undefined) await box.locator('#budget-estimated').fill(estimate);
    const saved = responseFor(page, `${path}/items`, 'POST');
    if (repeat) {
      await box.locator('form').evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
    } else {
      await box.getByRole('button', { name: 'Thêm khoản chi', exact: true }).click();
    }
    const result = await saved;
    expect(result.status()).toBe(201);
    expect(result.headers()['x-trace-id']).toBeTruthy();
    await expect(box).toBeHidden();
    return (await result.json()).data;
  }

  try {
    let posts = 0;
    page.on('request', (entry) => {
      if (entry.method() === 'POST' && entry.url() === `${api}${path}/items`) posts++;
    });
    await page.goto('/login');
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.goto(`/app/itineraries/${id}`);
    await page.getByRole('tab', { name: 'Ngân sách', exact: true }).click();
    await expect(page.getByText('Chưa có khoản chi.')).toBeVisible();
    await expect(page.getByText(/Hạn mức bằng 0/)).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Thiết lập ngân sách' }).click();
    const settings = page.getByRole('dialog', { name: 'Thiết lập ngân sách' });
    await settings.locator('#budget-limit').fill('-1');
    await settings.locator('#budget-participants').fill('0');
    await settings.getByRole('button', { name: 'Lưu thiết lập' }).click();
    await expect(settings.getByText(/Nhập số nguyên/)).toBeVisible();
    await expect(settings.getByText(/Nhập số người/)).toBeVisible();
    await settings.locator('#budget-limit').fill('100000');
    await settings.locator('#budget-participants').fill('3');
    const configured = responseFor(page, path, 'PUT');
    await settings.getByRole('button', { name: 'Lưu thiết lập' }).click();
    expect((await configured).status()).toBe(200);
    await expect(settings).toBeHidden();

    const exact = await addExpense('Cà phê', '100000', true);
    expect(exact).toMatchObject({ totalEstimated: 100000, overBudget: false, perPersonEstimated: 33333, remainderVnd: 1 });
    await expect(page.getByText(/1 người góp 33\.334/)).toBeVisible();
    await expect(page.getByText('Dự kiến dùng 100% hạn mức')).toBeVisible();
    expect(posts).toBe(1);
    if (page.viewportSize()?.width === 390) {
      const toast = page.getByText('Đã thêm khoản chi.', { exact: true });
      await expect(toast).toBeVisible();
      expect((await toast.boundingBox())?.y).toBeLessThan(200);
    }
    await expect(page.getByText(/đang vượt hạn mức ngân sách/)).toHaveCount(0);

    await addExpense('Vé chưa báo giá');
    const zero = await addExpense('Giữ xe miễn phí', '0');
    expect(zero.items).toHaveLength(3);
    expect(zero.missingEstimateCount).toBe(1);
    await expect(page.getByRole('region', { name: 'Vé chưa báo giá' }).getByText('Chưa có giá')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Giữ xe miễn phí' }).getByText(/Dự kiến 0/)).toBeVisible();

    await page.getByRole('region', { name: 'Cà phê', exact: true }).getByRole('button', { name: 'Sửa khoản chi' }).click();
    const edit = page.getByRole('dialog', { name: 'Sửa khoản chi' });
    await edit.locator('#budget-actual').fill('-1');
    await edit.getByRole('button', { name: 'Lưu khoản chi' }).click();
    await expect(edit.getByText(/Nhập số nguyên/)).toBeVisible();
    await edit.locator('#budget-estimated').fill('120002');
    await edit.locator('#budget-actual').fill('105000');
    const updated = responseFor(page, `${path}/items/${exact.items[0].id}`, 'PUT');
    await edit.getByRole('button', { name: 'Lưu khoản chi' }).click();
    expect((await updated).status()).toBe(200);
    await expect(page.getByText(/đang vượt hạn mức ngân sách/)).toBeVisible();
    await expect(page.getByText(/Tổng chi tiêu thực tế đã vượt hạn mức ngân sách 5\.000/)).toBeVisible();
    await expect(page.getByText(/2 người góp 40\.001/)).toBeVisible();
    await expect(page.getByText('Dự kiến dùng 120% hạn mức')).toBeVisible();
    await expect(page.getByText(/đang vượt hạn mức ngân sách 20\.002/)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Mức sử dụng ngân sách' })).toHaveAttribute('aria-valuenow', '100');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.evaluate(() => localStorage.setItem('groupsync-theme', 'dark'));
    const reading = responseFor(page, path, 'GET');
    await page.reload();
    await page.getByRole('tab', { name: 'Ngân sách', exact: true }).click();
    const reloaded = await reading;
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(reloaded.status()).toBe(200);
    expect(reloaded.headers()['x-trace-id']).toBeTruthy();
    expect((await reloaded.json()).data).toMatchObject({ totalEstimated: 120002, totalActual: 105000, overBudget: true, remainderVnd: 2 });
    await expect(page.getByRole('region', { name: 'Cà phê', exact: true }).getByText(/Thực chi 105\.000/)).toBeVisible();
    await page.getByRole('button', { name: 'Thêm khoản chi', exact: true }).click();
    const retry = page.getByRole('dialog', { name: 'Thêm khoản chi mới' });
    const longTitle = 'V'.repeat(200);
    await retry.locator('#budget-expense-title').fill(longTitle);
    await retry.locator('#budget-estimated').fill('9007199254740991');
    const rejected = responseFor(page, `${path}/items`, 'POST');
    await retry.getByRole('button', { name: 'Thêm khoản chi' }).click();
    expect((await rejected).status()).toBe(400);
    await expect(retry.getByText(/vượt phạm vi VND/)).toBeVisible();
    await expect(retry.locator('#budget-expense-title')).toHaveValue(longTitle);
    await retry.locator('#budget-estimated').fill('20000');
    await retry.getByRole('button', { name: 'Thêm khoản chi' }).click();
    await expect(retry).toBeHidden();
    await expect(page.getByRole('region', { name: longTitle })).toBeVisible();
    const coffee = page.getByRole('region', { name: 'Cà phê', exact: true });
    await coffee.getByRole('button', { name: 'Xóa khoản chi' }).click();
    const confirm = page.getByRole('dialog', { name: /Xóa khoản chi/ });
    await confirm.getByRole('button', { name: 'Hủy' }).click();
    await expect(coffee).toBeVisible();
    await coffee.getByRole('button', { name: 'Xóa khoản chi' }).click();
    const deleting = responseFor(page, `${path}/items/${exact.items[0].id}`, 'DELETE');
    await confirm.getByRole('button', { name: 'Xóa khoản chi' }).click();
    const removed = await deleting;
    expect(removed.status()).toBe(200);
    expect((await removed.json()).data).toMatchObject({ totalEstimated: 20000, remainingVnd: 80000, totalActual: 0 });
    await expect(coffee).toHaveCount(0);
    await expect(page.getByText(/đang vượt hạn mức ngân sách/)).toHaveCount(0);
    await expect(page.getByText('Dự kiến dùng 20% hạn mức')).toBeVisible();
    await expect(page.getByText(/80\.000\s*₫/, { exact: true })).toBeVisible();
    const persisted = await request.get(`${api}${path}`, { headers });
    expect((await persisted.json()).data).toMatchObject({ totalEstimated: 20000, missingEstimateCount: 1, overBudget: false });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await request.delete(`${api}/itineraries/${id}`, { headers });
  }
});
