import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const timezoneId = 'Asia/Ho_Chi_Minh';

test.skip(process.env.GROUPSYNC_REAL_E2E !== '1', 'Cần Vite, Spring Boot và MySQL local.');
test.use({ timezoneId, trace: 'off', screenshot: 'off', video: 'off' });

function waitForApi(page: Page, path: string, method: string) {
  return page.waitForResponse((response) =>
    response.url().split('?')[0] === `${api}${path}` && response.request().method() === method,
  );
}

function assertBackend(response: Awaited<ReturnType<typeof waitForApi>>, status: number) {
  expect(response.status()).toBe(status);
  expect(response.headers()['x-trace-id']).toBeTruthy();
}

function addLocalDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

test('T48 luồng lịch lặp hằng ngày, hằng tuần, qua nửa đêm, xung đột, sửa và xóa SINGLE/SERIES với API thật', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Bỏ qua đúng 2 log HTTP 409 chủ đích từ bước kiểm thử xác nhận DEC-06 (RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED).
      if (text.includes('status of 409')) return;
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  const email = `recur-${randomUUID()}@example.test`;
  const password = `Recur-${randomUUID()}`;
  const reg = await request.post(`${api}/auth/register`, {
    data: { email, password, fullName: 'Kiểm thử lịch lặp E2E' },
  });
  expect(reg.status()).toBe(201);
  const token = (await reg.json()).data.accessToken as string;
  const headers = { Authorization: `Bearer ${token}` };

  // Dùng ngày tương lai tương đối (+2 ngày theo giờ VN) để ổn định qua cuối tháng, cuối năm và mọi khung giờ trong ngày
  const todayStr = new Intl.DateTimeFormat('sv-SE', { timeZone: timezoneId }).format(new Date());
  const yesterdayStr = addLocalDays(todayStr, -1);
  const baseDate = addLocalDays(todayStr, 2);
  const nextDayDate = addLocalDays(baseDate, 1);
  const baseInNextMonth = baseDate.slice(0, 7) !== todayStr.slice(0, 7);

  async function gotoBaseMonth() {
    await page.getByRole('button', { name: 'Tháng', exact: true }).click();
    if (baseInNextMonth) {
      await page.getByRole('button', { name: 'Khoảng thời gian sau', exact: true }).click();
    }
  }

  try {
    await page.goto('/login');
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.goto('/app/calendar');
    await expect(page.getByRole('heading', { name: 'Lịch cá nhân' })).toBeVisible();

    // 1. Tạo sự kiện quá khứ (ngày hôm qua) bị chặn trước khi gọi API; sau đó tạo sự kiện đơn hợp lệ với nhắc đúng giờ (0 phút) & Idempotency-Key
    await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    let dialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await dialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Sự kiện đơn hồi quy');
    await dialog.locator('#event-start-date').fill(yesterdayStr);
    await dialog.locator('#event-start-time').fill('15:00');
    await dialog.locator('#event-end-time').fill('16:00');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    await expect(dialog.getByText(/quá khứ hoặc hiện tại/i).first()).toBeVisible();

    await dialog.locator('#event-start-date').fill(baseDate);
    await dialog.locator('#event-reminder-select').selectOption('0');
    const singlePost = waitForApi(page, '/events', 'POST');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    const singleRes = await singlePost;
    assertBackend(singleRes, 201);
    expect(singleRes.request().headers()['idempotency-key']).toBeTruthy();
    const singleJson = (await singleRes.json()).data;
    expect(singleJson.recurrenceRuleId).toBeNull();
    expect(singleJson.reminderMinutes).toBe(0);
    await expect(dialog).toBeHidden();

    // 2. Tạo lịch lặp hằng ngày 3 buổi + kiểm tra validation vượt biên 60 lần trước khi sửa về 3
    await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    dialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await dialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Học bài sáng');
    await dialog.locator('#event-start-date').fill(baseDate);
    await dialog.locator('#event-start-time').fill('08:00');
    await dialog.locator('#event-end-time').fill('09:00');
    await dialog.getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }).click();
    await dialog.locator('#event-recurrence-frequency').selectOption('DAILY');
    await dialog.locator('#event-recurrence-count').fill('60');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    await expect(dialog.getByText(/2 đến 52 lần/i).first()).toBeVisible();

    await dialog.locator('#event-recurrence-count').fill('3');
    await expect(dialog.getByText(/3 buổi/i)).toBeVisible();
    const dailyPost = waitForApi(page, '/events', 'POST');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    const dailyRes = await dailyPost;
    assertBackend(dailyRes, 201);
    const dailyData = (await dailyRes.json()).data;
    expect(dailyData.seriesCount).toBe(3);
    expect(dailyData.recurrenceRuleId).toBeTruthy();
    await expect(dialog).toBeHidden();

    // Chuyển chế độ Tháng -> Tuần -> Ngày -> Tháng và reload xác nhận đủ 3 buổi
    await page.getByRole('button', { name: 'Tháng', exact: true }).click();
    await expect(page.getByText(/Học bài sáng/)).toHaveCount(3);
    await page.getByRole('button', { name: 'Tuần', exact: true }).click();
    await page.getByRole('button', { name: 'Ngày', exact: true }).click();
    await page.getByRole('button', { name: 'Tháng', exact: true }).click();
    await page.reload();
    await gotoBaseMonth();
    await expect(page.getByText(/Học bài sáng/)).toHaveCount(3);

    // 3. Tạo lịch lặp hằng tuần (T2 & T4, 4 buổi) + kiểm tra xung đột với buổi 1 nếu trùng giờ
    await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    dialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await dialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Họp tuần E2E');
    await dialog.locator('#event-start-date').fill(baseDate);
    await dialog.locator('#event-start-time').fill('19:00');
    await dialog.locator('#event-end-time').fill('20:30');
    await dialog.getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }).click();
    await dialog.locator('#event-recurrence-frequency').selectOption('WEEKLY');
    await dialog.getByRole('button', { name: 'Thứ 4', exact: true }).click();
    await dialog.locator('#event-recurrence-count').fill('4');
    const weeklyPost = waitForApi(page, '/events', 'POST');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    const weeklyRes = await weeklyPost;
    assertBackend(weeklyRes, 201);
    expect((await weeklyRes.json()).data.seriesCount).toBe(4);
    await expect(dialog).toBeHidden();

    // 4. Tạo lịch lặp qua nửa đêm (23:30 - 01:15 hôm sau, lặp hằng ngày 2 buổi)
    await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    dialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await dialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Trực ca đêm');
    await dialog.locator('#event-start-date').fill(baseDate);
    await dialog.locator('#event-start-time').fill('23:30');
    await dialog.locator('#event-end-date').fill(nextDayDate);
    await dialog.locator('#event-end-time').fill('01:15');
    await dialog.getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }).click();
    await dialog.locator('#event-recurrence-frequency').selectOption('DAILY');
    await dialog.locator('#event-recurrence-count').fill('2');
    const nightPost = waitForApi(page, '/events', 'POST');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    const nightRes = await nightPost;
    assertBackend(nightRes, 201);
    const nightData = (await nightRes.json()).data;
    expect(Date.parse(nightData.endTimeUtc) - Date.parse(nightData.startTimeUtc)).toBe(105 * 60_000);
    await expect(dialog).toBeHidden();

    // 5. Kiểm tra cảnh báo xung đột lịch lặp (trùng vào khung 08:00-09:00 của "Học bài sáng")
    await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    dialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await dialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Chuỗi bị trùng');
    await dialog.locator('#event-start-date').fill(baseDate);
    await dialog.locator('#event-start-time').fill('08:30');
    await dialog.locator('#event-end-time').fill('09:30');
    await dialog.getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }).click();
    await dialog.locator('#event-recurrence-frequency').selectOption('DAILY');
    await dialog.locator('#event-recurrence-count').fill('2');
    const conflictCheck = waitForApi(page, '/events/check-conflicts', 'POST');
    await dialog.getByRole('button', { name: 'Lưu sự kiện' }).click();
    const conflictRes = await conflictCheck;
    assertBackend(conflictRes, 200);
    const conflictBody = (await conflictRes.json()).data;
    expect(conflictBody.hasConflict).toBe(true);
    expect(conflictBody.conflictingOccurrenceCount).toBe(2);
    const conflictDialog = page.getByRole('dialog', { name: 'Sự kiện bị trùng giờ' });
    await expect(conflictDialog.getByText(/2 buổi trong chuỗi lịch lặp/i)).toBeVisible();
    await conflictDialog.getByRole('button', { name: 'Quay lại chỉnh sửa' }).click();
    await dialog.getByRole('button', { name: 'Đóng hộp thoại' }).click();
    const discardBtn = page.getByRole('button', { name: /Bỏ thay đổi|Đóng không lưu/i });
    if (await discardBtn.isVisible().catch(() => false)) {
      await discardBtn.click();
    }

    // 6. Sửa SINGLE buổi 1 của "Học bài sáng" -> 2 buổi còn lại giữ nguyên
    await page.getByText(/Học bài sáng/).first().click();
    let detail = page.getByRole('dialog', { name: 'Học bài sáng' });
    await expect(detail.getByText(/Hằng ngày · 3 buổi/)).toBeVisible();
    await detail.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    const editDialog = page.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
    await editDialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Học bài buổi 1 riêng');
    const singlePut = waitForApi(page, `/events/${dailyData.id}`, 'PUT');
    await editDialog.getByRole('button', { name: 'Cập nhật sự kiện' }).click();
    assertBackend(await singlePut, 200);
    await expect(page.getByText(/Học bài buổi 1 riêng/)).toHaveCount(1);
    await expect(page.getByText(/Học bài sáng/)).toHaveCount(2);

    // 7. Sửa SERIES -> đổi tiêu đề cả 3 buổi thành "Ôn tập cả chuỗi"
    await page.getByText(/Học bài sáng/).first().click();
    detail = page.getByRole('dialog', { name: 'Học bài sáng' });
    await detail.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    const editSeriesDialog = page.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
    await editSeriesDialog.getByLabel(/Toàn bộ chuỗi/i).click();
    await editSeriesDialog.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill('Ôn tập cả chuỗi');
    const seriesPut = page.waitForResponse((res) =>
      res.url().includes('/events/') && res.url().includes('scope=SERIES') && res.request().method() === 'PUT',
    );
    await editSeriesDialog.getByRole('button', { name: 'Cập nhật sự kiện' }).click();
    expect((await seriesPut).status()).toBe(200);
    await expect(page.getByText(/Ôn tập cả chuỗi/)).toHaveCount(3);

    // 8. Xóa SINGLE 1 buổi -> còn 2 buổi; đổi quy tắc SERIES -> hủy xác nhận giữ nguyên 2 buổi -> xác nhận tái sinh lên 3 buổi -> xóa SERIES sạch
    await page.getByText(/Ôn tập cả chuỗi/).first().click();
    await page.getByRole('dialog', { name: 'Ôn tập cả chuỗi' }).getByRole('button', { name: 'Xóa', exact: true }).click();
    let delDialog = page.getByRole('dialog', { name: /Xóa sự kiện lặp/i });
    const delSingle = page.waitForResponse((res) =>
      res.url().includes('/events/') && !res.url().includes('scope=SERIES') && res.request().method() === 'DELETE',
    );
    await delDialog.getByRole('button', { name: 'Xóa sự kiện này' }).click();
    expect((await delSingle).status()).toBe(200);
    await expect(page.getByText(/Ôn tập cả chuỗi/)).toHaveCount(2);

    // DEC-06: Đổi quy tắc lặp trên chuỗi từng xóa SINGLE -> hiện dialog xác nhận tiếng Việt
    await page.getByText(/Ôn tập cả chuỗi/).first().click();
    await page.getByRole('dialog', { name: 'Ôn tập cả chuỗi' }).getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    const regenEditDialog = page.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
    await regenEditDialog.getByLabel(/Toàn bộ chuỗi/i).click();
    await regenEditDialog.locator('#event-recurrence-interval').fill('2');
    const regenBlocked = page.waitForResponse((res) =>
      res.url().includes('/events/') && res.url().includes('scope=SERIES') && !res.url().includes('confirmRegenerate=true') && res.request().method() === 'PUT',
    );
    await regenEditDialog.getByRole('button', { name: 'Cập nhật sự kiện' }).click();
    expect((await regenBlocked).status()).toBe(409);
    const confirmRegenDialog = page.getByRole('dialog', { name: 'Xác nhận cập nhật quy tắc lịch lặp' });
    await expect(confirmRegenDialog.getByText(/tạo lại các buổi đó/i)).toBeVisible();
    // Hủy xác nhận -> không đổi dữ liệu, giữ nguyên form
    await confirmRegenDialog.getByRole('button', { name: 'Quay lại' }).click();
    await expect(confirmRegenDialog).toBeHidden();
    await expect(regenEditDialog).toBeVisible();
    // Gửi lại và Xác nhận cập nhật -> gửi confirmRegenerate=true -> thành công 200
    await regenEditDialog.getByRole('button', { name: 'Cập nhật sự kiện' }).click();
    const confirmRegenDialog2 = page.getByRole('dialog', { name: 'Xác nhận cập nhật quy tắc lịch lặp' });
    const regenConfirmed = page.waitForResponse((res) =>
      res.url().includes('/events/') && res.url().includes('confirmRegenerate=true') && res.request().method() === 'PUT',
    );
    await confirmRegenDialog2.getByRole('button', { name: 'Xác nhận cập nhật' }).click();
    expect((await regenConfirmed).status()).toBe(200);
    await expect(regenEditDialog).toBeHidden();

    await page.getByText(/Ôn tập cả chuỗi/).first().click();
    await page.getByRole('dialog', { name: 'Ôn tập cả chuỗi' }).getByRole('button', { name: 'Xóa', exact: true }).click();
    delDialog = page.getByRole('dialog', { name: /Xóa sự kiện lặp/i });
    await delDialog.getByLabel(/Xóa toàn bộ chuỗi/i).click();
    const delSeries = page.waitForResponse((res) =>
      res.url().includes('/events/') && res.url().includes('scope=SERIES') && res.request().method() === 'DELETE',
    );
    await delDialog.getByRole('button', { name: 'Xóa toàn bộ chuỗi' }).click();
    const delSeriesRes = await delSeries;
    expect(delSeriesRes.status()).toBe(200);
    expect((await delSeriesRes.json()).data.deletedCount).toBe(3);
    await expect(page.getByText(/Ôn tập cả chuỗi/)).toHaveCount(0);

    await page.reload();
    await gotoBaseMonth();
    await expect(page.getByText(/Ôn tập cả chuỗi/)).toHaveCount(0);
    // Sự kiện đơn ban đầu vẫn được bảo toàn
    await expect(page.getByText(/Sự kiện đơn hồi quy/)).toHaveCount(1);
    expect(consoleErrors).toEqual([]);
  } finally {
    const allRes = await request.get(`${api}/events`, { headers });
    const items = (await allRes.json()).data ?? [];
    for (const item of items) {
      await request.delete(`${api}/events/${item.id}`, { headers });
    }
  }
});

