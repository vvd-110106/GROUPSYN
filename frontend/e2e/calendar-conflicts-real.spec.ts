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

async function openEventForm(page: Page, title: string, date: string, start: string, end: string) {
  await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
  const form = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
  await form.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill(title);
  await form.locator('#event-start-date').fill(date);
  await form.locator('#event-start-time').fill(start);
  await form.locator('#event-end-time').fill(end);
  return form;
}

function utc(date: string, time: string) {
  return new Date(`${date}T${time}:00+07:00`).toISOString().replace('.000Z', 'Z');
}

for (const scenario of [
  { busyStart: '19:00', busyEnd: '19:30', desiredEnd: '19:30', suggestedEnd: '20:00', overnight: false },
  { busyStart: '23:00', busyEnd: '23:45', desiredEnd: '23:30', suggestedEnd: '00:15', overnight: true },
]) {
  test(`gợi ý giờ trống đủ 30 phút và lưu lại ${scenario.overnight ? 'qua nửa đêm' : 'trong ngày'}`, async ({ page, request }) => {
    test.setTimeout(75_000);
    const email = `conflict-${randomUUID()}@example.test`;
    const password = `Test-${randomUUID()}`;
    const register = await request.post(`${api}/auth/register`, {
      data: { email, password, fullName: 'Kiểm thử lịch trùng' },
    });
    expect(register.status()).toBe(201);
    const headers = { Authorization: `Bearer ${(await register.json()).data.accessToken}` };
    const dateInVietnam = new Intl.DateTimeFormat('sv-SE', { timeZone: timezoneId });
    const date = dateInVietnam.format(new Date(Date.now() + 86_400_000));
    const tomorrow = dateInVietnam.format(new Date(Date.now() + 2 * 86_400_000));
    const endDate = scenario.overnight ? tomorrow : date;
    const title = `Lịch mới ${randomUUID().slice(0, 8)}`;

    try {
      await page.goto('/login');
      await page.locator('#login-email').fill(email);
      await page.locator('#login-password').fill(password);
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page).toHaveURL(/\/app\/dashboard$/);
      await page.goto('/app/calendar');

      const busyForm = await openEventForm(page, 'Sự kiện đã có', date, scenario.busyStart, scenario.busyEnd);
      const busySaved = waitForApi(page, '/events', 'POST');
      await busyForm.getByRole('button', { name: 'Lưu sự kiện' }).click();
      const busyResponse = await busySaved;
      assertBackend(busyResponse, 201);
      const busy = (await busyResponse.json()).data;
      await expect(busyForm).toBeHidden();

      const form = await openEventForm(page, title, date, scenario.busyStart, scenario.desiredEnd);
      const overlap = waitForApi(page, '/events/check-conflicts', 'POST');
      await form.getByRole('button', { name: 'Lưu sự kiện' }).click();
      const conflictResponse = await overlap;
      assertBackend(conflictResponse, 200);
      const { data: conflict } = await conflictResponse.json();
      expect(conflict.conflicts.map((event: { id: number }) => event.id)).toEqual([busy.id]);
      expect(conflict.suggestedSlots).toHaveLength(2);
      for (const slot of conflict.suggestedSlots) {
        expect(Date.parse(slot.endTimeUtc) - Date.parse(slot.startTimeUtc)).toBe(30 * 60_000);
        expect(Date.parse(slot.startTimeUtc)).toBeGreaterThanOrEqual(Date.parse(busy.endTimeUtc));
      }
      const expected = { startTimeUtc: utc(date, scenario.busyEnd), endTimeUtc: utc(endDate, scenario.suggestedEnd) };
      expect(conflict.suggestedSlots[0]).toEqual(expected);
      const dialog = page.getByRole('dialog', { name: 'Sự kiện bị trùng giờ' });
      await expect(dialog.getByText('Sự kiện đã có', { exact: false })).toBeVisible();
      await dialog.getByRole('button', { name: /^Dời sang/ }).first().click();
      await expect(form.locator('#event-start-time')).toHaveValue(scenario.busyEnd);
      await expect(form.locator('#event-end-time')).toHaveValue(scenario.suggestedEnd);
      await expect(form.locator('#event-end-date')).toHaveValue(endDate);

      const rechecked = waitForApi(page, '/events/check-conflicts', 'POST');
      const saved = waitForApi(page, '/events', 'POST');
      await form.getByRole('button', { name: 'Lưu sự kiện' }).click();
      const checkResponse = await rechecked;
      assertBackend(checkResponse, 200);
      expect((await checkResponse.json()).data.hasConflict).toBe(false);
      const savedResponse = await saved;
      assertBackend(savedResponse, 201);
      const savedEvent = (await savedResponse.json()).data;
      expect(savedEvent).toMatchObject(expected);

      // Sau khi lưu, tải lại trang rồi chuyển sang đúng ngày mai ở chế độ Ngày và bắt đúng phản hồi API của ngày mai trên mọi viewport.
      const reloaded = page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
        .then(() => waitForApi(page, '/events', 'GET'));
      await page.reload();
      assertBackend(await reloaded, 200);
      await page.getByRole('button', { name: 'Ngày', exact: true }).click();
      const expectedStartMs = Date.parse(expected.startTimeUtc);
      const tomorrowLoaded = page.waitForResponse((response) => {
        if (response.url().split('?')[0] !== `${api}/events` || response.request().method() !== 'GET') return false;
        const q = new URL(response.url()).searchParams;
        const fromMs = Date.parse(q.get('from') ?? '');
        const toMs = Date.parse(q.get('to') ?? '');
        return toMs - fromMs === 86_400_000 && fromMs <= expectedStartMs && toMs > expectedStartMs;
      });
      await page.getByRole('button', { name: 'Khoảng thời gian sau', exact: true }).click();
      const calendarResponse = await tomorrowLoaded;
      assertBackend(calendarResponse, 200);
      const events = (await calendarResponse.json()).data;
      expect(events.filter((event: { title: string }) => event.title === title)).toEqual([
        expect.objectContaining(expected),
      ]);
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();

      if (!scenario.overnight) {
        await page.getByText(title, { exact: true }).first().click();
        await page.getByRole('dialog', { name: title }).getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
        const edit = page.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
        await edit.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill(`${title} đã sửa`);
        const editingCheck = waitForApi(page, '/events/check-conflicts', 'POST');
        const updated = waitForApi(page, `/events/${savedEvent.id}`, 'PUT');
        await edit.getByRole('button', { name: 'Cập nhật sự kiện' }).click();
        const result = await editingCheck;
        assertBackend(result, 200);
        expect(result.request().postDataJSON().excludeEventId).toBe(savedEvent.id);
        expect((await result.json()).data.hasConflict).toBe(false);
        const updatedResponse = await updated;
        assertBackend(updatedResponse, 200);
        expect((await updatedResponse.json()).data).toMatchObject(expected);
      } else {
        const dayAfterTomorrow = dateInVietnam.format(new Date(Date.now() + 3 * 86_400_000));
        const blocker = await request.post(`${api}/events`, {
          headers,
          data: { title: 'Lịch kín hai ngày', startTimeUtc: utc(date, '23:00'), endTimeUtc: utc(dayAfterTomorrow, '23:00') },
        });
        expect(blocker.status()).toBe(201);
        const extra = await openEventForm(page, 'Không còn giờ trống', date, '23:00', '23:30');
        const noSpace = waitForApi(page, '/events/check-conflicts', 'POST');
        await extra.getByRole('button', { name: 'Lưu sự kiện' }).click();
        const result = await noSpace;
        assertBackend(result, 200);
        expect((await result.json()).data.suggestedSlots).toEqual([]);
        const warning = page.getByRole('dialog', { name: 'Sự kiện bị trùng giờ' });
        await expect(warning.getByText('Không tìm thấy khung giờ trống đủ thời lượng trong 24 giờ tới.')).toBeVisible();
      }
    } finally {
      const response = await request.get(`${api}/events`, { headers });
      const { data } = await response.json();
      for (const event of data ?? []) await request.delete(`${api}/events/${event.id}`, { headers });
    }
  });
}

