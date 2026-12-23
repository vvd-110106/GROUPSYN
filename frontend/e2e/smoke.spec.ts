import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ timezoneId: 'Asia/Ho_Chi_Minh' });

async function login(page: Page, role: 'Người dùng' | 'Quản trị viên') {
  await page.locator('#login-email').fill(role === 'Người dùng' ? 'user@groupsync.vn' : 'admin@groupsync.vn');
  await page.locator('#login-password').fill('password123');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(role === 'Người dùng' ? /\/app\/dashboard$/ : /\/admin\/dashboard$/);
}

async function expectFitsViewport(page: Page, label: string) {
  const width = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(width.document, label).toBeLessThanOrEqual(width.viewport + 1);
}

async function openAppRoute(page: Page, path: string) {
  await page.evaluate((url) => {
    history.pushState(history.state, '', url);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, path);
}

async function focusedSearchStyle(search: Locator, theme: string) {
  await search.focus();
  const focusColor = theme === 'dark' ? 'rgb(165, 180, 252)' : 'rgb(79, 70, 229)';
  await expect(search).toHaveCSS('border-top-color', focusColor);
  await expect(search).toHaveCSS('outline-color', focusColor);
  return search.evaluate((field) => {
    const input = getComputedStyle(field);
    return {
      background: input.backgroundColor,
      border: input.borderColor,
      height: input.height,
      outline: input.outline,
      placeholder: getComputedStyle(field, '::placeholder').color,
    };
  });
}

async function checkTwoPages(pager: Locator) {
  const previous = pager.getByRole('button', { name: 'Trước' });
  const next = pager.getByRole('button', { name: 'Sau' });
  await expect(pager.getByText('Trang 1 / 2')).toBeVisible();
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(pager.getByText('Trang 2 / 2')).toBeVisible();
  await expect(next).toBeDisabled();
}

async function seedLongLists(page: Page) {
  await page.evaluate(async () => {
    const modulePath = '/src/mocks/db.ts';
    const { mockDb } = (await import(modulePath)) as typeof import('../src/mocks/db');
    const copies = <T extends { id: number }>(sample: T, count: number) =>
      Array.from({ length: count }, (_, index) => ({ ...sample, id: 1000 + index }));

    const group = mockDb.groups[0];
    const members = group.members ?? [];
    group.members = [
      ...members,
      ...Array.from({ length: 6 }, (_, index) => ({
        ...members[1],
        userId: 1000 + index,
        fullName: `Thành viên mẫu ${index + 1}`,
      })),
    ];
    group.memberCount = group.members.length;
    mockDb.invites.push(
      ...copies(mockDb.invites[0], 5).map((invite) => ({
        ...invite,
        inviteUrl: `/guest/invite/mau-${invite.id}`,
      })),
    );

    const plan = mockDb.itineraries[0];
    plan.items.push(
      ...copies(plan.items[0], 4).map((item) => ({ ...item, title: `Hoạt động mẫu ${item.id}` })),
    );
    mockDb.budget.items.push(
      ...copies(mockDb.budget.items[0], 6).map((item) => ({
        ...item,
        title: `Khoản chi mẫu ${item.id}`,
        estimatedAmount: 10000,
        actualAmount: 0,
      })),
    );
    mockDb.budget.totalEstimated += 60000;
    mockDb.budget.perPersonEstimated = mockDb.budget.totalEstimated / mockDb.budget.participantCount;
    mockDb.checklist.push(...copies(mockDb.checklist[0], 6));
    mockDb.notifications.push(
      ...copies(mockDb.notifications[0], 20).map((item) => ({
        ...item,
        type: 'EVENT_REMINDER' as const,
        title: `Nhắc lịch mẫu ${item.id}`,
      })),
    );
    mockDb.adminGroups.push(
      ...copies(mockDb.adminGroups[0], 10).map((item) => ({ ...item, name: `Nhóm mẫu ${item.id}` })),
    );
    mockDb.auditLogs.push(...copies(mockDb.auditLogs[0], 10));
    mockDb.feedbacks.push(...copies(mockDb.feedbacks[0], 10));
    mockDb.aiUsage.recentLogs.push(...copies(mockDb.aiUsage.recentLogs[0], 10));
  });
}

test('long user lists keep independent pages and full totals', async ({ page }) => {
  await page.goto('/login');
  await seedLongLists(page);
  await login(page, 'Người dùng');

  await openAppRoute(page, '/app/groups/1');
  await page.getByRole('tab', { name: 'Thành viên & Lời mời' }).click();
  const members = page.getByRole('navigation', { name: 'Phân trang thành viên', exact: true });
  const invitations = page.getByRole('navigation', { name: 'Phân trang liên kết mời' });
  await expect(invitations.getByText('Trang 1 / 2')).toBeVisible();
  await checkTwoPages(members);
  await expect(page.getByText('Thành viên mẫu 6', { exact: true })).toBeVisible();
  await expect(invitations.getByText('Trang 1 / 2')).toBeVisible();
  await checkTwoPages(invitations);
  await expect(members.getByText('Trang 2 / 2')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Tổng quan', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Tổng quan', exact: true }).click();
  await checkTwoPages(page.getByRole('navigation', { name: 'Phân trang trạng thái thành viên' }));

  await openAppRoute(page, '/app/itineraries/1');
  await checkTwoPages(page.getByRole('navigation', { name: 'Phân trang hoạt động lịch trình' }));
  const editActivity = page.getByRole('button', { name: 'Sửa hoạt động' }).last();
  await expect(editActivity).toBeDisabled();
  await page.getByRole('button', { name: 'Mở khóa', exact: true }).last().click();
  await expect(editActivity).toBeEnabled();
  await editActivity.click();
  await expect(page.getByRole('dialog', { name: 'Chỉnh sửa hoạt động' })).toBeVisible();
  await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();
  await page.getByRole('tab', { name: 'Ngân sách' }).click();
  const total = page.getByText(/840[.\s]000\s*₫\s*\//);
  await expect(total).toBeVisible();
  const expenses = page.getByRole('navigation', { name: 'Phân trang khoản chi' });
  await checkTwoPages(expenses);
  await expect(page.getByText('Khoản chi mẫu 1005', { exact: true })).toBeVisible();
  await expect(total).toBeVisible();
  await page.getByRole('tab', { name: /Checklist/ }).click();
  await checkTwoPages(page.getByRole('navigation', { name: 'Phân trang việc cần làm' }));

  await openAppRoute(page, '/app/notifications');
  const more = page.getByRole('button', { name: 'Xem thêm thông báo' });
  const lastReminder = page.getByRole('heading', { name: 'Nhắc lịch mẫu 1019' });
  await expect(lastReminder).toHaveCount(0);
  await more.click();
  await expect(lastReminder).toBeVisible();
  await expect(more).toHaveCount(0);
  await page.getByRole('tab', { name: 'Di chuyển & Xung đột' }).click();
  await expect(lastReminder).toHaveCount(0);
  await expect(page.getByText('Đến giờ chuẩn bị xuất phát!')).toBeVisible();
  await page.getByRole('tab', { name: /^Tất cả/ }).click();
  await expect(lastReminder).toBeVisible();
});

test('long administration tables keep filters and hide single-page controls', async ({ page }) => {
  await page.goto('/login');
  await seedLongLists(page);
  await login(page, 'Quản trị viên');

  const pager = page.getByRole('navigation', { name: 'Phân trang', exact: true });
  await openAppRoute(page, '/admin/groups');
  await checkTwoPages(pager);
  await page.getByRole('searchbox').fill('GROUPSYNC Dev Team');
  await expect(page.getByRole('link', { name: 'GROUPSYNC Dev Team' })).toBeVisible();
  await expect(pager).toHaveCount(0);
  await page.getByRole('searchbox').clear();
  await expect(pager.getByText('Trang 1 / 2')).toBeVisible();

  await openAppRoute(page, '/admin/audit-logs');
  await checkTwoPages(pager);
  await page.getByLabel('Lọc nhật ký theo hành động').selectOption('AI_QUOTA_CHECKED');
  await expect(page.getByText('Kiểm tra hạn mức Gemini Free Tier hằng ngày.')).toBeVisible();
  await expect(pager).toHaveCount(0);
  await page.getByLabel('Lọc nhật ký theo hành động').selectOption('');
  await expect(pager.getByText('Trang 1 / 2')).toBeVisible();

  await openAppRoute(page, '/admin/feedbacks');
  await checkTwoPages(pager);
  await page.getByLabel('Lọc phản hồi theo trạng thái').selectOption('RESOLVED');
  await expect(pager).toHaveCount(0);
  await page.getByLabel('Lọc phản hồi theo trạng thái').selectOption('');
  await expect(pager.getByText('Trang 1 / 2')).toBeVisible();

  await openAppRoute(page, '/admin/ai-usage');
  await checkTwoPages(pager);
});

test('landing page loads, switches preview tabs, and toggles theme', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Tìm giờ rảnh chung, chốt lịch cùng nhóm' }),
  ).toBeVisible();
  const showcase = page.getByRole('region', { name: 'Ảnh nhóm và bình chọn mẫu' });
  const photoSlide = page.getByRole('button', { name: 'Ảnh nhóm', exact: true });
  const pollSlide = page.getByRole('button', { name: 'Bình chọn mẫu', exact: true });
  const groupPhoto = showcase.getByRole('img', { name: 'Nhóm bạn ngắm cảnh trong chuyến đi' });
  await expect(photoSlide).toHaveAttribute('aria-current', 'true');
  await expect(groupPhoto).toBeVisible();
  const photoPosition = await groupPhoto.boundingBox();
  await expect(photoSlide).toHaveText('');
  await expect(pollSlide).toHaveText('');
  await expect(pollSlide).toHaveAttribute('aria-current', 'true', { timeout: 9500 });
  const pollCard = showcase.getByRole('group', { name: 'Cà phê cuối tuần' });
  await expect(pollCard).toBeInViewport();
  await expect(pollCard).toHaveCSS('opacity', '1');
  expect(await groupPhoto.boundingBox()).toEqual(photoPosition);
  await expect(photoSlide).toHaveAttribute('aria-current', 'true', { timeout: 9500 });
  await pollSlide.click();
  await expect(pollSlide).toHaveAttribute('aria-current', 'true');
  await showcase.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(photoSlide).toHaveAttribute('aria-current', 'true');
  const headerStart = page.locator('header').getByRole('link', { name: 'Bắt đầu', exact: true });
  await expect(headerStart).toHaveCSS('border-top-width', '0px');
  const accountActions = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Lên lịch cho cuộc hẹn tiếp theo' }),
  });
  await expect(accountActions.getByRole('link', { name: 'Bắt đầu' })).toHaveCSS(
    'background-color',
    'rgb(79, 70, 229)',
  );
  await expect(accountActions.getByRole('link', { name: 'Đăng nhập' })).not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await page.getByRole('tab', { name: 'Di chuyển', exact: true }).click();
  await page.getByRole('tab', { name: 'Giờ rảnh chung', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Khung giờ phù hợp nhất' })).toBeVisible();
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(headerStart).toHaveCSS('border-top-width', '0px');
  await expect(page.getByText('Kênh liên hệ chưa được công bố.')).toHaveCount(0);
  const contact = page.getByRole('region', { name: 'Liên hệ' });
  await expect(contact.getByRole('listitem')).toHaveText(['Email', 'Instagram', 'Facebook']);
  await expect(page.getByRole('navigation', { name: 'Sản phẩm', exact: true })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Trải nghiệm nhanh', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Bắt đầu', exact: true })).toBeVisible();
});

