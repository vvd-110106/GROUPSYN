import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const adminEmail = process.env.T86_ADMIN_EMAIL ?? '';
const adminPassword = process.env.T86_ADMIN_PASSWORD ?? '';
const secondaryAdminEmail = process.env.T86_ADMIN2_EMAIL ?? '';
const secondaryAdminPassword = process.env.T86_ADMIN2_PASSWORD ?? '';
const userPassword = 'UserPass!T86#2026';

test.skip(
  process.env.GROUPSYNC_REAL_E2E !== '1' || !adminEmail || !adminPassword,
  'Cần bật GROUPSYNC_REAL_E2E=1 cùng T86_ADMIN_EMAIL/T86_ADMIN_PASSWORD để chạy E2E thật cho T86.',
);
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth, label).toBeLessThanOrEqual(dims.clientWidth + 2);
}

async function apiRegister(request: APIRequestContext, email: string, fullName: string) {
  const resp = await request.post(`${apiBase}/auth/register`, {
    data: { email, password: userPassword, fullName },
  });
  expect(resp.status()).toBe(201);
  const body = (await resp.json()) as { data: { accessToken: string; user: { id: number } } };
  return body.data;
}

async function uiLogin(page: Page, email: string, password: string) {
  await page.goto('/login');
  const loginResp = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/auth/login` && resp.request().method() === 'POST',
  );
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const resp = await loginResp;
  expect(resp.status()).toBe(200);
  expect(resp.headers()['x-trace-id']).toBeTruthy();
  const body = (await resp.json()) as { data: { accessToken: string; user: { id: number } } };
  return body.data;
}

test('T86 + DX-FE-01 trên Spring Boot và MySQL thật: 4 màn hình Admin, RBAC, phân trang/sắp xếp server-side, lỗi, phiên bị khóa và responsive Light/Dark', async ({
  context,
  page,
  request,
}, testInfo) => {
  test.setTimeout(60_000);
  const tag = `${testInfo.project.name}-${Date.now().toString(36)}`;
  const todayVn = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const matchesParams = (
    resp: import('@playwright/test').Response,
    path: string,
    expected: Record<string, string>,
  ) => {
    if (resp.request().method() !== 'GET') return false;
    const url = new URL(resp.url());
    if (!url.href.startsWith(`${apiBase}${path}`)) return false;
    return Object.entries(expected).every(([k, v]) => url.searchParams.get(k) === v);
  };

  // 1. Chưa đăng nhập truy cập trực tiếp các đường dẫn Admin -> chuyển hướng về /login
  for (const adminPath of ['/admin/dashboard', '/admin/groups', '/admin/groups/1', '/admin/audit-logs']) {
    await page.goto(adminPath);
    await expect(page).toHaveURL(/\/login/);
  }

  // 2. Tạo dữ liệu thử thật qua API Spring Boot (chỉ dùng dữ liệu trong MySQL cách ly, 0 VNĐ)
  const ownerEmail = `owner.verylongemail.${tag}@groupsync.test`;
  const member1Email = `member1.${tag}@groupsync.test`;
  const member2Email = `member2.${tag}@groupsync.test`;
  const owner = await apiRegister(request, ownerEmail, `Trưởng nhóm ${tag}`);
  const member1 = await apiRegister(request, member1Email, `Thành viên 1 ${tag}`);
  const member2 = await apiRegister(request, member2Email, `Thành viên 2 ${tag}`);

  // USER thường đăng nhập thật và bị chặn 403 trên tất cả màn hình Admin (chạy trên desktop để giữ trong ngưỡng rate limit thật)
  if (testInfo.project.name === 'desktop') {
    const userPage = await context.newPage();
    await uiLogin(userPage, member1Email, userPassword);
    await expect(userPage).toHaveURL(/\/app\/dashboard$/);
    for (const adminPath of ['/admin/dashboard', '/admin/groups', '/admin/audit-logs']) {
      await userPage.goto(adminPath);
      await expect(userPage).toHaveURL(/\/403$/);
    }
    await userPage.close();
    await context.clearCookies();
  }

  // Tạo 12 nhóm thật (vượt 1 trang 10 dòng) gồm 1 nhóm 3 thành viên (tạo đầu tiên để kiểm tra sort toàn bộ dữ liệu),
  // 1 nhóm lưu trữ (ARCHIVED), 1 nhóm tên rất dài và lịch/poll riêng tư để xác minh Admin không thấy dữ liệu riêng.
  const privateEventTitle = `Lịch riêng mật ${tag}`;
  const privatePollTitle = `Bình chọn riêng mật ${tag}`;
  const privateGroupDesc = `Mô tả riêng tư bí mật ${tag}`;

  const createGroup = async (name: string, description: string) => {
    const r = await request.post(`${apiBase}/groups`, {
      headers: { Authorization: `Bearer ${owner.accessToken}` },
      data: { name, description },
    });
    expect(r.status()).toBe(201);
    return ((await r.json()) as { data: { id: number } }).data.id;
  };

  const topGroupName = `Nhóm Đông Thành Viên T86 ${tag} - Tên Dài Kiểm Tra Responsive Mobile`;
  const topGroupId = await createGroup(topGroupName, privateGroupDesc);
  const inviteResp = await request.post(`${apiBase}/groups/${topGroupId}/invites`, {
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    data: {
      inviteType: 'MEMBER_JOIN',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
  });
  expect(inviteResp.status()).toBe(201);
  const inviteUrl = ((await inviteResp.json()) as { data: { inviteUrl: string } }).data.inviteUrl;
  const inviteToken = inviteUrl.slice(inviteUrl.lastIndexOf('/') + 1);

  for (const token of [member1.accessToken, member2.accessToken]) {
    const acceptResp = await request.post(`${apiBase}/public/invites/${inviteToken}/accept`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(acceptResp.status()).toBe(200);
  }

  // Tạo sự kiện cá nhân và poll nội bộ (Admin tuyệt đối không được thấy)
  expect(
    (
      await request.post(`${apiBase}/events`, {
        headers: { Authorization: `Bearer ${owner.accessToken}` },
        data: {
          title: privateEventTitle,
          startTimeUtc: '2027-03-10T09:00:00Z',
          endTimeUtc: '2027-03-10T10:00:00Z',
          timezone: 'Asia/Ho_Chi_Minh',
        },
      })
    ).status(),
  ).toBe(201);

  expect(
    (
      await request.post(`${apiBase}/groups/${topGroupId}/polls`, {
        headers: { Authorization: `Bearer ${owner.accessToken}` },
        data: {
          title: privatePollTitle,
          closesAt: new Date(Date.now() + 86_400_000).toISOString(),
          options: [
            { startTimeUtc: '2027-03-11T09:00:00Z', endTimeUtc: '2027-03-11T10:00:00Z' },
            { startTimeUtc: '2027-03-11T14:00:00Z', endTimeUtc: '2027-03-11T15:00:00Z' },
          ],
        },
      })
    ).status(),
  ).toBe(201);

  const archivedGroupName = `Nhóm Lưu Trữ ${tag}`;
  const archivedGroupId = await createGroup(archivedGroupName, 'Nhóm sẽ lưu trữ');
  expect(
    (
      await request.delete(`${apiBase}/groups/${archivedGroupId}`, {
        headers: { Authorization: `Bearer ${owner.accessToken}` },
      })
    ).status(),
  ).toBe(200);

  for (let i = 1; i <= 10; i++) {
    await createGroup(`Nhóm Phụ ${String(i).padStart(2, '0')} ${tag}`, `Mô tả phụ ${i}`);
  }

  // Tạo 1 lượt AI mock để dashboard có dữ liệu aiCallsToday thật trong MySQL (0 VNĐ, mode=mock)
  expect(
    (
      await request.post(`${apiBase}/recommendations/search`, {
        headers: { Authorization: `Bearer ${owner.accessToken}` },
        data: { interest: 'Cà phê', maxDistanceKm: 5, maxBudgetVnd: 100000 },
      })
    ).status(),
  ).toBe(200);

  // 3. ADMIN đăng nhập trên trình duyệt -> dùng chính accessToken đó tạo 11 bản ghi Audit Log thật rồi đối chiếu Màn hình A: Dashboard
  const adminSession = await uiLogin(page, adminEmail, adminPassword);
  await expect(page).toHaveURL(/\/admin\/dashboard$/);

  const lockReason = `Kiểm thử T86 khóa tài khoản ${tag}`;
  const unlockReason = `Kiểm thử T86 mở khóa tài khoản ${tag}`;
  for (let i = 1; i <= 6; i++) {
    expect(
      (
        await request.patch(`${apiBase}/admin/users/${member2.user.id}/status`, {
          headers: { Authorization: `Bearer ${adminSession.accessToken}` },
          data: { status: 'LOCKED', reason: i === 6 ? lockReason : `Khóa lặp #${i} ${tag}` },
        })
      ).status(),
    ).toBe(200);
    if (i < 6) {
      expect(
        (
          await request.patch(`${apiBase}/admin/users/${member2.user.id}/status`, {
            headers: { Authorization: `Bearer ${adminSession.accessToken}` },
            data: { status: 'ACTIVE', reason: i === 5 ? unlockReason : `Mở khóa lặp #${i} ${tag}` },
          })
        ).status(),
      ).toBe(200);
    }
  }

  // Đọc số liệu chuẩn từ API backend để đối chiếu giao diện sau khi tải lại Dashboard
  const dashboardApiResp = await request.get(`${apiBase}/admin/dashboard`, {
    headers: { Authorization: `Bearer ${adminSession.accessToken}` },
  });
  expect(dashboardApiResp.status()).toBe(200);
  const expectedDashboard = (
    (await dashboardApiResp.json()) as {
      data: {
        totalUsers: number;
        activeUsers: number;
        lockedUsers: number;
        totalGroups: number;
        aiCallsToday: number;
        newFeedbackCount: number;
      };
    }
  ).data;

  const dashRespPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/admin/dashboard` && resp.request().method() === 'GET',
  );
  await page.reload();
  const dashResp = await dashRespPromise;
  expect(dashResp.status()).toBe(200);
  expect(dashResp.headers()['x-trace-id']).toBeTruthy();

  await expect(page.getByRole('heading', { name: 'Tổng quan quản trị', level: 1 })).toBeVisible();
  await expect(
    page.getByText(/Thống kê trong ngày và xu hướng 7 ngày tính theo mốc UTC/i),
  ).toBeVisible();
  await expect(page.getByText(`${expectedDashboard.activeUsers} đang hoạt động`)).toBeVisible();
  await expect(page.getByText(`${expectedDashboard.newFeedbackCount} phản hồi mới`)).toBeVisible();
  await expect(page.getByText(lockReason)).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin dashboard light');

  // 4. Màn hình B: Danh sách nhóm (Metadata + DX-FE-01 server-side sort/filter/pagination)
  const groupsInitialPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { sort: 'createdAt,desc' }),
  );
  await page.goto('/admin/groups');
  const groupsInitial = await groupsInitialPromise;
  expect(groupsInitial.status()).toBe(200);
  expect(groupsInitial.headers()['x-trace-id']).toBeTruthy();
  await expect(page.getByRole('heading', { name: /Quản lý nhóm/ })).toBeVisible();
  await expect(page.getByText(/Tổng cộng:/)).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin groups light');

  // Tìm theo tag (có đúng 12 nhóm -> 2 trang)
  const tagSearchPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { search: tag, page: '0' }),
  );
  await page.getByRole('searchbox').fill(tag);
  expect((await tagSearchPromise).status()).toBe(200);
  await expect(page.getByText('Tổng cộng: 12 nhóm')).toBeVisible();

  // Trang 0 mặc định (createdAt,desc) không có topGroup (tạo đầu tiên nên nằm trang 2)
  await expect(page.getByText(topGroupName)).toHaveCount(0);

  // Sắp xếp phía server theo memberCount (1 lần asc, 1 lần desc) -> topGroup (3 thành viên) lên ngay đầu trang 0!
  const sortAscPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { sort: 'memberCount,asc', page: '0' }),
  );
  await page.getByRole('button', { name: 'Số thành viên' }).click();
  expect((await sortAscPromise).status()).toBe(200);

  const sortDescPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { sort: 'memberCount,desc', page: '0' }),
  );
  await page.getByRole('button', { name: 'Số thành viên' }).click();
  expect((await sortDescPromise).status()).toBe(200);
  await expect(page.getByRole('link', { name: topGroupName })).toBeVisible();
  await expect(page.getByText(ownerEmail).first()).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin groups sorted with long name & email');

  // Sang trang 2 rồi lọc trạng thái ARCHIVED -> tự đặt lại page=0
  const page1Promise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { page: '1' }),
  );
  await page.getByRole('button', { name: 'Sau' }).click();
  expect((await page1Promise).status()).toBe(200);

  const archivedFilterPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { status: 'ARCHIVED', page: '0' }),
  );
  await page.getByLabel('Lọc nhóm theo trạng thái').selectOption('ARCHIVED');
  expect((await archivedFilterPromise).status()).toBe(200);
  await expect(page.getByText('Tổng cộng: 1 nhóm')).toBeVisible();
  await expect(page.getByRole('link', { name: archivedGroupName })).toBeVisible();

  // Tải lại trang vẫn giữ nguyên bộ lọc từ URL và gọi lại API thật
  const reloadGroupsPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { status: 'ARCHIVED' }),
  );
  await page.reload();
  expect((await reloadGroupsPromise).status()).toBe(200);
  await expect(page.getByRole('link', { name: archivedGroupName })).toBeVisible();

  // Chuyển sang ACTIVE, vào trang chi tiết topGroup, rồi quay lại
  const activeFilterPromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/groups', { status: 'ACTIVE', page: '0' }),
  );
  await page.getByLabel('Lọc nhóm theo trạng thái').selectOption('ACTIVE');
  expect((await activeFilterPromise).status()).toBe(200);
  await expect(page.getByRole('link', { name: topGroupName })).toBeVisible();

  // Không có nút sửa/xóa nhóm
  await expect(page.getByRole('button', { name: /Xóa nhóm|Chỉnh sửa|Sửa nhóm/i })).toHaveCount(0);

  // 5. Màn hình C: Chi tiết nhóm chỉ đọc metadata
  const groupDetailPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/admin/groups/${topGroupId}` && resp.request().method() === 'GET',
  );
  await page.getByRole('link', { name: topGroupName }).click();
  const groupDetailResp = await groupDetailPromise;
  expect(groupDetailResp.status()).toBe(200);
  expect(groupDetailResp.headers()['x-trace-id']).toBeTruthy();
  const detailRaw = await groupDetailResp.text();
  expect(detailRaw).not.toContain(privateGroupDesc);
  expect(detailRaw).not.toContain(privateEventTitle);
  expect(detailRaw).not.toContain(privatePollTitle);

  await expect(page).toHaveURL(new RegExp(`/admin/groups/${topGroupId}$`));
  await expect(page.getByRole('heading', { name: topGroupName, level: 1 })).toBeVisible();
  await expect(page.getByText(ownerEmail)).toBeVisible();
  await expect(page.getByText(privateEventTitle)).toHaveCount(0);
  await expect(page.getByText(privatePollTitle)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Xóa|Chỉnh sửa/i })).toHaveCount(0);
  await expectNoHorizontalOverflow(page, 'admin group detail light');

  // Tải lại trực tiếp URL chi tiết nhóm
  const detailReloadPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/admin/groups/${topGroupId}` && resp.request().method() === 'GET',
  );
  await page.reload();
  expect((await detailReloadPromise).status()).toBe(200);
  await expect(page.getByRole('heading', { name: topGroupName, level: 1 })).toBeVisible();

  // Quay lại trang danh sách vẫn giữ bộ lọc trước đó
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/groups\?/);
  await expect(page.getByLabel('Lọc nhóm theo trạng thái')).toHaveValue('ACTIVE');

  // Kiểm tra nhóm không tồn tại (404) & mã không hợp lệ
  const notFoundPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/admin/groups/9999999` && resp.request().method() === 'GET',
  );
  await page.goto('/admin/groups/9999999');
  expect((await notFoundPromise).status()).toBe(404);
  await expect(page.getByText('Không tìm thấy nhóm')).toBeVisible();

  await page.goto('/admin/groups/khong-hop-le');
  await expect(page.getByText('Mã nhóm không hợp lệ.')).toBeVisible();

  // 6. Màn hình D: Nhật ký quản trị (Audit Logs + DX-FE-01 filters, date range, pagination)
  const auditInitPromise = page.waitForResponse(
    (resp) => resp.url().startsWith(`${apiBase}/admin/audit-logs?`) && resp.request().method() === 'GET',
  );
  await page.goto('/admin/audit-logs');
  const auditInit = await auditInitPromise;
  expect(auditInit.status()).toBe(200);
  expect(auditInit.headers()['x-trace-id']).toBeTruthy();
  await expect(page.getByRole('heading', { name: /Nhật ký quản trị/ })).toBeVisible();
  await expect(page.getByText(lockReason)).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin audit logs light');

  // Phân trang server-side trên audit logs (>10 bản ghi)
  const auditPage1Promise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/audit-logs', { page: '1' }),
  );
  await page.getByRole('button', { name: 'Sau' }).click();
  expect((await auditPage1Promise).status()).toBe(200);

  // Lọc kết hợp action + actor + targetType + khoảng ngày giờ Việt Nam quy đổi sang UTC ISO-8601 (DX-ADM-02, tự reset page=0)
  const auditFilterPromise = page.waitForResponse((resp) => {
    if (resp.request().method() !== 'GET') return false;
    const url = new URL(resp.url());
    if (!url.href.startsWith(`${apiBase}/admin/audit-logs`)) return false;
    return (
      url.searchParams.get('action') === 'USER_UNLOCKED' &&
      url.searchParams.get('actor') === adminEmail &&
      url.searchParams.get('targetType') === 'USER' &&
      (url.searchParams.get('from') ?? '').endsWith('T17:00:00.000Z') &&
      (url.searchParams.get('to') ?? '').endsWith('T16:59:59.999Z') &&
      url.searchParams.get('page') === '0'
    );
  });
  await page.getByLabel('Lọc nhật ký theo hành động').selectOption('USER_UNLOCKED');
  await page.getByLabel('Lọc theo email người thực hiện').fill(adminEmail);
  await page.getByLabel('Lọc theo loại đối tượng').selectOption('USER');
  await page.getByLabel('Từ ngày').fill(todayVn);
  await page.getByLabel('Đến ngày').fill(todayVn);
  expect((await auditFilterPromise).status()).toBe(200);
  await expect(page.getByText(unlockReason)).toBeVisible();

  // Mở modal chi tiết chỉ đọc (không có nút sửa/xóa)
  await page.getByRole('button', { name: 'Chi tiết' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(adminEmail)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Xóa|Chỉnh sửa/i })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Khoảng ngày quá khứ -> trạng thái rỗng thật từ backend
  const emptyRangePromise = page.waitForResponse((resp) =>
    matchesParams(resp, '/admin/audit-logs', {
      from: '2019-12-31T17:00:00.000Z',
      to: '2020-01-02T16:59:59.999Z',
    }),
  );
  await page.getByLabel('Từ ngày').fill('2020-01-01');
  await page.getByLabel('Đến ngày').fill('2020-01-02');
  expect((await emptyRangePromise).status()).toBe(200);
  await expect(page.getByText('Không tìm thấy nhật ký phù hợp')).toBeVisible();

  // Kiểm tra cả API backend (400) lẫn phản hồi sớm trên UI khi tham số URL ngày sai định dạng
  const badDateApi = await request.get(`${apiBase}/admin/audit-logs`, {
    headers: { Authorization: `Bearer ${adminSession.accessToken}` },
    params: { from: 'invalid-date' },
  });
  expect(badDateApi.status()).toBe(400);
  const badDateBody = (await badDateApi.json()) as { error: { code: string; message: string } };
  expect(badDateBody.error.code).toBe('VALIDATION_ERROR');
  expect(badDateBody.error.message).toContain('Mốc thời gian truy vấn không hợp lệ');

  await page.goto('/admin/audit-logs?from=invalid-date');
  await expect(page.getByText('Ngày bắt đầu không đúng định dạng hoặc không tồn tại.')).toBeVisible();

  // 7. Kiểm tra Dark mode + không tràn ngang trên các màn hình chính
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await page.goto('/admin/dashboard');
  await expect(page.getByRole('heading', { name: 'Tổng quan quản trị', level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin dashboard dark');
  await page.goto('/admin/groups');
  await expect(page.getByRole('heading', { name: /Quản lý nhóm/ })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin groups dark');
  await page.goto(`/admin/groups/${topGroupId}`);
  await expect(page.getByRole('heading', { name: topGroupName, level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin group detail dark');
  await page.goto('/admin/audit-logs');
  await expect(page.getByRole('heading', { name: /Nhật ký quản trị/ })).toBeVisible();
  await expectNoHorizontalOverflow(page, 'admin audit logs dark');

  // 8. Kiểm tra khi backend lỗi 503 -> KHÔNG âm thầm trả dữ liệu MSW giả, hiện trạng thái lỗi và khôi phục khi thử lại
  await page.route(`${apiBase}/admin/groups**`, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: { code: 'EXTERNAL_SERVICE_UNAVAILABLE', message: 'Máy chủ tạm thời không khả dụng' },
        timestamp: new Date().toISOString(),
      }),
    }),
  );
  await page.goto('/admin/groups');
  await expect(page.getByText('Máy chủ tạm thời không khả dụng')).toBeVisible();
  await page.unroute(`${apiBase}/admin/groups**`);
  const recoverPromise = page.waitForResponse(
    (resp) => resp.url().startsWith(`${apiBase}/admin/groups?`) && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: 'Thử lại' }).click();
  expect((await recoverPromise).status()).toBe(200);
  await expect(page.getByText(/Tổng cộng:/)).toBeVisible();

  // 9. Đăng xuất thật qua nút giao diện -> truy cập lại /admin/dashboard bị chặn về /login -> đăng nhập USER kiểm tra cache Admin đã sạch
  await page.getByRole('button', { name: 'Mở menu tài khoản quản trị' }).click();
  await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
  const logoutPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/auth/logout` && resp.request().method() === 'POST',
  );
  await page
    .getByRole('dialog', { name: 'Đăng xuất khỏi GROUPSYNC?' })
    .getByRole('button', { name: 'Đăng xuất', exact: true })
    .click();
  expect((await logoutPromise).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/admin/dashboard');
  await expect(page).toHaveURL(/\/login/);

  // Chuyển sang tài khoản USER trên cùng trình duyệt -> bị chặn 403 và không còn cache dữ liệu Admin (chạy trên desktop)
  if (testInfo.project.name === 'desktop') {
    await uiLogin(page, member1Email, userPassword);
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.goto('/admin/groups');
    await expect(page).toHaveURL(/\/403$/);
    await expect(page.getByText(topGroupName)).toHaveCount(0);
  }

  // 10. Kiểm tra JWT hết hạn/không hợp lệ và không còn cookie refresh -> thu hồi phiên và chuyển về /login (chạy trên desktop)
  if (testInfo.project.name === 'desktop') {
    await context.clearCookies();
    await uiLogin(page, adminEmail, adminPassword);
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await context.clearCookies();
    await page.evaluate(() => {
      const raw = window.sessionStorage.getItem('groupsync_auth_session');
      if (raw) {
        const parsed = JSON.parse(raw) as { user: unknown; accessToken: string };
        parsed.accessToken = 'expired.invalid.jwt';
        window.sessionStorage.setItem('groupsync_auth_session', JSON.stringify(parsed));
      }
    });
    await page.goto('/admin/groups');
    await expect(page).toHaveURL(/\/login/);
  }

  // 11. Kiểm tra ADMIN bị khóa ngay trong lúc đang có phiên (chạy trên desktop khi có tài khoản admin phụ)
  if (testInfo.project.name === 'desktop' && secondaryAdminEmail && secondaryAdminPassword) {
    const admin2Page = await context.newPage();
    const admin2Session = await uiLogin(admin2Page, secondaryAdminEmail, secondaryAdminPassword);
    await expect(admin2Page).toHaveURL(/\/admin\/dashboard$/);

    expect(
      (
        await request.patch(`${apiBase}/admin/users/${admin2Session.user.id}/status`, {
          headers: { Authorization: `Bearer ${adminSession.accessToken}` },
          data: { status: 'LOCKED', reason: `Khóa admin phụ kiểm thử T86 ${tag}` },
        })
      ).status(),
    ).toBe(200);

    await admin2Page.goto('/admin/audit-logs');
    await expect(admin2Page).toHaveURL(/\/login/);
    await admin2Page.close();

    // Mở khóa lại admin phụ để sạch môi trường
    expect(
      (
        await request.patch(`${apiBase}/admin/users/${admin2Session.user.id}/status`, {
          headers: { Authorization: `Bearer ${adminSession.accessToken}` },
          data: { status: 'ACTIVE', reason: `Mở khóa admin phụ sau kiểm thử ${tag}` },
        })
      ).status(),
    ).toBe(200);
  }
});
