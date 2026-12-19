import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import jsQR from 'jsqr';

const api = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const timezoneId = 'Asia/Ho_Chi_Minh';

test.skip(process.env.GROUPSYNC_REAL_E2E !== '1', 'Cần Vite, Spring Boot và MySQL local.');
test.use({ timezoneId, trace: 'off', screenshot: 'off', video: 'off' });

async function register(request: APIRequestContext, fullName: string) {
  const email = `poll-${randomUUID()}@example.test`;
  const password = `Test-${randomUUID()}`;
  const response = await request.post(`${api}/auth/register`, { data: { fullName, email, password } });
  expect(response.status()).toBe(201);
  return { email, password, headers: { Authorization: `Bearer ${(await response.json()).data.accessToken}` } };
}

async function login(page: Page, account: Awaited<ReturnType<typeof register>>) {
  await page.goto('/login');
  await page.locator('#login-email').fill(account.email);
  await page.locator('#login-password').fill(account.password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
}

async function createGroup(request: APIRequestContext, headers: Record<string, string>) {
  const created = await request.post(`${api}/groups`, {
    headers, data: { name: `Nhóm bỏ phiếu ${randomUUID().slice(0, 8)}` },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).data.id as number;
}

function waitForApi(page: Page, path: string, method = 'GET') {
  return page.waitForResponse((response) =>
    response.url().split('?')[0] === `${api}${path}` && response.request().method() === method,
  );
}

function assertBackend(response: Awaited<ReturnType<typeof waitForApi>>, status = 200) {
  expect(response.status()).toBe(status);
  expect(response.headers()['x-trace-id']).toBeTruthy();
}

function browserOptions(page: Page, info: TestInfo, baseURL: string | undefined) {
  return { baseURL, timezoneId, viewport: page.viewportSize(), isMobile: info.project.use.isMobile, hasTouch: info.project.use.hasTouch };
}

function timeOptions(date: string) {
  return [{ startTimeUtc: `${date}T19:00:00+07:00`, endTimeUtc: `${date}T19:30:00+07:00` },
    { startTimeUtc: `${date}T20:00:00+07:00`, endTimeUtc: `${date}T20:30:00+07:00` }];
}

function workspaceDate() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: timezoneId }).format(new Date());
}

async function createPoll(page: Page, groupId: number, title: string) {
  const dialog = page.getByRole('dialog', { name: 'Tạo phiên bình chọn' });
  await dialog.getByLabel('Tiêu đề bình chọn').fill(title);
  const saved = waitForApi(page, `/groups/${groupId}/polls`, 'POST');
  await dialog.getByRole('button', { name: 'Tạo bình chọn', exact: true }).click();
  const response = await saved;
  assertBackend(response, 201);
  await expect(dialog).toHaveCount(0);
  const { data } = await response.json();
  return data as { id: number; options: { id: number }[] };
}

