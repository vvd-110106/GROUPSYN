import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const adminEmail = process.env.T88_ADMIN_EMAIL ?? '';
const adminPassword = process.env.T88_ADMIN_PASSWORD ?? '';
const screenshotDir = process.env.T88_SCREENSHOT_DIR ?? '';
const userPassword = 'UserPass!T88#2026';

test.skip(
  process.env.GROUPSYNC_REAL_E2E !== '1' || !adminEmail || !adminPassword,
  'Cần bật GROUPSYNC_REAL_E2E=1 cùng T88_ADMIN_EMAIL/T88_ADMIN_PASSWORD để chạy E2E thật cho T88.',
);
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth, label).toBeLessThanOrEqual(dims.clientWidth + 2);
}

async function captureIfEnabled(page: Page, name: string) {
  if (!screenshotDir) return;
  await page.screenshot({ path: `${screenshotDir}/${name}.png`, fullPage: false });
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

test('T88 trên Spring Boot + MySQL 8.4 + Redis 7.4 thật: AI Usage, System Health, Pilot Feedbacks, Modal người dùng, Audit Log, RBAC và Responsive Light/Dark', async ({
  context,
  page,
  request,
}, testInfo) => {
  test.setTimeout(90_000);
  const project = testInfo.project.name;
  const tag = `${project}-${Date.now().toString(36)}`;
  const todayVn = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(),
  );

  // 1. Khách chưa đăng nhập vào 3 trang Admin T88 -> chuyển về /login
  for (const adminPath of ['/admin/ai-usage', '/admin/health', '/admin/feedbacks']) {
    await page.goto(adminPath);
    await expect(page).toHaveURL(/\/login/);
  }

  // 2. Đăng ký USER thật qua API và tạo 1 lượt AI mock (0 VNĐ) để có log thật trong ai_usage_logs
  const userEmail = `pilot.t88.${tag}@groupsync.test`;
  const registeredUser = await apiRegister(request, userEmail, `Người dùng T88 ${tag}`);

  expect(
    (
      await request.post(`${apiBase}/recommendations/search`, {
        headers: { Authorization: `Bearer ${registeredUser.accessToken}` },
        data: { interest: 'Cà phê', maxDistanceKm: 5, maxBudgetVnd: 100000 },
      })
    ).status(),
  ).toBe(200);

  // Tạo thêm 10 phản hồi phụ qua API thật (trên desktop) để kiểm tra phân trang 2 trang (PAGE_SIZE=10)
  if (project === 'desktop') {
    for (let i = 1; i <= 10; i++) {
      const r = await request.post(`${apiBase}/feedbacks`, {
        headers: { Authorization: `Bearer ${registeredUser.accessToken}` },
        data: {
          category: i % 2 === 0 ? 'PERFORMANCE' : 'FEATURE',
          rating: ((i - 1) % 5) + 1,
          message: `Phản hồi phân trang số ${String(i).padStart(2, '0')} mã ${tag}`,
          pagePath: '/app/groups',
        },
      });
      expect(r.status()).toBe(201);
    }
  }

  // 3. USER đăng nhập trên trình duyệt -> gửi phản hồi qua PilotFeedbackModal thật (POST /api/v1/feedbacks)
  await uiLogin(page, userEmail, userPassword);
  await expect(page).toHaveURL(/\/app\/dashboard$/);

  // Chặn USER truy cập 3 trang Admin T88 -> /403
  if (project === 'desktop') {
    for (const adminPath of ['/admin/ai-usage', '/admin/health', '/admin/feedbacks']) {
      await page.goto(adminPath);
      await expect(page).toHaveURL(/\/403$/);
    }
    await page.goto('/app/dashboard');
  }

  // Mở modal phản hồi (sidebar trên desktop, drawer trên tablet/mobile)
  if (project === 'desktop') {
    await page.getByRole('button', { name: 'Gửi phản hồi Pilot' }).click();
  } else {
    await page.getByRole('button', { name: 'Mở menu điều hướng' }).click();
    await page.getByRole('button', { name: 'Gửi phản hồi Pilot' }).click();
  }

  const fbModal = page.getByRole('dialog', { name: 'Gửi phản hồi trải nghiệm' });
  await expect(fbModal).toBeVisible();
  await captureIfEnabled(page, `${project}-feedback-modal-light`);

  // Kiểm tra validation < 10 ký tự
  await fbModal.getByLabel(/Nội dung góp ý/i).fill('Quá ngắn');
  await fbModal.getByRole('button', { name: 'Gửi phản hồi' }).click();
  await expect(fbModal.getByText(/tối thiểu 10 ký tự/i)).toBeVisible();

  // Nhập phản hồi hợp lệ và kiểm tra POST /api/v1/feedbacks trả 201 + pagePath sạch
  const feedbackMessage = `Phản hồi thật từ ${project} mã ${tag} kiểm tra T88 đầy đủ`;
  await fbModal.getByLabel('Phân loại phản hồi').selectOption('BUG');
  await fbModal.getByRole('button', { name: 'Đánh giá 4 sao' }).click();
  await fbModal.getByLabel(/Nội dung góp ý/i).fill(feedbackMessage);

  const postFeedbackPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/feedbacks` && resp.request().method() === 'POST',
  );
  await fbModal.getByRole('button', { name: 'Gửi phản hồi' }).click();
  const postFeedbackResp = await postFeedbackPromise;
  expect(postFeedbackResp.status()).toBe(201);
  const createdFeedback = (
    (await postFeedbackResp.json()) as {
      data: { id: number; pagePath: string; status: string; category: string; rating: number };
    }
  ).data;
  expect(createdFeedback.pagePath).toBe('/app/dashboard');
  expect(createdFeedback.status).toBe('NEW');
  expect(createdFeedback.category).toBe('BUG');
  expect(createdFeedback.rating).toBe(4);
  await expect(page.getByText('Cảm ơn bạn đã gửi phản hồi!')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Gửi phản hồi trải nghiệm' })).toHaveCount(0);

  // REV-05 / T89: USER gửi thêm phản hồi không chọn số sao (rating: null)
  if (project === 'desktop') {
    await page.getByRole('button', { name: 'Gửi phản hồi Pilot' }).click();
    const noRatingModal = page.getByRole('dialog', { name: 'Gửi phản hồi trải nghiệm' });
    await expect(noRatingModal).toBeVisible();
    await noRatingModal.getByRole('button', { name: 'Bỏ chọn' }).click();
    await expect(noRatingModal.getByText('Chưa đánh giá')).toBeVisible();
    const noRatingMessage = `Phản hồi không chọn sao ${project} mã ${tag} kiểm tra T89`;
    await noRatingModal.getByLabel('Phân loại phản hồi').selectOption('OTHER');
    await noRatingModal.getByLabel(/Nội dung góp ý/i).fill(noRatingMessage);

    const noRatingPostPromise = page.waitForResponse(
      (resp) => resp.url() === `${apiBase}/feedbacks` && resp.request().method() === 'POST',
    );
    await noRatingModal.getByRole('button', { name: 'Gửi phản hồi' }).click();
    const noRatingPostResp = await noRatingPostPromise;
    expect(noRatingPostResp.status()).toBe(201);
    const noRatingBody = (await noRatingPostResp.json()) as {
      data: { rating: number | null; category: string; status: string };
    };
    expect(noRatingBody.data.rating).toBeNull();
    expect(noRatingBody.data.category).toBe('OTHER');
    expect(noRatingBody.data.status).toBe('NEW');
    await expect(page.getByRole('dialog', { name: 'Gửi phản hồi trải nghiệm' })).toHaveCount(0);
  }

  // Đăng xuất USER để đăng nhập ADMIN
  await page.getByRole('button', { name: 'Mở menu tài khoản' }).click();
  await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
  await page
    .getByRole('dialog', { name: 'Đăng xuất khỏi GROUPSYNC?' })
    .getByRole('button', { name: 'Đăng xuất', exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await context.clearCookies();

  // 4. ADMIN đăng nhập thật và kiểm tra Màn hình 1: AI Usage (/admin/ai-usage)
  await uiLogin(page, adminEmail, adminPassword);
  await expect(page).toHaveURL(/\/admin\/dashboard$/);

  const aiUsageInitPromise = page.waitForResponse(
    (resp) => resp.url().startsWith(`${apiBase}/admin/ai-usage`) && resp.request().method() === 'GET',
  );
  await page.goto('/admin/ai-usage');
  const aiUsageInitResp = await aiUsageInitPromise;
  expect(aiUsageInitResp.status()).toBe(200);
  expect(aiUsageInitResp.headers()['x-trace-id']).toBeTruthy();
  const aiUsageRaw = await aiUsageInitResp.text();
  expect(aiUsageRaw).not.toContain(userEmail);

  await expect(page.getByRole('heading', { name: 'Mức sử dụng AI', level: 1 })).toBeVisible();
  await expect(page.getByText(/không gộp lượt MOCK/i)).toBeVisible();
  await expect(page.getByText(/0 \/ 40/)).toBeVisible();
  await expect(page.getByText(/Múi giờ thống kê: UTC/i)).toBeVisible();
  await expectNoHorizontalOverflow(page, `${project} ai-usage light`);
  await captureIfEnabled(page, `${project}-ai-usage-light`);

  // Thay đổi bộ lọc AI Usage (provider=MOCK, featureType=RECOMMENDATION, days=14)
  const aiFilterPromise = page.waitForResponse((resp) => {
    if (resp.request().method() !== 'GET') return false;
    const u = new URL(resp.url());
    return (
      u.href.startsWith(`${apiBase}/admin/ai-usage`) &&
      u.searchParams.get('provider') === 'MOCK' &&
      u.searchParams.get('featureType') === 'RECOMMENDATION'
    );
  });
  await page.getByLabel('Lọc log AI theo nhà cung cấp').selectOption('MOCK');
  await page.getByLabel('Lọc log AI theo chức năng').selectOption('RECOMMENDATION');
  expect((await aiFilterPromise).status()).toBe(200);
  await expect(page.getByText('RECOMMENDATION').first()).toBeVisible();

  // Lọc sang GEMINI (không có gọi thật -> 0 VNĐ) -> hiện trạng thái rỗng cho danh sách log
  const aiEmptyLogPromise = page.waitForResponse((resp) => {
    if (resp.request().method() !== 'GET') return false;
    const u = new URL(resp.url());
    return u.href.startsWith(`${apiBase}/admin/ai-usage`) && u.searchParams.get('provider') === 'GEMINI';
  });
  await page.getByLabel('Lọc log AI theo nhà cung cấp').selectOption('GEMINI');
  expect((await aiEmptyLogPromise).status()).toBe(200);
  await expect(page.getByText('Chưa có nhật ký gọi AI phù hợp')).toBeVisible();

  await page.getByRole('button', { name: 'Xóa bộ lọc' }).click();

  // 5. Màn hình 2: System Health (/admin/health)
  const healthPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/admin/health` && resp.request().method() === 'GET',
  );
  await page.goto('/admin/health');
  const healthResp = await healthPromise;
  expect(healthResp.status()).toBe(200);
  expect(healthResp.headers()['x-trace-id']).toBeTruthy();

  await expect(page.getByRole('heading', { name: 'Trạng thái dịch vụ', level: 1 })).toBeVisible();
  for (const label of [
    'Backend API',
    'Cơ sở dữ liệu (MySQL)',
    'Redis Cache & Quota',
    'Bộ lập lịch nhắc lịch',
    'Cổng AI (Gemini / Mock)',
    'Nguồn địa điểm (Catalog / OSM)',
    'Dịch vụ Email / SMTP',
    'Dịch vụ thời tiết',
  ]) {
    await expect(page.getByRole('heading', { name: label })).toBeVisible();
  }
  await expect(page.getByText(/Thành phần lõi ổn định/i)).toBeVisible();
  await expect(page.getByText('Kiểm tra trực tiếp').first()).toBeVisible();
  await expect(page.getByText('Đánh giá cấu hình').first()).toBeVisible();
  await expect(page.getByText(/99\.9/)).toHaveCount(0);
  // REV-01: không hiển thị mã task nội bộ T106/T53 trên màn hình System Health
  await expect(page.getByText(/T106|T53/)).toHaveCount(0);
  await expectNoHorizontalOverflow(page, `${project} health light`);
  await captureIfEnabled(page, `${project}-health-light`);

  // Bấm Làm mới gọi lại GET /api/v1/admin/health thật
  const healthRefreshPromise = page.waitForResponse(
    (resp) => resp.url() === `${apiBase}/admin/health` && resp.request().method() === 'GET',
  );
  await page.getByRole('button', { name: 'Làm mới' }).click();
  expect((await healthRefreshPromise).status()).toBe(200);

  // 6. Màn hình 3: Pilot Feedbacks (/admin/feedbacks)
  const feedbacksInitPromise = page.waitForResponse(
    (resp) => resp.url().startsWith(`${apiBase}/admin/feedbacks`) && resp.request().method() === 'GET',
  );
  await page.goto('/admin/feedbacks');
  const feedbacksInitResp = await feedbacksInitPromise;
  expect(feedbacksInitResp.status()).toBe(200);
  expect(feedbacksInitResp.headers()['x-trace-id']).toBeTruthy();

  await expect(page.getByRole('heading', { name: 'Phản hồi Pilot', level: 1 })).toBeVisible();
  await expect(page.getByText(feedbackMessage)).toBeVisible();
  await expectNoHorizontalOverflow(page, `${project} feedbacks light`);
  await captureIfEnabled(page, `${project}-feedbacks-light`);

  // Phân trang thật trên desktop (>10 phản hồi)
  if (project === 'desktop') {
    const page1Promise = page.waitForResponse((resp) => {
      if (resp.request().method() !== 'GET') return false;
      const u = new URL(resp.url());
      return u.href.startsWith(`${apiBase}/admin/feedbacks`) && u.searchParams.get('page') === '1';
    });
    await page.getByRole('button', { name: 'Sau' }).click();
    expect((await page1Promise).status()).toBe(200);
  }

  // Lọc kết hợp search + status + category + rating + ngày VN -> reset page=0 và tìm đúng phản hồi vừa gửi
  const filteredFeedbackPromise = page.waitForResponse((resp) => {
    if (resp.request().method() !== 'GET') return false;
    const u = new URL(resp.url());
    return (
      u.href.startsWith(`${apiBase}/admin/feedbacks`) &&
      u.searchParams.get('search') === tag &&
      u.searchParams.get('status') === 'NEW' &&
      u.searchParams.get('category') === 'BUG' &&
      u.searchParams.get('rating') === '4' &&
      u.searchParams.get('page') === '0'
    );
  });
  await page.getByRole('searchbox').fill(tag);
  await page.getByLabel('Lọc phản hồi theo trạng thái').selectOption('NEW');
  await page.getByLabel('Lọc phản hồi theo phân loại').selectOption('BUG');
  await page.getByLabel('Lọc phản hồi theo đánh giá').selectOption('4');
  await page.getByLabel('Từ ngày').fill(todayVn);
  await page.getByLabel('Đến ngày').fill(todayVn);
  expect((await filteredFeedbackPromise).status()).toBe(200);
  await expect(page.getByText('Tổng cộng: 1 phản hồi')).toBeVisible();
  await expect(page.getByText(feedbackMessage)).toBeVisible();

  // 7. ADMIN cập nhật trạng thái NEW -> IN_REVIEW + adminNote (PATCH thật)
  await page.getByRole('button', { name: 'Xử lý' }).first().click();
  const editDialog = page.getByRole('dialog', {
    name: `Cập nhật phản hồi #${createdFeedback.id}`,
  });
  await expect(editDialog).toBeVisible();
  const noteText = `Đã tiếp nhận xử lý ${tag}`;
  await editDialog.getByLabel('Trạng thái xử lý').selectOption('IN_REVIEW');
  await editDialog.getByLabel('Ghi chú quản trị').fill(noteText);

  const patch1Promise = page.waitForResponse(
    (resp) =>
      resp.url() === `${apiBase}/admin/feedbacks/${createdFeedback.id}` &&
      resp.request().method() === 'PATCH',
  );
  await editDialog.getByRole('button', { name: 'Lưu trạng thái phản hồi' }).click();
  expect((await patch1Promise).status()).toBe(200);
  await expect(page.getByText('Đã cập nhật trạng thái phản hồi!')).toBeVisible();

  // Chuyển bộ lọc sang IN_REVIEW, reload để xác minh MySQL đã lưu, rồi chỉ đổi status -> RESOLVED (không sửa note -> giữ nguyên note cũ!)
  await page.getByLabel('Lọc phản hồi theo trạng thái').selectOption('IN_REVIEW');
  await expect(page.getByText(noteText)).toBeVisible();
  await page.reload();
  await expect(page.getByText(feedbackMessage)).toBeVisible();
  await expect(page.getByText(noteText)).toBeVisible();

  await page.getByRole('button', { name: 'Xử lý' }).first().click();
  const editDialog2 = page.getByRole('dialog', {
    name: `Cập nhật phản hồi #${createdFeedback.id}`,
  });
  await expect(editDialog2.getByLabel('Ghi chú quản trị')).toHaveValue(noteText);
  await editDialog2.getByLabel('Trạng thái xử lý').selectOption('RESOLVED');

  const patch2Promise = page.waitForResponse(
    (resp) =>
      resp.url() === `${apiBase}/admin/feedbacks/${createdFeedback.id}` &&
      resp.request().method() === 'PATCH',
  );
  await editDialog2.getByRole('button', { name: 'Lưu trạng thái phản hồi' }).click();
  const patch2Resp = await patch2Promise;
  expect(patch2Resp.status()).toBe(200);
  const patch2Body = (await patch2Resp.json()) as {
    data: { status: string; adminNote: string | null };
  };
  expect(patch2Body.data.status).toBe('RESOLVED');
  expect(patch2Body.data.adminNote).toBe(noteText);

  // REV-05 / T89: Chủ động xóa ghi chú cũ bằng chuỗi rỗng "", reload kiểm chứng MySQL lưu NULL và kiểm tra Audit Log
  if (project === 'desktop') {
    await page.getByLabel('Lọc phản hồi theo trạng thái').selectOption('RESOLVED');
    await expect(page.getByText(noteText)).toBeVisible();
    await page.getByRole('button', { name: 'Xử lý' }).first().click();
    const editDialog3 = page.getByRole('dialog', {
      name: `Cập nhật phản hồi #${createdFeedback.id}`,
    });
    await editDialog3.getByLabel('Ghi chú quản trị').fill('');
    await expect(editDialog3.getByText('Ghi chú cũ sẽ bị xóa khi lưu.')).toBeVisible();

    const patchClearPromise = page.waitForResponse(
      (resp) =>
        resp.url() === `${apiBase}/admin/feedbacks/${createdFeedback.id}` &&
        resp.request().method() === 'PATCH',
    );
    await editDialog3.getByRole('button', { name: 'Lưu trạng thái phản hồi' }).click();
    const patchClearResp = await patchClearPromise;
    expect(patchClearResp.status()).toBe(200);
    const patchClearBody = (await patchClearResp.json()) as {
      data: { status: string; adminNote: string | null };
    };
    expect(patchClearBody.data.status).toBe('RESOLVED');
    expect(patchClearBody.data.adminNote).toBeNull();

    await page.reload();
    await expect(page.getByText(feedbackMessage)).toBeVisible();
    await expect(page.getByText(noteText)).toHaveCount(0);
  }

  // 8. Kiểm tra Audit Log FEEDBACK_UPDATED thực tế trong /admin/audit-logs
  await page.goto('/admin/audit-logs?action=FEEDBACK_UPDATED&targetType=PILOT_FEEDBACK');
  await expect(page.getByText(`PILOT_FEEDBACK #${createdFeedback.id}`).first()).toBeVisible();
  await expect(page.getByText(/IN_REVIEW -> RESOLVED/).first()).toBeVisible();
  if (project === 'desktop') {
    await expect(page.getByText(/đã xóa ghi chú/).first()).toBeVisible();
  }

  // 9. Chuyển sang Dark mode và kiểm tra không tràn ngang trên cả 3 trang Admin T88
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);

  for (const [route, shotName] of [
    ['/admin/ai-usage', `${project}-ai-usage-dark`],
    ['/admin/health', `${project}-health-dark`],
    ['/admin/feedbacks', `${project}-feedbacks-dark`],
  ] as const) {
    await page.goto(route);
    await expect(page.locator('h1')).toBeVisible();
    await expectNoHorizontalOverflow(page, `${shotName} dark`);
    await captureIfEnabled(page, shotName);
  }

  // 10. Lỗi 503 ở /admin/health -> KHÔNG dùng dữ liệu MSW giả, hiện trạng thái lỗi và khôi phục khi bấm Thử lại
  await page.route(`${apiBase}/admin/health`, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        success: false,
        error: { code: 'EXTERNAL_SERVICE_UNAVAILABLE', message: 'Dịch vụ giám sát tạm thời gián đoạn' },
        timestamp: new Date().toISOString(),
      }),
    }),
  );
  await page.goto('/admin/health');
  await expect(page.getByText('Dịch vụ giám sát tạm thời gián đoạn')).toBeVisible();
  await page.unroute(`${apiBase}/admin/health`);
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.getByRole('heading', { name: 'Backend API' })).toBeVisible();

  // 10.5. T89: ADMIN khóa rồi mở khóa USER thử nghiệm và kiểm chứng phiên cũ của USER bị thu hồi tức thì (401)
  if (project === 'desktop') {
    await page.goto('/admin/users');
    const searchUserPromise = page.waitForResponse(
      (resp) =>
        resp.url().startsWith(`${apiBase}/admin/users?`) &&
        resp.url().includes(encodeURIComponent(userEmail)) &&
        resp.request().method() === 'GET',
    );
    await page.getByRole('searchbox').fill(userEmail);
    expect((await searchUserPromise).status()).toBe(200);

    await page.getByRole('button', { name: 'Khóa', exact: true }).first().click();
    const lockDialog = page.getByRole('dialog');
    await lockDialog.getByLabel('Lý do thực hiện').fill(`Khóa kiểm thử phiên T89 ${tag}`);
    const lockRespPromise = page.waitForResponse(
      (resp) =>
        resp.url() === `${apiBase}/admin/users/${registeredUser.user.id}/status` &&
        resp.request().method() === 'PATCH',
    );
    await lockDialog.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
    expect((await lockRespPromise).status()).toBe(200);

    // Token cũ của USER lập tức bị backend từ chối 401 ngay sau khi bị khóa
    const revokedResp = await request.get(`${apiBase}/users/me`, {
      headers: { Authorization: `Bearer ${registeredUser.accessToken}` },
    });
    expect(revokedResp.status()).toBe(401);

    // Mở khóa lại USER: token cấp trước lúc khóa VẪN bị từ chối 401
    await page.getByRole('button', { name: 'Mở khóa', exact: true }).first().click();
    const unlockDialog = page.getByRole('dialog');
    await unlockDialog.getByLabel('Lý do thực hiện').fill(`Mở khóa kiểm thử phiên T89 ${tag}`);
    const unlockRespPromise = page.waitForResponse(
      (resp) =>
        resp.url() === `${apiBase}/admin/users/${registeredUser.user.id}/status` &&
        resp.request().method() === 'PATCH',
    );
    await unlockDialog.getByRole('button', { name: 'Mở khóa tài khoản', exact: true }).click();
    expect((await unlockRespPromise).status()).toBe(200);

    const stillRevokedResp = await request.get(`${apiBase}/users/me`, {
      headers: { Authorization: `Bearer ${registeredUser.accessToken}` },
    });
    expect(stillRevokedResp.status()).toBe(401);
  }

  // 11. Đăng xuất ADMIN -> quay lại /admin/health bị chặn về /login và chuyển sang USER không giữ lại cache Admin
  await page.getByRole('button', { name: 'Mở menu tài khoản quản trị' }).click();
  await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
  await page
    .getByRole('dialog', { name: 'Đăng xuất khỏi GROUPSYNC?' })
    .getByRole('button', { name: 'Đăng xuất', exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/admin/health');
  await expect(page).toHaveURL(/\/login/);

  if (project === 'desktop') {
    await context.clearCookies();
    await uiLogin(page, userEmail, userPassword);
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    for (const adminRoute of ['/admin/feedbacks', '/admin/ai-usage', '/admin/audit-logs']) {
      await page.goto(adminRoute);
      await expect(page).toHaveURL(/\/403$/);
      await expect(page.getByRole('heading', { name: 'Phản hồi Pilot' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Mức sử dụng AI' })).toHaveCount(0);
    }
  }
});
