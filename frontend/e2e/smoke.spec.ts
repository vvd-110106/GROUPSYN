import { expect, test } from '@playwright/test';

test('landing page loads, switches preview tabs, and toggles theme', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('GROUPSYNC — Trang giới thiệu')).toBeVisible();
  await page.getByRole('button', { name: 'Giờ rảnh nhóm' }).click();
  await expect(page.getByText('Khung giờ rảnh chung tối ưu')).toBeVisible();
  await page.getByRole('button', { name: /chuyển giao diện sáng tối/i }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('user full MVP + F35/F36 flows work without console errors or horizontal overflow', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Người dùng', exact: true }).click();
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await expect(page.getByText('Tiếp theo hôm nay')).toBeVisible();

  const dashOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
  );
  expect(dashOverflow).toBe(false);

  // Kiểm tra Command Palette (Ctrl+K)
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
  await expect(page.getByText('Đề xuất thời gian di chuyển')).toBeVisible();
  await expect(page.getByText('Nhắc trước giờ nên xuất phát')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/app/groups/1');
  await expect(page.getByRole('heading', { name: 'GROUPSYNC Dev Team' })).toBeVisible();
  await page.getByRole('tab', { name: 'Giờ rảnh & Heatmap' }).click();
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
  await expect(page.getByText(/Di chuyển .* km/).first()).toBeVisible();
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

  expect(consoleErrors).toEqual([]);
});

test('admin portal flows work without console errors or horizontal overflow', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('/login');
  await page.getByRole('button', { name: 'Quản trị viên', exact: true }).click();
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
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
  await expect(page.getByRole('heading', { name: /Giám sát AI Usage/ })).toBeVisible();

  await page.goto('/admin/health');
  await expect(page.getByRole('heading', { name: 'Trạng thái dịch vụ' })).toBeVisible();

  await page.goto('/admin/feedbacks');
  await expect(page.getByRole('heading', { name: 'Phản hồi Pilot' })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
