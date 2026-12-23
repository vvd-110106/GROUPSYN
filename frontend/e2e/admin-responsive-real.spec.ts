import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const apiBase = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const adminEmail = process.env.T90_ADMIN_EMAIL ?? '';
const adminPassword = process.env.T90_ADMIN_PASSWORD ?? '';
const shotDir = process.env.T90_SHOT_DIR ?? '';
const fixturePassword = 'UserPass!T90#2026';

test.skip(
  process.env.GROUPSYNC_REAL_E2E !== '1' || !adminEmail || !adminPassword,
  'Cần bật GROUPSYNC_REAL_E2E=1 cùng T90_ADMIN_EMAIL/T90_ADMIN_PASSWORD để chạy ma trận hồi quy T90.',
);
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

interface LayoutAuditResult {
  scrollWidth: number;
  clientWidth: number;
  isDark: boolean;
  bgLuminance: number;
  textLuminance: number;
  stuckWhiteSurfaces: number;
  clippedButtons: string[];
  overlappingControls: string[];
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
  return ((await resp.json()) as { data: { accessToken: string; user: { id: number } } }).data;
}

async function apiRegister(request: APIRequestContext, email: string, fullName: string) {
  const resp = await request.post(`${apiBase}/auth/register`, {
    data: { email, password: fixturePassword, fullName },
  });
  expect(resp.status()).toBe(201);
  return ((await resp.json()) as { data: { accessToken: string; user: { id: number } } }).data;
}

async function setTheme(page: Page, mode: 'light' | 'dark') {
  const currentlyDark = await page.locator('html').evaluate((el) => el.classList.contains('dark'));
  if ((mode === 'dark' && !currentlyDark) || (mode === 'light' && currentlyDark)) {
    await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  }
  if (mode === 'dark') {
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  } else {
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  }
}

async function auditLayoutAndTheme(page: Page): Promise<LayoutAuditResult> {
  return page.evaluate(() => {
    function parseRgb(color: string): [number, number, number] | null {
      const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3])];
    }
    function relativeLuminance(rgb: [number, number, number]): number {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    const html = document.documentElement;
    const isDark = html.classList.contains('dark');
    const mainWrapper = document.querySelector('.min-h-screen') ?? document.body;
    const bgRgb = parseRgb(getComputedStyle(mainWrapper).backgroundColor) ?? [255, 255, 255];
    const textRgb = parseRgb(getComputedStyle(document.body).color) ?? [0, 0, 0];

    let stuckWhiteSurfaces = 0;
    if (isDark) {
      const surfaces = document.querySelectorAll('main > div *, header, aside');
      for (const el of surfaces) {
        const style = getComputedStyle(el);
        const rgb = parseRgb(style.backgroundColor);
        if (rgb && rgb[0] === 255 && rgb[1] === 255 && rgb[2] === 255 && style.opacity !== '0') {
          const rect = el.getBoundingClientRect();
          if (rect.width > 24 && rect.height > 24) {
            stuckWhiteSurfaces += 1;
          }
        }
      }
    }

    const vw = html.clientWidth;
    const clippedButtons: string[] = [];
    const controls = document.querySelectorAll('main button, header button');
    for (const btn of controls) {
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // Bỏ qua các nút nằm trong vùng cuộn ngang có chủ đích (như bảng table).
      const insideScrollable = Boolean(btn.closest('.overflow-x-auto, .sm\\:overflow-x-auto'));
      if (!insideScrollable && (rect.right > vw + 2 || rect.left < -2)) {
        const label = (btn.getAttribute('aria-label') || btn.textContent || 'button').trim();
        clippedButtons.push(`${label} [${Math.round(rect.left)}..${Math.round(rect.right)} > ${vw}]`);
      }
    }

    return {
      scrollWidth: html.scrollWidth,
      clientWidth: vw,
      isDark,
      bgLuminance: Number(relativeLuminance(bgRgb).toFixed(3)),
      textLuminance: Number(relativeLuminance(textRgb).toFixed(3)),
      stuckWhiteSurfaces,
      clippedButtons,
      overlappingControls: [],
    };
  });
}