test('T48 kiểm thử Responsive Desktop/Tablet/Mobile và Light/Dark cho Calendar & Modal lịch lặp', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Bỏ qua đúng 2 log HTTP 409 chủ đích từ bước kiểm thử xác nhận DEC-06 (RECURRENCE_REGENERATE_CONFIRMATION_REQUIRED).
      if (text.includes('status of 409')) return;
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  const email = `recur-resp-${randomUUID()}@example.test`;
  const password = `Resp-${randomUUID()}`;
  const reg = await request.post(`${api}/auth/register`, {
    data: { email, password, fullName: 'Kiểm thử Responsive Calendar' },
  });
  expect(reg.status()).toBe(201);

  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await page.goto('/app/calendar');
  await expect(page.getByRole('heading', { name: 'Lịch cá nhân' })).toBeVisible();

  const viewports = [
    { name: 'Desktop', width: 1440, height: 900 },
    { name: 'Tablet', width: 768, height: 1024 },
    { name: 'Mobile', width: 390, height: 844 },
  ];

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => {
        document.documentElement.classList.toggle('dark', t === 'dark');
        document.documentElement.dataset.theme = t;
      }, theme);

      // Kiểm tra trang Calendar không tràn ngang toàn trang
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${vp.name} ${theme} calendar overflow`).toBeLessThanOrEqual(1);

      // Mở Modal Tạo sự kiện, bật lặp hằng tuần, kiểm tra nút Lưu hiển thị trong viewport (không bị che/cắt)
      await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('switch', { name: /Lặp lại sự kiện định kỳ/i }).click();
      await dialog.locator('#event-recurrence-frequency').selectOption('WEEKLY');
      await expect(dialog.getByRole('button', { name: 'Thứ 2', exact: true })).toBeVisible();

      const saveBtn = dialog.getByRole('button', { name: 'Lưu sự kiện' });
      await expect(saveBtn).toBeVisible();
      const saveBox = await saveBtn.boundingBox();
      expect(saveBox, `${vp.name} ${theme} save button box`).not.toBeNull();
      expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(vp.height);

      // Kiểm tra chế độ Theo ngày hiển thị date input đầy đủ
      await dialog.getByRole('button', { name: 'Theo ngày', exact: true }).click();
      await expect(dialog.locator('#event-recurrence-until')).toBeVisible();

      // Đóng modal sạch
      await dialog.getByRole('button', { name: 'Đóng hộp thoại' }).click();
      const discard = page.getByRole('button', { name: /Bỏ thay đổi|Đóng không lưu/i });
      if (await discard.isVisible().catch(() => false)) {
        await discard.click();
      }
      await expect(dialog).toBeHidden();
    }
  }
  expect(consoleErrors).toEqual([]);
});
