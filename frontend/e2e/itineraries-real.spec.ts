import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { ItineraryDto } from '../src/types/itinerary';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const day = '2027-02-12';

test.skip(process.env.GROUPSYNC_ITINERARY_E2E !== '1', 'Cần backend local ở chế độ AI mô phỏng và danh mục mẫu.');
test.use({ timezoneId: 'UTC', trace: 'off', screenshot: 'off', video: 'off' });

function waitForApi(page: Page, path: string, method = 'GET') {
  return page.waitForResponse((response) => response.url() === `${api}${path}` && response.request().method() === method);
}

function assertApi(response: Awaited<ReturnType<typeof waitForApi>>, status = 200) {
  expect(response.status()).toBe(status);
  expect(response.headers()['x-trace-id']).toBeTruthy();
}

test('tạo lịch trình bằng AI mock, thêm quán cà phê, sửa giờ và xác nhận trên MySQL', async ({ page, request }) => {
  test.setTimeout(90_000);
  const email = `itinerary-${randomUUID()}@example.test`;
  const password = `Test-${randomUUID()}`;
  const account = await request.post(`${api}/auth/register`, { data: { email, password, fullName: 'Kiểm thử lịch trình' } });
  expect(account.status()).toBe(201);
  const headers = { Authorization: `Bearer ${(await account.json()).data.accessToken}` };
  const title = `Lịch trình thử ${randomUUID().slice(0, 8)}`;
  const other = await request.post(`${api}/itineraries`, { headers, data: { title: 'Lịch trình khác', planDate: day } });
  expect(other.status()).toBe(201);
  const otherId = (await other.json()).data.id;
  let id: number | undefined;

  try {
    await page.goto('/login');
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.goto('/app/itineraries/new');
    await page.getByPlaceholder('Ví dụ: Dạo phố & cà phê cuối tuần cùng nhóm').fill(title);
    // VAL-025: chặn ngày quá khứ ngay trên giao diện trước khi gọi API
    await page.locator('input[type=date]').fill('2025-01-10');
    await page.getByRole('button', { name: 'Sinh lịch trình AI', exact: true }).click();
    await expect(page.getByText(/Không thể tạo lịch trình cho ngày trong quá khứ/i).first()).toBeVisible();

    await page.locator('input[type=date]').fill(day);
    let attempts = 0;
    page.on('request', (sent) => {
      if (sent.method() === 'POST' && sent.url() === `${api}/itineraries/generate`) attempts++;
    });
    const generating = waitForApi(page, '/itineraries/generate', 'POST');
    await page.getByRole('button', { name: 'Sinh lịch trình AI', exact: true }).dblclick();
    const created = await generating;
    assertApi(created, 201);
    const payload = await created.json();
    id = payload.data.id;
    expect(payload.message).toContain('AI mô phỏng');
    expect(payload.data.items[0].startTimeUtc).toBe(`${day}T02:00:00Z`);
    expect(payload.data.items[0].dataSource).toBe('Danh mục mẫu GROUPSYNC');
    await expect(page).toHaveURL(new RegExp(`/app/itineraries/${id}$`));

    expect(attempts).toBe(1);
    await page.goto('/app/discover?interest=C%C3%A0+ph%C3%AA');
    const cafe = page.getByRole('region', { name: 'Kết quả Khám phá' }).getByRole('region', { name: 'Cà phê Sân Nhỏ (mẫu)', exact: true });
    await cafe.getByRole('button', { name: 'Chi tiết', exact: true }).click();
    const details = page.getByRole('dialog', { name: 'Cà phê Sân Nhỏ (mẫu)', exact: true });
    await details.getByRole('button', { name: 'Thêm vào lịch trình' }).click();
    const chooser = page.getByRole('dialog', { name: 'Thêm “Cà phê Sân Nhỏ (mẫu)” vào lịch trình', exact: true });
    await chooser.getByLabel('Lịch trình đích').selectOption(String(id));
    const adding = waitForApi(page, `/itineraries/${id}/items`, 'POST');
    await chooser.getByRole('button', { name: 'Thêm vào lịch trình', exact: true }).click();
    const appended = await adding;
    assertApi(appended, 201);
    const titleAdded = 'Trải nghiệm tại Cà phê Sân Nhỏ (mẫu)';
    const item = (await appended.json()).data.items.find((row: { title: string }) => row.title === titleAdded);
    expect(item.startTimeUtc).toBe(`${day}T04:00:00Z`);
    expect((await (await request.get(`${api}/itineraries/${otherId}`, { headers })).json()).data.items).toEqual([]);

    const row = page.getByRole('region', { name: titleAdded, exact: true });
    await expect(row.getByText('11:00 – 12:00', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Sửa hoạt động' }).click();
    const edit = page.getByRole('dialog', { name: 'Chỉnh sửa hoạt động' });
    await edit.locator('#edit-activity-start').fill('13:15');
    await edit.locator('#edit-activity-end').fill('14:15');
    const saving = waitForApi(page, `/itineraries/${id}/items/${item.id}`, 'PUT');
    await edit.getByRole('button', { name: 'Lưu hoạt động' }).click();
    assertApi(await saving);
    await expect(row.getByText('13:15 – 14:15', { exact: true })).toBeVisible();

    const reordering = waitForApi(page, `/itineraries/${id}/items/reorder`, 'PUT');
    await row.getByRole('button', { name: 'Lên trên' }).click();
    const newOrder = await reordering;
    assertApi(newOrder);
    expect((await newOrder.json()).data.items[1].id).toBe(item.id);

    await page.getByRole('button', { name: 'Xác nhận lịch trình', exact: true }).click();
    const confirming = waitForApi(page, `/itineraries/${id}`, 'PUT');
    await page.getByRole('dialog', { name: 'Xác nhận lịch trình' }).getByRole('button', { name: 'Xác nhận', exact: true }).click();
    assertApi(await confirming);
    await expect(page.getByText('Đã xác nhận', { exact: true })).toBeVisible();

    await row.getByRole('button', { name: 'Sửa hoạt động' }).click();
    await edit.locator('#edit-activity-start').fill('09:30');
    await edit.locator('#edit-activity-end').fill('10:15');
    const rejecting = waitForApi(page, `/itineraries/${id}/items/${item.id}`, 'PUT');
    await edit.getByRole('button', { name: 'Lưu hoạt động' }).click();
    assertApi(await rejecting, 409);
    await expect(edit.getByText(/trùng giờ với/)).toBeVisible();

    const reloading = waitForApi(page, `/itineraries/${id}`);
    await page.reload();
    const reloaded = await reloading;
    assertApi(reloaded);
    const persisted = (await reloaded.json()).data;
    expect(persisted.status).toBe('CONFIRMED');
    expect(persisted.items[1].id).toBe(item.id);
    expect(persisted.items.find((entry: { id: number }) => entry.id === item.id)).toMatchObject({
      placeName: 'Cà phê Sân Nhỏ (mẫu)', startTimeUtc: `${day}T06:15:00Z`, endTimeUtc: `${day}T07:15:00Z`,
    });
    await expect(row.getByText('13:15 – 14:15', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    if (id) await request.delete(`${api}/itineraries/${id}`, { headers });
    await request.delete(`${api}/itineraries/${otherId}`, { headers });
  }
});

test('khóa mục ở giữa, tạo lại hai mục còn lại và tải lại từ MySQL', async ({ page, request }) => {
  const email = `replan-${randomUUID()}@example.test`;
  const password = `Test-${randomUUID()}`;
  const account = await request.post(`${api}/auth/register`, { data: { email, password, fullName: 'Kiểm thử tạo lại lịch trình' } });
  expect(account.status()).toBe(201);
  const headers = { Authorization: `Bearer ${(await account.json()).data.accessToken}` };
  const created = await request.post(`${api}/itineraries`, {
    headers,
    data: {
      title: `Tạo lại lịch trình ${randomUUID().slice(0, 8)}`,
      destination: 'Hà Nội',
      planDate: day,
      items: [
        { title: 'Hoạt động đầu', startTimeUtc: `${day}T02:00:00Z`, endTimeUtc: `${day}T03:00:00Z`, estimatedCost: 0 },
        { title: 'Hẹn ở thư viện', startTimeUtc: `${day}T03:00:00Z`, endTimeUtc: `${day}T04:00:00Z`,
          placeName: 'Thư viện Hà Nội', address: '47 Bà Triệu', estimatedCost: 0 },
        { title: 'Hoạt động cuối', startTimeUtc: `${day}T04:00:00Z`, endTimeUtc: `${day}T05:00:00Z`, estimatedCost: 0 },
      ],
    },
  });
  expect(created.status()).toBe(201);
  const original: ItineraryDto = (await created.json()).data;
  const path = `/itineraries/${original.id}`;
  const lockPath = `${path}/items/${original.items[1].id}/lock`;

  try {
    await page.goto('/login');
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.goto(`/app${path}`);
    const middle = page.getByRole('region', { name: 'Hẹn ở thư viện', exact: true });
    const edit = page.getByRole('dialog', { name: 'Chỉnh sửa hoạt động' });
    await middle.getByRole('button', { name: 'Sửa hoạt động' }).click();
    await edit.locator('#edit-activity-start').fill('10:15');
    await edit.getByRole('button', { name: 'Hủy', exact: true }).click();
    const discard = page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await expect(edit).toBeHidden();

    const locking = waitForApi(page, lockPath, 'PATCH');
    await middle.getByRole('button', { name: 'Khóa hoạt động', exact: true }).click();
    const lockedResponse = await locking;
    assertApi(lockedResponse);
    const before: ItineraryDto = (await lockedResponse.json()).data;
    expect(before.items[1]).toEqual({ ...original.items[1], locked: true });
    await expect(middle.getByText('Đã khóa', { exact: true })).toBeVisible();
    await expect(middle.getByRole('button', { name: 'Sửa hoạt động' })).toBeDisabled();

    const trigger = page.getByRole('button', { name: 'Tạo lại phần chưa khóa', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Tạo lại hoạt động?' });
    await expect(dialog.getByText(/2 hoạt động chưa khóa/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Giữ lịch trình hiện tại' }).click();
    await expect(dialog).toBeHidden();
    await trigger.click();
    let sendRequest = () => {};
    const requestGate = new Promise<void>((resolve) => { sendRequest = resolve; });
    await page.route(`${api}${path}/regenerate`, async (route) => {
      await requestGate;
      await route.continue();
    }, { times: 1 });
    const regenerating = waitForApi(page, `${path}/regenerate`, 'POST');
    try {
      await dialog.getByRole('button', { name: 'Tạo lại phần chưa khóa', exact: true }).click();
      await expect(page.getByLabel('Đang tạo lại Hoạt động đầu')).toBeVisible();
      await expect(page.getByLabel('Đang tạo lại Hoạt động cuối')).toBeVisible();
      await expect(page.getByLabel('Đang tạo lại Hẹn ở thư viện')).toHaveCount(0);
    } finally {
      sendRequest();
    }
    const regenerated = await regenerating;
    assertApi(regenerated);
    const payload = await regenerated.json();
    const after: ItineraryDto = payload.data;
    expect(payload.message).toContain('AI mô phỏng');
    expect(after.status).toBe(before.status);
    expect(after.items[1]).toEqual(before.items[1]);
    expect(after.items[0].title).not.toBe(before.items[0].title);
    expect(after.items[2].title).not.toBe(before.items[2].title);
    const timeline = [...after.items].sort((left, right) => Date.parse(left.startTimeUtc) - Date.parse(right.startTimeUtc));
    expect(timeline).toHaveLength(3);
    for (const [index, item] of timeline.entries()) {
      expect(Date.parse(item.startTimeUtc)).toBeLessThan(Date.parse(item.endTimeUtc));
      if (index > 0) expect(Date.parse(item.startTimeUtc)).toBeGreaterThanOrEqual(Date.parse(timeline[index - 1].endTimeUtc));
    }
    await expect(dialog).toBeHidden();

    const reloading = waitForApi(page, path);
    await page.reload();
    const reread = await reloading;
    assertApi(reread);
    expect((await reread.json()).data).toEqual(after);
    await expect(page.getByRole('region', { name: after.items[0].title, exact: true })).toBeVisible();
    await expect(middle.getByText('10:00 – 11:00', { exact: true })).toBeVisible();
    await expect(middle.getByText('Thư viện Hà Nội · 47 Bà Triệu', { exact: true })).toBeVisible();
    await expect(middle.getByText('Đã khóa', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const unlocking = waitForApi(page, lockPath, 'PATCH');
    await middle.getByRole('button', { name: 'Mở khóa', exact: true }).click();
    assertApi(await unlocking);
    await expect(middle.getByRole('button', { name: 'Sửa hoạt động' })).toBeEnabled();
    const rereadingUnlock = waitForApi(page, path);
    await page.reload();
    const unlocked = await rereadingUnlock;
    assertApi(unlocked);
    expect((await unlocked.json()).data.items[1]).toEqual({ ...after.items[1], locked: false });
  } finally {
    await request.delete(`${api}${path}`, { headers });
  }
});