test('user full MVP + F35/F36 flows work without console errors or horizontal overflow', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('/login');
  await login(page, 'Người dùng');
  await expect(page.getByText('Tiếp theo hôm nay')).toBeVisible();

  const dashOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
  );
  expect(dashOverflow).toBe(false);

  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: /Đi tới nhanh/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/app/calendar');
  await expect(page.getByRole('heading', { name: 'Lịch cá nhân' })).toBeVisible();
  await page.getByRole('button', { name: 'Ngày', exact: true }).click();
  await expect(page.getByText(/Nhắc chuẩn bị/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Tạo sự kiện' }).click();
  await expect(page.getByRole('dialog', { name: 'Tạo sự kiện mới' })).toBeVisible();
  await page.getByRole('switch', { name: 'Tính thời gian di chuyển' }).click();
  await page.getByRole('button', { name: 'Ước tính minh họa' }).click();
  await expect(page.getByText('Nhập địa điểm đến trước khi tính thời gian.')).toBeVisible();
  const destination = page.getByPlaceholder(/Nhập hoặc chọn địa điểm gợi ý/);
  await destination.fill('Cầu Giấy');
  await destination.press('Tab');
  await page.getByRole('button', { name: 'Ước tính minh họa' }).click();
  await expect(page.getByText('Đề xuất thời gian di chuyển')).toBeVisible();
  await expect(page.getByText('Nhắc trước giờ nên xuất phát')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/app/groups/1');
  await expect(page.getByRole('heading', { name: 'GROUPSYNC Dev Team' })).toBeVisible();
  await page.getByRole('tab', { name: 'Giờ rảnh chung', exact: true }).click();
  await expect(page.getByText('Bản đồ giờ rảnh chung (Heatmap)')).toBeVisible();
  await page.getByRole('tab', { name: /Bình chọn/ }).click();
  await expect(page.getByText('Chốt lịch Sprint Planning Tuần 2')).toBeVisible();

  await page.goto('/app/discover');
  await expect(page.getByRole('heading', { name: /Khám phá/ })).toBeVisible();
  await page.getByRole('button', { name: 'Chi tiết' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/app/itineraries/1');
  await expect(page.getByRole('heading', { name: /Cuối tuần cùng bạn bè/ })).toBeVisible();
  await expect(page.getByText(/trước hoạt động tiếp theo. Chưa có dữ liệu định tuyến/).first()).toBeVisible();
  await expect(page.getByText(/Di chuyển .* km/)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Ngân sách' }).click();
  await expect(page.getByText('Ngân sách còn lại')).toBeVisible();
  await page.getByRole('tab', { name: /Checklist/ }).click();
  await expect(page.getByText('Checklist chuẩn bị')).toBeVisible();
  await page.getByRole('tab', { name: /RSVP/ }).click();
  await expect(page.getByText('Xác nhận tham gia của bạn')).toBeVisible();
  await page.getByRole('tab', { name: 'Thời tiết' }).click();
  await expect(page.getByText(/Dự báo thời tiết/)).toBeVisible();

  await page.goto('/app/analytics');
  await expect(page.getByRole('heading', { name: 'Thống kê thời gian' })).toBeVisible();
  await page.goto('/app/notifications');
  await expect(page.getByRole('heading', { name: 'Trung tâm thông báo' })).toBeVisible();
  await page.getByRole('tab', { name: 'Di chuyển & Xung đột' }).click();
  await expect(page.getByText('Đến giờ chuẩn bị xuất phát!')).toBeVisible();

  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Hồ sơ & Cài đặt' })).toBeVisible();
  await page.getByRole('tab', { name: /Địa điểm thường xuyên/ }).click();
  await expect(page.getByText('Nhà riêng').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Thông báo & Push' }).click();
  await expect(page.getByText('Minh họa thông báo đẩy trên thiết bị')).toBeVisible();
  await expect(page.getByText('Màn hình khóa Android')).toBeVisible();
  await expect(page.getByText('Màn hình khóa iPhone')).toBeVisible();

  await page.getByRole('tab', { name: 'Cài đặt ứng dụng (PWA)' }).click();
  await expect(page.getByText('Cài đặt GROUPSYNC (PWA)')).toBeVisible();

  await page.goto('/');
  await expect(page.getByText('Kênh liên hệ chưa được công bố.')).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test('admin portal flows work without console errors or horizontal overflow', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('/login');
  await login(page, 'Quản trị viên');
  await expect(page.getByRole('heading', { name: 'Tổng quan quản trị' })).toBeVisible();

  const adminOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
  );
  expect(adminOverflow).toBe(false);

  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Quản lý người dùng' })).toBeVisible();
  await page.getByRole('button', { name: 'Người dùng' }).click();

  await page.goto('/admin/groups');
  await expect(page.getByRole('heading', { name: /Quản lý nhóm/ })).toBeVisible();

  await page.goto('/admin/audit-logs');
  await expect(page.getByRole('heading', { name: /Nhật ký quản trị/ })).toBeVisible();

  await page.goto('/admin/ai-usage');
  await expect(page.getByRole('heading', { name: 'Mức sử dụng AI' })).toBeVisible();

  await page.goto('/admin/health');
  await expect(page.getByRole('heading', { name: 'Trạng thái dịch vụ' })).toBeVisible();

  await page.goto('/admin/feedbacks');
  await expect(page.getByRole('heading', { name: 'Phản hồi Pilot' })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`all application screens fit the viewport in ${theme} mode`, async ({ page }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(8_000);
    // Lúc 16 giờ, sự kiện mẫu tiếp theo lúc 17 giờ 30 có đủ ba mốc nhắc di chuyển.
    await page.clock.setFixedTime(new Date('2026-12-19T16:00:00+07:00'));
    await page.addInitScript((mode) => localStorage.setItem('groupsync-theme', mode), theme);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    async function checkScreen(path: string, heading: RegExp) {
      await test.step(path, async () => {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
        await expect(page.locator('html')).toHaveClass(
          theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/,
        );
        await expectFitsViewport(page, path);
      });
    }

    await checkScreen('/', /Tìm giờ rảnh chung/);
    await expect(page.locator('header').getByRole('link', { name: 'Bắt đầu' })).toBeInViewport({
      ratio: 1,
    });
    const startLinks = page.locator('main').getByRole('link', { name: 'Bắt đầu', exact: true });
    await expect(startLinks.first()).toBeInViewport({ ratio: 1 });
    await page.locator('footer').scrollIntoViewIfNeeded();
    await expect(page.getByRole('navigation', { name: 'Bắt đầu', exact: true })).toBeVisible();
    await startLinks.last().click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('heading', { name: 'Tạo tài khoản', level: 1 })).toBeVisible();
    await expectFitsViewport(page, 'Đăng ký từ trang Giới thiệu');
    const registerInput = page.getByRole('textbox', { name: /Họ và tên/ });
    const registerColors = await registerInput.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, border: style.borderTopColor, text: style.color };
    });
    await checkScreen('/shared/demo-share-token', /Lịch chia sẻ công khai/);
    await checkScreen('/guest/invite/demo-guest-token', /Lời mời tham gia chọn lịch nhóm/);
    await checkScreen('/forgot-password', /Quên mật khẩu/);
    await checkScreen('/reset-password', /Đặt lại mật khẩu/);
    await checkScreen('/403', /Không có quyền truy cập/);
    await checkScreen('/404', /Không tìm thấy trang/);
    await checkScreen('/500', /Lỗi hệ thống tạm thời/);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Tìm giờ rảnh chung/, level: 1 })).toBeVisible();
    const headerLogin = page.locator('header').getByRole('link', { name: 'Đăng nhập' });
    if (await headerLogin.isVisible()) {
      await headerLogin.click();
    } else {
      await page.getByRole('button', { name: 'Mở menu trang chủ' }).click();
      await page.getByRole('dialog').getByRole('link', { name: 'Đăng nhập' }).click();
    }
    await expect(page.getByRole('heading', { name: 'Đăng nhập', level: 1 })).toBeVisible();
    await expectFitsViewport(page, 'Đăng nhập');
    await login(page, 'Người dùng');
    await expect(page.getByText('Tiếp theo hôm nay')).toBeVisible();
    await expectFitsViewport(page, 'Dashboard');
    const timings = page.locator('dl').filter({ hasText: 'Nhắc chuẩn bị' }).first();
    await expect(timings.locator('dd')).toHaveCount(3);
    const timeColors = await timings
      .locator('dd')
      .evaluateAll((times) => times.map((time) => getComputedStyle(time).color));
    expect(timeColors).toHaveLength(3);
    expect(new Set(timeColors).size).toBe(1);

    await page.getByRole('link', { name: 'Mở trên Lịch' }).click();
    await expect(page.getByRole('heading', { name: 'Lịch cá nhân', level: 1 })).toBeVisible();
    await expectFitsViewport(page, 'Lịch cá nhân');
    const calendarSearch = await focusedSearchStyle(page.getByRole('searchbox'), theme);
    await page.getByRole('button', { name: 'Ngày', exact: true }).click();
    await expect(page.getByText('Nhắc chuẩn bị', { exact: true }).first()).toBeVisible();
    const firstEvent = page.getByRole('button', { name: /Sự kiện tiếp theo/ }).first();
    await firstEvent.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Xóa', exact: true }).click();
    await expect(page.getByRole('dialog', { name: /^Xóa sự kiện/ })).toHaveCount(1);
    await page
      .getByRole('dialog', { name: /^Xóa sự kiện/ })
      .getByRole('button', { name: 'Hủy', exact: true })
      .click();
    await page.keyboard.press('Escape');
    await firstEvent.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    await expect(page.getByRole('dialog', { name: /Chỉnh sửa sự kiện/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Tạo sự kiện', exact: true }).first().click();
    const createDialog = page.getByRole('dialog', { name: 'Tạo sự kiện mới' });
    await expect(createDialog).toBeVisible();
    await createDialog.getByRole('button', { name: 'Đóng hộp thoại' }).click({ trial: true });
    await page.keyboard.press('Escape');

    await checkScreen('/app/calendar/share', /Chia sẻ lịch cá nhân/);
    const revoke = page.getByRole('button', { name: 'Thu hồi', exact: true }).first();
    await revoke.scrollIntoViewIfNeeded();
    await expect(revoke).toBeInViewport({ ratio: 1 });
    await revoke.click();
    await expect(page.getByRole('dialog', { name: /^Thu hồi liên kết/ })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await checkScreen('/app/groups', /Nhóm của tôi/);
    await checkScreen('/app/groups/1', /GROUPSYNC Dev Team/);
    await expect(page.getByRole('navigation', { name: 'Phân trang trạng thái thành viên' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Giờ rảnh chung', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Khung giờ phù hợp nhất' })).toBeVisible();
    await expectFitsViewport(page, 'Giờ rảnh chung');
    await checkScreen('/app/discover', /Khám phá/);
    await page.getByRole('button', { name: 'Chi tiết', exact: true }).first().click();
    await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 });
    await expectFitsViewport(page, 'Chi tiết địa điểm');
    await page.getByRole('button', { name: 'Phóng to thư viện ảnh' }).click();
    await expect(page.getByRole('dialog').last()).toBeInViewport({ ratio: 1 });
    await expectFitsViewport(page, 'Thư viện ảnh');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await checkScreen('/app/itineraries', /Kế hoạch & Lịch trình AI/);
    await checkScreen('/app/itineraries/new', /Tạo kế hoạch bằng AI/);
    await checkScreen('/app/itineraries/1', /Cuối tuần cùng bạn bè/);
    await expect(page.getByRole('navigation', { name: 'Phân trang hoạt động lịch trình' })).toHaveCount(0);
    await checkScreen('/app/analytics', /Thống kê thời gian/);
    await checkScreen('/app/notifications', /Trung tâm thông báo/);
    await checkScreen('/app/settings', /Hồ sơ & Cài đặt/);
    const profileInput = page.getByRole('textbox', { name: 'Họ và tên', exact: true });
    await expect(profileInput).toHaveCSS('background-color', registerColors.background);
    await expect(profileInput).toHaveCSS('border-top-color', registerColors.border);
    await expect(profileInput).toHaveCSS('color', registerColors.text);
    await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Đổi mật khẩu' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Mở menu tài khoản' }).click();
    await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
    const logoutDialog = page.getByRole('dialog', { name: 'Đăng xuất khỏi GROUPSYNC?' });
    await expect(logoutDialog).toHaveCount(1);
    await logoutDialog.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login(page, 'Quản trị viên');
    await expect(page.getByRole('heading', { name: 'Tổng quan quản trị', level: 1 })).toBeVisible();
    await expectFitsViewport(page, 'Tổng quan quản trị');
    await checkScreen('/admin/users', /Quản lý người dùng/);
    expect(await focusedSearchStyle(page.getByRole('searchbox'), theme)).toEqual(calendarSearch);
    const userPagination = page.getByRole('navigation', { name: 'Phân trang' });
    await expect(userPagination.getByText('1–5 / 7 mục')).toBeVisible();
    await expect(userPagination.getByRole('button', { name: 'Trước' })).toBeDisabled();
    await userPagination.getByRole('button', { name: 'Sau' }).click();
    await expect(userPagination.getByText('6–7 / 7 mục')).toBeVisible();
    await expect(userPagination.getByRole('button', { name: 'Sau' })).toBeDisabled();
    const statusSelect = page.getByRole('combobox', { name: 'Lọc người dùng theo trạng thái' });
    await statusSelect.selectOption('LOCKED');
    await expect(page.getByRole('link', { name: /Lan Anh/ })).toBeVisible();
    await expect(userPagination).toHaveCount(0);
    await statusSelect.selectOption('');
    await userPagination.getByRole('button', { name: 'Sau' }).click();
    await page.getByRole('link', { name: /Minh Nguyễn/ }).click();
    await expect(page).toHaveURL(/\/admin\/users\/1$/);
    await expect(page.getByRole('heading', { name: 'Minh Nguyễn', level: 1 })).toBeVisible();
    await expectFitsViewport(page, 'Chi tiết người dùng');
    await checkScreen('/admin/groups', /Quản lý nhóm/);
    await page.getByRole('link', { name: /GROUPSYNC Dev Team/ }).click();
    await expect(page).toHaveURL(/\/admin\/groups\/1$/);
    await expect(page.getByRole('heading', { name: 'GROUPSYNC Dev Team', level: 1 })).toBeVisible();
    await expectFitsViewport(page, 'Chi tiết nhóm');
    await checkScreen('/admin/audit-logs', /Nhật ký quản trị/);
    await checkScreen('/admin/ai-usage', /Mức sử dụng AI/);
    const usageChart = page.locator('.recharts-bar').first();
    await usageChart.locator('.recharts-bar-rectangle path').first().hover();
    await expect(page.locator('path.recharts-tooltip-cursor')).toHaveCSS(
      'fill',
      theme === 'dark' ? 'rgb(44, 44, 49)' : 'rgb(240, 240, 244)',
    );
    await expect(
      page.locator('.recharts-legend-wrapper').getByText('Phương án dự phòng'),
    ).toBeVisible();
    await checkScreen('/admin/health', /Trạng thái dịch vụ/);
    await checkScreen('/admin/feedbacks', /Phản hồi Pilot/);
    expect(pageErrors).toEqual([]);
  });
}