test('đổi ngày, tuần, tháng, mất mạng, sửa và xác nhận xóa sự kiện', async ({ page, request }) => {
  test.setTimeout(105_000);
  const email = `calendar-${randomUUID()}@example.test`;
  const password = randomUUID();
  const register = await request.post(`${api}/auth/register`, {
    data: { email, password, fullName: 'Kiểm thử chế độ lịch' },
  });
  expect(register.status()).toBe(201);
  const headers = { Authorization: `Bearer ${(await register.json()).data.accessToken}` };
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let offline = true;
  const ranges = new Set<number>();
  await page.route(`${api}/events?*`, async (route) => {
    if (offline) {
      await gate;
      return route.abort('internetdisconnected');
    }
    const query = new URL(route.request().url()).searchParams;
    ranges.add((Date.parse(query.get('to')!) - Date.parse(query.get('from')!)) / 86_400_000);
    await route.continue();
  });
  await page.goto('/app/calendar', { waitUntil: 'domcontentloaded' });
  try {
    await expect(page.getByRole('status', { name: 'Đang tải lịch cá nhân' })).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText('Không thể tải lịch cá nhân.')).toBeVisible({ timeout: 15_000 });
  offline = false;
  const retried = waitForApi(page, '/events', 'GET');
  await page.getByRole('button', { name: 'Thử lại' }).click();
  assertBackend(await retried, 200);
  const choose = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await choose('Ngày');
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: timezoneId }).format(new Date(Date.now() + 86_400_000));
  const title = `CRUD-${randomUUID().slice(0, 6)}`;
  const form = await openEventForm(page, title, date, '13:30', '14:00');
  const created = waitForApi(page, '/events', 'POST');
  await form.getByRole('button', { name: 'Lưu sự kiện' }).click();
  const response = await created;
  assertBackend(response, 201);
  const id = (await response.json()).data.id;
  const event = page.getByText(new RegExp(`${title}$`)).first();
  await expect(event).toBeVisible();

  for (const view of ['Ngày', 'Tuần', 'Tháng']) {
    await choose(view);
    await expect(event).toBeVisible();
    const avoidOverlappingWeek = view === 'Tháng' && Number(date.slice(-2)) > 15;
    const adjacent = waitForApi(page, '/events', 'GET');
    await choose(avoidOverlappingWeek ? 'Khoảng thời gian trước' : 'Khoảng thời gian sau');
    const result = await adjacent;
    assertBackend(result, 200);
    expect((await result.json()).data).toHaveLength(0);
    await expect(event).toHaveCount(0);
    await choose(avoidOverlappingWeek ? 'Khoảng thời gian sau' : 'Khoảng thời gian trước');
    await expect(event).toBeVisible();
  }
  expect(ranges.has(1) && ranges.has(7) && [...ranges].some((days) => days >= 28)).toBe(true);
  await page.reload();
  await choose('Ngày');
  await choose('Khoảng thời gian sau');
  await expect(event).toBeVisible();
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  await event.click();
  await page.getByRole('dialog', { name: title }).getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Chỉnh sửa sự kiện & thời gian di chuyển' });
  const updatedTitle = title + '-edit';
  await edit.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill(updatedTitle);
  const updated = waitForApi(page, `/events/${id}`, 'PUT');
  await edit.getByRole('button', { name: 'Cập nhật sự kiện' }).click();
  assertBackend(await updated, 200);
  await page.reload();
  await choose('Ngày');
  await choose('Khoảng thời gian sau');
  const updatedEvent = page.getByText(updatedTitle, { exact: true }).first();
  await updatedEvent.click();
  const detail = page.getByRole('dialog', { name: updatedTitle });
  await detail.getByRole('button', { name: 'Xóa', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: /Xóa sự kiện/ });
  await confirm.getByRole('button', { name: 'Hủy' }).click();
  await expect(confirm).toHaveCount(0);
  const existing = await request.get(`${api}/events/${id}`, { headers });
  expect(existing.status()).toBe(200);
  expect((await existing.json()).data.title).toBe(updatedTitle);
  await detail.getByRole('button', { name: 'Xóa', exact: true }).click();
  const removed = waitForApi(page, `/events/${id}`, 'DELETE');
  await confirm.getByRole('button', { name: 'Xóa sự kiện' }).click();
  expect((await removed).ok()).toBe(true);
  await expect(updatedEvent).toHaveCount(0);
  await page.reload();
  await choose('Ngày');
  await choose('Khoảng thời gian sau');
  await expect(updatedEvent).toHaveCount(0);
  expect((await request.get(`${api}/events/${id}`, { headers })).status()).toBe(404);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