test('A và B đổi phiếu, tải lại rồi chốt một sự kiện vào mỗi lịch cá nhân', async ({
  browser, request, page: owner, baseURL,
}, info) => {
  test.setTimeout(90_000);
  const a = await register(request, 'Chủ nhóm A');
  const b = await register(request, 'Thành viên B');
  const groupId = await createGroup(request, a.headers);
  const groupPath = `/app/groups/${groupId}`;
  const memberContext = await browser.newContext(browserOptions(owner, info, baseURL));
  const member = await memberContext.newPage();

  try {
    const invited = await request.post(`${api}/groups/${groupId}/invites`, {
      headers: a.headers,
      data: { inviteType: 'MEMBER_JOIN', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), maxUses: 1 },
    });
    expect(invited.status()).toBe(201);
    const inviteToken = (await invited.json()).data.inviteUrl.split('/').at(-1);
    expect((await request.post(`${api}/public/invites/${inviteToken}/accept`, { headers: b.headers })).status()).toBe(200);

    const date = workspaceDate();
    for (const account of [a, b]) {
      expect((await request.put(`${api}/groups/${groupId}/availability`, {
        headers: account.headers, data: { date, slots: timeOptions(date) },
      })).status()).toBe(200);
    }
    await login(owner, a);
    await login(member, b);
    await owner.goto(`${groupPath}?availabilityDate=${date}`);
    await expect(owner.getByText('Tất cả thành viên cùng rảnh').first()).toBeVisible();
    await owner.getByRole('button', { name: 'Tạo bình chọn từ giờ rảnh chung' }).click();
    await expect(owner.getByLabel('Bắt đầu phương án 1')).toHaveValue(`${date}T19:00`);
    await expect(owner.getByLabel('Bắt đầu phương án 2')).toHaveValue(`${date}T20:00`);
    const title = `Chốt lịch ${randomUUID().slice(0, 8)}`;
    const poll = await createPoll(owner, groupId, title);
    const ownerPoll = owner.getByRole('region', { name: `Phiên bình chọn ${title}` });
    await ownerPoll.getByLabel('Chọn phương án 2').check();
    const aSaved = waitForApi(owner, `/polls/${poll.id}/votes`, 'PUT');
    await ownerPoll.getByRole('button', { name: 'Lưu phiếu' }).click();
    assertBackend(await aSaved);

    await member.goto(`${groupPath}?view=polls`);
    const memberPoll = member.getByRole('region', { name: `Phiên bình chọn ${title}` });
    await expect(memberPoll.getByRole('button', { name: 'Chốt lịch', exact: true })).toHaveCount(0);
    await memberPoll.getByLabel('Chọn phương án 1').check();
    const firstB = waitForApi(member, `/polls/${poll.id}/votes`, 'PUT');
    await memberPoll.getByRole('button', { name: 'Lưu phiếu' }).click();
    const firstResponse = await firstB;
    assertBackend(firstResponse);
    expect((await firstResponse.json()).data.options.map((choice: { voteCount: number }) => choice.voteCount)).toEqual([1, 1]);
    await memberPoll.getByLabel('Chọn phương án 1').uncheck();
    await memberPoll.getByLabel('Chọn phương án 2').check();
    const changedB = waitForApi(member, `/polls/${poll.id}/votes`, 'PUT');
    await memberPoll.getByRole('button', { name: 'Lưu phiếu' }).click();
    assertBackend(await changedB);

    for (const page of [owner, member]) {
      const loaded = waitForApi(page, `/groups/${groupId}/polls`);
      await page.reload();
      const response = await loaded;
      assertBackend(response);
      const { data } = await response.json();
      expect(data[0].options.map((choice: { voteCount: number }) => choice.voteCount)).toEqual([0, 2]);
      const panel = page.getByRole('region', { name: `Phiên bình chọn ${title}` });
      await expect(panel.getByLabel('Chọn phương án 1')).not.toBeChecked();
      await expect(panel.getByLabel('Chọn phương án 2')).toBeChecked();
    }

    const existingTitle = 'Lịch riêng của B trước khi chốt';
    const busy = await request.post(`${api}/events`, {
      headers: b.headers,
      data: { ...timeOptions(date)[1], title: existingTitle, category: 'PERSONAL', timezone: timezoneId },
    });
    expect(busy.status()).toBe(201);
    await ownerPoll.getByRole('button', { name: 'Chốt lịch', exact: true }).click();
    const done = waitForApi(owner, `/polls/${poll.id}/finalize`, 'POST');
    await owner.getByRole('dialog').getByRole('button', { name: 'Chốt lịch cho nhóm' }).click();
    assertBackend(await done);
    await expect(ownerPoll.getByText('Đã chốt lịch')).toBeVisible();
    expect((await request.post(`${api}/polls/${poll.id}/finalize`, { headers: a.headers,
      data: { winningOptionId: poll.options[1].id } })).status()).toBe(200);
    expect((await request.put(`${api}/polls/${poll.id}/votes`, { headers: b.headers,
      data: { optionIds: [poll.options[0].id] } })).status()).toBe(409);

    for (const page of [owner, member]) {
      await page.goto('/app/calendar');
      const loaded = waitForApi(page, '/events');
      await page.reload();
      const response = await loaded;
      assertBackend(response);
      const { data } = await response.json();
      const synced = data.filter((event: { title: string }) => event.title === title);
      expect(synced).toHaveLength(1);
      expect(synced[0].startTimeUtc).toBe(`${date}T13:00:00Z`);
      if (page === member) {
        expect(data).toContainEqual(expect.objectContaining({ title: existingTitle, startTimeUtc: `${date}T13:00:00Z` }));
      }
      await page.getByRole('button', { name: 'Ngày', exact: true }).click();
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    }

    const conflict = await request.post(`${api}/events/check-conflicts`, { headers: b.headers, data: timeOptions(date)[1] });
    expect(conflict.status()).toBe(200);
    const { data: check } = await conflict.json();
    expect(check.conflicts.map((event: { title: string }) => event.title)).toEqual(expect.arrayContaining([title, existingTitle]));
    expect(check.suggestedSlots[0].startTimeUtc).toBe(`${date}T13:30:00Z`);

    await owner.goto(`${groupPath}?availabilityDate=${date}`);
    await expect(owner.getByText('Tất cả thành viên cùng rảnh').first()).toBeVisible();
    await owner.getByRole('button', { name: 'Tạo bình chọn từ giờ rảnh chung' }).click();
    const cancelTitle = `Hủy thử ${randomUUID().slice(0, 8)}`;
    const other = await createPoll(owner, groupId, cancelTitle);
    await owner.getByRole('region', { name: `Phiên bình chọn ${cancelTitle}` }).getByRole('button', { name: 'Hủy bình chọn' }).click();
    const canceled = waitForApi(owner, `/polls/${other.id}/cancel`, 'POST');
    await owner.getByRole('dialog').getByRole('button', { name: 'Hủy phiên' }).click();
    assertBackend(await canceled);
    await expect(owner.getByRole('region', { name: `Phiên bình chọn ${cancelTitle}` }).getByText('Đã hủy', { exact: true })).toBeVisible();
    const events = await request.get(`${api}/events`, { headers: a.headers });
    expect((await events.json()).data.map((event: { title: string }) => event.title)).toEqual([title]);
  } finally {
    await memberContext.close();
    for (const account of [a, b]) {
      const response = await request.get(`${api}/events`, { headers: account.headers });
      const { data } = await response.json();
      for (const event of data ?? []) await request.delete(`${api}/events/${event.id}`, { headers: account.headers });
    }
    await request.delete(`${api}/groups/${groupId}`, { headers: a.headers });
  }
});

