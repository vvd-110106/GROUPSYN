import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import jsQR from 'jsqr';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const timezoneId = 'Asia/Ho_Chi_Minh';

test.skip(process.env.GROUPSYNC_SHARE_E2E !== '1', 'Cần Vite, Spring Boot và MySQL local.');
test.use({ timezoneId, trace: 'off', screenshot: 'off', video: 'off' });

function waitForApi(page: Page, path: string, method = 'GET') {
  return page.waitForResponse((response) =>
    response.url() === `${api}${path}` && response.request().method() === method,
  );
}

async function createLink(page: Page, permission: 'FREE_BUSY' | 'READ_DETAILS') {
  await page.getByRole('button', { name: 'Tạo liên kết chia sẻ', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Tạo liên kết chia sẻ lịch' });
  await dialog.getByLabel('Quyền hiển thị').selectOption(permission);
  const saved = waitForApi(page, '/shares', 'POST');
  await dialog.getByRole('button', { name: 'Tạo liên kết', exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  expect(response.headers()['x-trace-id']).toBeTruthy();
  await expect(dialog).toBeHidden();
  const { data } = await response.json();
  return data as { id: number; shareUrl: string };
}

async function downloadIcs(page: Page, publicPath: string) {
  const received = waitForApi(page, `${publicPath}/ics`);
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất file .ics' }).click();
  const response = await received;
  expect(response.status()).toBe(200);
  expect(response.headers()['x-trace-id']).toBeTruthy();
  expect(response.headers()['content-type']).toMatch(/^text\/calendar/);
  const download = await started;
  expect(download.suggestedFilename()).toBe('groupsync-shared-calendar.ics');
  const file = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of file) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8').replace(/\r\n /g, '');
}

async function decodeShareQr(page: Page, cardName: string) {
  await page.getByRole('region', { name: cardName }).getByRole('button', { name: 'Mã QR', exact: true }).click({ timeout: 5_000 });
  const dialog = page.getByRole('dialog', { name: 'Mã QR chia sẻ lịch' });
  const image = dialog.getByRole('img', { name: 'Mã QR chia sẻ lịch cá nhân' });
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
  const qr = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    const canvas = document.createElement('canvas');
    canvas.width = element.naturalWidth;
    canvas.height = element.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(element, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return { data: Array.from(pixels.data), width: pixels.width, height: pixels.height };
  });
  const url = jsQR(new Uint8ClampedArray(qr.data), qr.width, qr.height)?.data;
  expect(url).toBeTruthy();
  await dialog.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
  await expect(dialog).toBeHidden();
  return url!;
}

test('chủ lịch chia sẻ theo quyền qua link và QR, khách tải ICS và bị chặn khi link hết hiệu lực', async ({
  page: owner, browser, baseURL, request,
}) => {
  test.setTimeout(75_000);
  const tag = randomUUID().slice(0, 8);
  const email = `calendar-share-${tag}@example.test`;
  const password = `Test-${randomUUID()}`;
  const title = `Cuộc họp riêng ${tag}`;
  const description = `Ghi chú riêng ${tag}`;
  const location = `Phòng riêng ${tag}`;
  const eventDate = new Intl.DateTimeFormat('sv-SE', { timeZone: timezoneId }).format(
    new Date(Date.now() + 86_400_000),
  );
  const icsDate = eventDate.replaceAll('-', '');
  const register = await request.post(`${api}/auth/register`, {
    data: { email, password, fullName: 'Kiểm thử chia sẻ lịch' },
  });
  expect(register.status()).toBe(201);
  const authorization = { Authorization: `Bearer ${(await register.json()).data.accessToken}` };

  const guestContext = await browser.newContext({ baseURL, acceptDownloads: true });
  const guest = await guestContext.newPage();
  const shareIds: number[] = [];
  let eventId: number | undefined;

  try {
    await owner.goto('/login');
    await owner.locator('#login-email').fill(email);
    await owner.locator('#login-password').fill(password);
    await owner.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(owner).toHaveURL(/\/app\/dashboard$/);

    await owner.goto('/app/calendar');
    await owner.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    const eventForm = owner.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await eventForm.getByPlaceholder('Ví dụ: Đi học hoặc Họp nhóm tại Hà Đông').fill(title);
    await eventForm.locator('#event-start-date').fill(eventDate);
    await eventForm.locator('#event-start-time').fill('19:00');
    await eventForm.locator('#event-end-time').fill('19:30');
    await eventForm.getByPlaceholder('Nhập hoặc chọn địa điểm gợi ý', { exact: false }).fill(location);
    await eventForm.getByPlaceholder('Nội dung cần chuẩn bị...').fill(description);
    const saved = waitForApi(owner, '/events', 'POST');
    await eventForm.getByRole('button', { name: 'Lưu sự kiện' }).click();
    const eventResponse = await saved;
    expect(eventResponse.status()).toBe(201);
    expect(eventResponse.headers()['x-trace-id']).toBeTruthy();
    const { data: createdEvent } = await eventResponse.json();
    eventId = createdEvent.id;
    expect(createdEvent.startTimeUtc).toBe(`${eventDate}T12:00:00Z`);
    expect(createdEvent.endTimeUtc).toBe(`${eventDate}T12:30:00Z`);

    await owner.goto('/app/calendar/share');
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
    // Kiểm tra VAL-018 & VAL-029: chặn ngày hết hạn quá khứ ngay trên form và focus ô ngày
    await owner.getByRole('button', { name: 'Tạo liên kết chia sẻ', exact: true }).first().click();
    const shareDialog = owner.getByRole('dialog', { name: 'Tạo liên kết chia sẻ lịch' });
    await shareDialog.locator('#calendar-share-expiry').fill('2020-01-01');
    await shareDialog.getByRole('button', { name: 'Tạo liên kết', exact: true }).click();
    await expect(shareDialog.getByText('Thời hạn liên kết phải sau thời điểm hiện tại.')).toBeVisible();
    await expect(shareDialog.locator('#calendar-share-expiry')).toBeFocused();
    await shareDialog.getByRole('button', { name: 'Hủy', exact: true }).click();
    await owner
      .getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })
      .getByRole('button', { name: 'Bỏ thay đổi', exact: true })
      .click();
    await expect(shareDialog).toBeHidden();

    const busy = await createLink(owner, 'FREE_BUSY');
    shareIds.push(busy.id);
    const details = await createLink(owner, 'READ_DETAILS');
    shareIds.push(details.id);

    await owner.reload();
    const busyCard = owner.getByRole('region', { name: 'Liên kết Rảnh / Bận' });
    await expect(busyCard.getByRole('link', { name: 'Mở xem' })).toHaveAttribute('href', busy.shareUrl);
    await expect(owner.getByRole('region', { name: 'Liên kết xem chi tiết' })
      .getByRole('link', { name: 'Mở xem' })).toHaveAttribute('href', details.shareUrl);
    await owner.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await busyCard.getByRole('button', { name: 'Sao chép' }).click();
    await expect.poll(() => owner.evaluate(() => navigator.clipboard.readText()))
      .toBe(new URL(busy.shareUrl, baseURL).href);

    const busyQr = await decodeShareQr(owner, 'Liên kết Rảnh / Bận');
    const detailsQr = await decodeShareQr(owner, 'Liên kết xem chi tiết');
    expect(busyQr).toBe(new URL(busy.shareUrl, baseURL).href);
    expect(detailsQr).toBe(new URL(details.shareUrl, baseURL).href);
    expect(detailsQr).not.toBe(busyQr);

    const busyApi = `/public/shares/${busy.shareUrl.split('/').at(-1)}`;
    const busyLoaded = waitForApi(guest, busyApi);
    await guest.goto(busyQr);
    const busyResponse = await busyLoaded;
    expect(busyResponse.status()).toBe(200);
    expect(busyResponse.headers()['x-trace-id']).toBeTruthy();
    expect(await busyResponse.request().headerValue('authorization')).toBeNull();
    const busyPayload = await busyResponse.text();
    for (const privateText of [title, location, description]) {
      expect(busyPayload).not.toContain(privateText);
      await expect(guest.getByText(privateText, { exact: true })).toHaveCount(0);
    }
    await expect(guest.getByRole('heading', { name: 'Khung giờ bận' })).toBeVisible();
    const busyIcs = await downloadIcs(guest, busyApi);
    expect(busyIcs).toContain('SUMMARY:Bận');
    expect(busyIcs).toContain(`DTSTART:${icsDate}T120000Z\r\n`);
    expect(busyIcs).toContain(`DTEND:${icsDate}T123000Z\r\n`);
    for (const privateText of [title, location, description, 'LOCATION:', 'DESCRIPTION:']) {
      expect(busyIcs).not.toContain(privateText);
    }

    const detailApi = `/public/shares/${details.shareUrl.split('/').at(-1)}`;
    const detailsLoaded = waitForApi(guest, detailApi);
    await guest.goto(detailsQr);
    const detailsResponse = await detailsLoaded;
    expect(detailsResponse.status()).toBe(200);
    expect(detailsResponse.headers()['x-trace-id']).toBeTruthy();
    expect(await detailsResponse.request().headerValue('authorization')).toBeNull();
    await expect(guest.getByRole('heading', { name: title })).toBeVisible();
    await expect(guest.getByText(location, { exact: true })).toBeVisible();
    await expect(guest.getByText(description, { exact: true })).toBeVisible();
    const detailsIcs = await downloadIcs(guest, detailApi);
    expect(detailsIcs).toContain(`SUMMARY:${title}`);
    expect(detailsIcs).toContain(`LOCATION:${location}`);
    expect(detailsIcs).toContain(`DESCRIPTION:${description}`);
    expect(detailsIcs.match(/^DT(?:START|END):.+$/gm)).toEqual(busyIcs.match(/^DT(?:START|END):.+$/gm));

    await busyCard.getByRole('button', { name: 'Thu hồi', exact: true }).click();
    const revoked = waitForApi(owner, `/shares/${busy.id}`, 'DELETE');
    await owner.getByRole('dialog').getByRole('button', { name: 'Thu hồi ngay' }).click();
    expect((await revoked).status()).toBe(200);
    await expect(busyCard).toHaveCount(0);
    await guest.goto(busyQr);
    await expect(guest.getByText('Liên kết chia sẻ lịch đã bị thu hồi.', { exact: true })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Xuất file .ics' })).toHaveCount(0);
    expect((await guest.request.get(`${api}${busyApi}/ics`)).status()).toBe(410);

    const expiring = await owner.request.post(`${api}/shares`, {
      headers: authorization,
      data: { permission: 'READ_DETAILS', expiresAt: new Date(Date.now() + 7000).toISOString() },
    });
    expect(expiring.status()).toBe(201);
    const { data: expires } = await expiring.json();
    shareIds.push(expires.id);
    const expiredApi = `/public/shares/${expires.shareUrl.split('/').at(-1)}`;
    await guest.goto(expires.shareUrl);
    await expect(guest.getByRole('heading', { name: title })).toBeVisible();
    await expect.poll(async () => (await guest.request.get(`${api}${expiredApi}`)).status(), {
      timeout: 15000,
    }).toBe(410);
    await guest.reload();
    await expect(guest.getByText('Liên kết chia sẻ lịch đã hết hạn.', { exact: true })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Xuất file .ics' })).toHaveCount(0);
    expect((await guest.request.get(`${api}${expiredApi}/ics`)).status()).toBe(410);
  } finally {
    await guestContext.close();
    for (const id of shareIds) await request.delete(`${api}/shares/${id}`, { headers: authorization });
    if (eventId) await request.delete(`${api}/events/${eventId}`, { headers: authorization });
  }
});