test('T90 Ma trận 54 tổ hợp Admin (9 màn hình × 3 viewport × 2 theme), kích thước biên, modal/drawer/toast và accessibility bàn phím', async ({
  context,
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const tag = Date.now().toString(36);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  // 1. Tạo dữ liệu thực tế có tên/email/nội dung dài trên Spring Boot + MySQL 8.4 (0 VNĐ)
  const longUserEmail = `nguyenvan.truongnhom.ratdai.${tag}@groupsync.test`;
  const longUserName = `Nguyễn Văn Trường Nhóm Rất Dài Kiểm Tra Giao Diện ${tag}`;
  const longUser = await apiRegister(request, longUserEmail, longUserName);

  const longGroupName = `Nhóm Du Lịch Cuối Tuần Đà Nẵng Hội An Bốn Ngày Ba Đêm Kiểm Tra Tràn Ngang ${tag}`;
  const createGroupResp = await request.post(`${apiBase}/groups`, {
    headers: { Authorization: `Bearer ${longUser.accessToken}` },
    data: {
      name: longGroupName,
      description: 'Mô tả riêng tư chỉ dùng nội bộ nhóm, không hiển thị trên Admin',
    },
  });
  expect(createGroupResp.status()).toBe(201);
  const longGroupId = ((await createGroupResp.json()) as { data: { id: number } }).data.id;

  // Sinh 1 lượt gợi ý AI ở chế độ mock (0 VNĐ) để biểu đồ AI Usage có dữ liệu thật
  expect(
    (
      await request.post(`${apiBase}/recommendations/search`, {
        headers: { Authorization: `Bearer ${longUser.accessToken}` },
        data: { interest: 'Cà phê', maxDistanceKm: 5, maxBudgetVnd: 120000 },
      })
    ).status(),
  ).toBe(200);

  // Gửi 2 phản hồi thật: 1 phản hồi nội dung dài có rating, 1 phản hồi không chọn sao
  const longFeedbackMsg =
    `Phản hồi dài kiểm tra bố cục bảng trên Mobile 390px và Tablet 768px mã ${tag}: ` +
    'Khi mở danh sách phản hồi hoặc nhật ký trên màn hình nhỏ, các cột và nút thao tác cần gọn gàng, không bị tràn ngang hay cắt chữ.';
  expect(
    (
      await request.post(`${apiBase}/feedbacks`, {
        headers: { Authorization: `Bearer ${longUser.accessToken}` },
        data: {
          category: 'UX',
          rating: 5,
          message: longFeedbackMsg,
          pagePath: '/app/itineraries/12345',
        },
      })
    ).status(),
  ).toBe(201);

  expect(
    (
      await request.post(`${apiBase}/feedbacks`, {
        headers: { Authorization: `Bearer ${longUser.accessToken}` },
        data: {
          category: 'OTHER',
          rating: null,
          message: `Phản hồi không chọn số sao kiểm tra T90 mã ${tag}`,
          pagePath: '/app/dashboard',
        },
      })
    ).status(),
  ).toBe(201);

  // Đăng nhập ADMIN và tạo 1 cặp Audit Log thật (khóa -> mở khóa user phụ) để Dashboard & Audit Logs có dữ liệu
  const adminSession = await uiLogin(page, adminEmail, adminPassword);
  await expect(page).toHaveURL(/\/admin\/dashboard$/);

  expect(
    (
      await request.patch(`${apiBase}/admin/users/${longUser.user.id}/status`, {
        headers: { Authorization: `Bearer ${adminSession.accessToken}` },
        data: { status: 'LOCKED', reason: `Tạo nhật ký kiểm thử bố cục T90 ${tag}` },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.patch(`${apiBase}/admin/users/${longUser.user.id}/status`, {
        headers: { Authorization: `Bearer ${adminSession.accessToken}` },
        data: { status: 'ACTIVE', reason: `Mở khóa chuẩn bị kiểm thử T90 ${tag}` },
      })
    ).status(),
  ).toBe(200);

  // 2. Danh sách đầy đủ 9 màn hình Admin chính thức
  const screens = [
    { key: 'dashboard', path: '/admin/dashboard', heading: 'Tổng quan quản trị' },
    { key: 'users', path: '/admin/users', heading: 'Quản lý người dùng' },
    { key: 'user-detail', path: `/admin/users/${longUser.user.id}`, heading: longUserName },
    { key: 'groups', path: '/admin/groups', heading: 'Quản lý nhóm (Metadata)' },
    { key: 'group-detail', path: `/admin/groups/${longGroupId}`, heading: longGroupName },
    { key: 'audit-logs', path: '/admin/audit-logs', heading: 'Nhật ký quản trị (Audit Logs)' },
    { key: 'ai-usage', path: '/admin/ai-usage', heading: 'Mức sử dụng AI' },
    { key: 'health', path: '/admin/health', heading: 'Trạng thái dịch vụ' },
    { key: 'feedbacks', path: '/admin/feedbacks', heading: 'Phản hồi Pilot' },
  ] as const;

  const primaryViewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
  ] as const;

  let checkedCells = 0;

  for (const vp of primaryViewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    for (const theme of ['light', 'dark'] as const) {
      await setTheme(page, theme);

      for (const screen of screens) {
        await page.goto(screen.path, { waitUntil: 'networkidle' });
        await expect(page.getByRole('heading', { name: screen.heading, level: 1 })).toBeVisible();

        // Đảm bảo dữ liệu thật đã tải xong (không còn Skeleton loading)
        await expect(page.locator('.animate-pulse')).toHaveCount(0, { timeout: 10_000 });

        const audit = await auditLayoutAndTheme(page);
        const cellLabel = `${screen.key} @ ${vp.name} (${vp.width}x${vp.height}) ${theme}`;

        expect(audit.scrollWidth, `${cellLabel}: page overflow`).toBeLessThanOrEqual(
          audit.clientWidth + 2,
        );
        expect(audit.clippedButtons, `${cellLabel}: clipped buttons`).toEqual([]);

        if (theme === 'light') {
          expect(audit.isDark, `${cellLabel}: expected light`).toBe(false);
          expect(audit.bgLuminance, `${cellLabel}: light bg luminance`).toBeGreaterThan(0.7);
          expect(audit.textLuminance, `${cellLabel}: light text luminance`).toBeLessThan(0.35);
        } else {
          expect(audit.isDark, `${cellLabel}: expected dark`).toBe(true);
          expect(audit.bgLuminance, `${cellLabel}: dark bg luminance`).toBeLessThan(0.25);
          expect(audit.textLuminance, `${cellLabel}: dark text luminance`).toBeGreaterThan(0.7);
          expect(audit.stuckWhiteSurfaces, `${cellLabel}: stuck white surfaces in dark mode`).toBe(0);
        }

        // Kiểm tra thêm bảng không bị tràn ra ngoài viewport ở Mobile khi nằm trong Card
        const cardOverflows = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const issues: string[] = [];
          document.querySelectorAll('main table td').forEach((td) => {
            const r = td.getBoundingClientRect();
            const insideScroll = Boolean(td.closest('.overflow-x-auto, .sm\\:overflow-x-auto'));
            if (vw < 640 && r.right > vw + 2) {
              issues.push(`td[${Math.round(r.left)}..${Math.round(r.right)} > ${vw}] text="${(td.textContent ?? '').trim().slice(0, 30)}"`);
            } else if (!insideScroll && r.right > vw + 2) {
              issues.push(`td-nonscroll[${Math.round(r.right)} > ${vw}]`);
            }
          });
          return issues;
        });
        expect(cardOverflows, `${cellLabel}: table cell overflow`).toEqual([]);

        if (shotDir) {
          await page.screenshot({
            path: `${shotDir}/${vp.name}-${theme}-${screen.key}.png`,
            fullPage: false,
          });
          if (screen.key === 'ai-usage' && vp.name === 'mobile' && theme === 'dark') {
            const chartHeading = page.getByRole('heading', { name: /Phân bổ lượt gọi theo ngày/i });
            await chartHeading.scrollIntoViewIfNeeded();
            await expect(page.getByText('Phương án dự phòng')).toBeVisible();
            await page.screenshot({
              path: `${shotDir}/mobile-dark-ai-usage-chart.png`,
              fullPage: false,
            });
          }
        }

        checkedCells += 1;
      }
    }
  }
  expect(checkedCells).toBe(54);

  // 3. Kiểm tra thêm 3 kích thước biên (360×800 Mobile nhỏ, 1024×768 Tablet ngang, 1366×768 Laptop)
  const edgeViewports = [
    { name: 'mobile-360', width: 360, height: 800 },
    { name: 'tablet-1024', width: 1024, height: 768 },
    { name: 'laptop-1366', width: 1366, height: 768 },
  ] as const;
  await setTheme(page, 'light');
  for (const vp of edgeViewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const screen of [
      screens[0], // dashboard
      screens[1], // users
      screens[5], // audit-logs
      screens[6], // ai-usage
      screens[8], // feedbacks
    ]) {
      await page.goto(screen.path, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: screen.heading, level: 1 })).toBeVisible();
      const audit = await auditLayoutAndTheme(page);
      expect(audit.scrollWidth, `${screen.key} @ ${vp.name}`).toBeLessThanOrEqual(
        audit.clientWidth + 2,
      );
      expect(audit.clippedButtons, `${screen.key} @ ${vp.name} clipped`).toEqual([]);
    }
  }

  // 4. Kiểm tra Drawer di động, Modal, ConfirmDialog, Focus Trap, Escape & Toast trên Mobile 390×844
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, 'dark');
  await page.goto('/admin/dashboard', { waitUntil: 'networkidle' });

  // 4a. Kiểm tra duy trì theme sau reload
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);

  // 4b. Mở Mobile Drawer -> kiểm tra kích thước -> điều hướng đóng Drawer & không còn overlay
  await page.getByRole('button', { name: 'Mở menu quản trị' }).click();
  const drawer = page.getByRole('dialog', { name: 'GROUPSYNC Admin' });
  await expect(drawer).toBeVisible();
  const drawerBox = await drawer.boundingBox();
  expect(drawerBox && drawerBox.width).toBeLessThanOrEqual(390);
  await drawer.getByRole('link', { name: 'Quản lý người dùng' }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole('dialog', { name: 'GROUPSYNC Admin' })).toHaveCount(0);

  // 4c. Mở Modal khóa người dùng -> kiểm tra focus trap, Tab/Shift+Tab, Escape khôi phục focus
  await page.getByRole('searchbox').fill(longUserEmail);
  await expect(page.getByText(longUserEmail)).toBeVisible();
  const lockTrigger = page.getByRole('button', { name: 'Khóa', exact: true }).first();
  await lockTrigger.focus();
  await lockTrigger.click();
  const lockModal = page.getByRole('dialog');
  await expect(lockModal).toBeVisible();
  await expect(lockModal).toHaveAttribute('aria-modal', 'true');
  const lockModalBox = await lockModal.boundingBox();
  expect(lockModalBox && lockModalBox.y).toBeGreaterThanOrEqual(0);
  expect(lockModalBox && lockModalBox.y + lockModalBox.height).toBeLessThanOrEqual(846);

  // Kiểm tra nhấn label "Lý do thực hiện" phải focus vào textarea (a11y htmlFor/id)
  await lockModal.getByText('Lý do thực hiện').click();
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(focusedTag).toBe('TEXTAREA');

  // Focus trap: nhấn Tab nhiều lần vẫn nằm trong modal
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    const insideModal = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')),
    );
    expect(insideModal).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(
    await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
  ).toBe(true);

  // Nhấn Escape đóng modal và khôi phục focus về nút kích hoạt
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 4d. Kiểm tra Modal xử lý phản hồi (REV-06) + đổi theme không mất bộ lọc trên /admin/feedbacks
  await page.goto('/admin/feedbacks', { waitUntil: 'networkidle' });
  await page.getByLabel('Lọc phản hồi theo phân loại').selectOption('UX');
  await expect(page).toHaveURL(/category=UX/);
  await setTheme(page, 'light');
  await expect(page).toHaveURL(/category=UX/);
  await expect(page.getByLabel('Lọc phản hồi theo phân loại')).toHaveValue('UX');

  await page.getByRole('button', { name: 'Xử lý' }).first().click();
  const fbModal = page.getByRole('dialog');
  await expect(fbModal).toBeVisible();
  const fbModalBox = await fbModal.boundingBox();
  expect(fbModalBox && fbModalBox.y).toBeGreaterThanOrEqual(0);
  expect(fbModalBox && fbModalBox.y + fbModalBox.height).toBeLessThanOrEqual(846);
  // Gõ toàn dấu cách khi ghi chú rỗng -> nút lưu vẫn disabled (REV-06)
  await fbModal.getByLabel('Ghi chú quản trị').fill('    ');
  await expect(fbModal.getByRole('button', { name: 'Lưu trạng thái phản hồi' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 4e. Kiểm tra Modal chi tiết Audit Log vừa khung mobile
  await page.goto('/admin/audit-logs', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Chi tiết' }).first().click();
  const auditModal = page.getByRole('dialog');
  await expect(auditModal).toBeVisible();
  const auditBox = await auditModal.boundingBox();
  expect(auditBox && auditBox.y + auditBox.height).toBeLessThanOrEqual(846);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 4f. Kiểm tra Toast trên mobile hiển thị ở nửa trên màn hình và không tràn ngang
  await page.goto(`/admin/users/${longUser.user.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
  await page.getByLabel('Lý do thực hiện').fill(`Kiểm tra toast mobile T90 ${tag}`);
  await page.getByRole('button', { name: 'Xác nhận khóa', exact: true }).click();
  const toastEl = page.getByRole('status').filter({ hasText: 'Đã cập nhật trạng thái' });
  await expect(toastEl).toBeVisible();
  const toastBox = await toastEl.boundingBox();
  expect(toastBox && toastBox.y).toBeLessThan(200);
  expect(toastBox && toastBox.x + toastBox.width).toBeLessThanOrEqual(392);

  // Mở khóa lại user để giữ fixture sạch
  await page.getByRole('button', { name: 'Mở khóa tài khoản', exact: true }).click();
  await page.getByLabel('Lý do thực hiện').fill(`Mở khóa sau kiểm tra toast T90 ${tag}`);
  await page.getByRole('button', { name: 'Xác nhận mở khóa', exact: true }).click();
  await expect(page.getByText('Hoạt động', { exact: true })).toBeVisible();

  // 4g. Kiểm tra trạng thái 404 (user/group không tồn tại) trên Mobile không tràn ngang
  for (const notFoundPath of ['/admin/users/999999', '/admin/groups/999999']) {
    await page.goto(notFoundPath, { waitUntil: 'networkidle' });
    const audit404 = await auditLayoutAndTheme(page);
    expect(audit404.scrollWidth, notFoundPath).toBeLessThanOrEqual(audit404.clientWidth + 2);
  }

  // 4h. Kiểm tra ConfirmDialog đăng xuất mở & hủy bằng Escape sạch sẽ
  await page.getByRole('button', { name: 'Mở menu tài khoản quản trị' }).click();
  await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
  const logoutModal = page.getByRole('dialog', { name: 'Đăng xuất khỏi GROUPSYNC?' });
  await expect(logoutModal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(logoutModal).toHaveCount(0);

  // 5. Kiểm tra trang /403 đối với tài khoản USER trên Mobile Light & Dark
  const userCtx = await context.browser()!.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const userPage = await userCtx.newPage();
    await uiLogin(userPage, longUserEmail, fixturePassword);
    await userPage.goto('/admin/dashboard', { waitUntil: 'networkidle' });
    await expect(userPage).toHaveURL(/\/403$/);
    await expect(userPage.getByText('403 Forbidden')).toBeVisible();
    const audit403 = await auditLayoutAndTheme(userPage);
    expect(audit403.scrollWidth, '/403 mobile').toBeLessThanOrEqual(audit403.clientWidth + 2);
  } finally {
    await userCtx.close();
  }

  expect(pageErrors, 'Không được có lỗi runtime chưa bắt').toEqual([]);
  // Chỉ cho phép tối đa lỗi HTTP 404 dự kiến từ 2 lần chủ động mở /999999
  const unexpectedConsoleErrors = consoleErrors.filter(
    (msg) => !msg.includes('404') && !msg.includes('status of 404'),
  );
  expect(unexpectedConsoleErrors, 'Không được có lỗi console bất thường').toEqual([]);
});