test('link và QR mở cùng poll, hai khách trùng tên giữ hai phiếu riêng', async ({
  browser, request, page: owner, baseURL,
}, info) => {
  test.setTimeout(75_000);
  const a = await register(request, 'Chủ nhóm mời khách');
  const groupId = await createGroup(request, a.headers);
  const title = `Bình chọn khách ${randomUUID().slice(0, 8)}`;
  const created = await request.post(`${api}/groups/${groupId}/polls`, { headers: a.headers,
    data: { title, closesAt: new Date(Date.now() + 3_600_000).toISOString(), options: timeOptions(workspaceDate()) } });
  expect(created.status()).toBe(201);
  const pollId = (await created.json()).data.id as number;
  const contexts = await Promise.all([browser.newContext(browserOptions(owner, info, baseURL)),
    browser.newContext(browserOptions(owner, info, baseURL))]);

  try {
    await login(owner, a);
    await owner.goto(`/app/groups/${groupId}?view=polls`);
    await owner.getByRole('region', { name: `Phiên bình chọn ${title}` })
      .getByRole('button', { name: 'Mời khách bỏ phiếu' }).click();
    const invitation = waitForApi(owner, `/polls/${pollId}/invites`, 'POST');
    await owner.getByRole('dialog').getByRole('button', { name: 'Tạo liên kết bình chọn' }).click();
    const response = await invitation;
    assertBackend(response, 201);
    const { data: invite } = await response.json();
    const url = new URL(invite.inviteUrl, baseURL).href;
    await expect(owner.getByLabel('Liên kết bỏ phiếu')).toHaveValue(url);

    let scanned: string | undefined;
    await expect.poll(async () => {
      const pixels = await owner.getByRole('img', { name: 'Mã QR bỏ phiếu' }).evaluate((element: HTMLCanvasElement) => {
        const image = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
        return { width: image.width, height: image.height, rgba: Array.from(image.data) };
      });
      scanned = jsQR(new Uint8ClampedArray(pixels.rgba), pixels.width, pixels.height)?.data;
      return scanned;
    }).toBe(url);

    const [first, second] = await Promise.all(contexts.map((context) => context.newPage()));
    await first.goto(scanned!);
    await second.goto(url);
    for (const guest of [first, second]) {
      await expect(guest.getByRole('heading', { name: title })).toBeVisible();
      await guest.getByLabel('Tên hiển thị').fill('Hai khách cùng tên');
      const session = waitForApi(guest, `/public/polls/${pollId}/session`, 'POST');
      await guest.getByRole('button', { name: 'Bắt đầu bỏ phiếu' }).click();
      assertBackend(await session);
      await expect(guest.getByText('Đang xem với tên Hai khách cùng tên')).toBeVisible();
    }
    const cookies = await Promise.all(contexts.map(async (context) => (await context.cookies()).find((cookie) =>
      cookie.name === `poll_guest_${pollId}`)));
    expect(cookies.every((cookie) => cookie?.httpOnly)).toBe(true);
    expect(cookies[0]?.value === cookies[1]?.value).toBe(false);

    for (const [index, guest] of [first, second].entries()) {
      await guest.getByLabel(`Chọn phương án ${index + 1}`).check();
      const voted = waitForApi(guest, `/polls/${pollId}/votes`, 'PUT');
      await guest.getByRole('button', { name: 'Gửi bình chọn' }).click();
      assertBackend(await voted);
      await expect(guest.getByText('Đã lưu phiếu của bạn.')).toBeVisible();
    }
    await first.reload();
    await second.reload();
    await expect(first.getByLabel('Chọn phương án 1')).toBeChecked();
    await expect(first.getByLabel('Chọn phương án 2')).not.toBeChecked();
    await expect(second.getByLabel('Chọn phương án 1')).not.toBeChecked();
    await expect(second.getByLabel('Chọn phương án 2')).toBeChecked();

    await first.getByLabel('Chọn phương án 1').uncheck();
    await first.getByLabel('Chọn phương án 2').check();
    const changed = waitForApi(first, `/polls/${pollId}/votes`, 'PUT');
    await first.getByRole('button', { name: 'Gửi bình chọn' }).click();
    assertBackend(await changed);
    await second.reload();
    await expect(second.getByLabel('Chọn phương án 2')).toBeChecked();
    await expect(second.getByText('2 phiếu', { exact: true })).toBeVisible();

    const revoked = waitForApi(owner, `/groups/${groupId}/invites/${invite.id}`, 'DELETE');
    await owner.getByRole('dialog').getByRole('button', { name: 'Thu hồi liên kết' }).click();
    assertBackend(await revoked);
    await first.reload();
    await expect(first.getByText('Liên kết bình chọn đã bị thu hồi.')).toBeVisible();
    await expect(first.getByRole('button', { name: 'Gửi bình chọn' })).toHaveCount(0);
  } finally {
    for (const context of contexts) await context.close();
    await request.delete(`${api}/groups/${groupId}`, { headers: a.headers });
  }
});
