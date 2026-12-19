import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { useAuthStore } from '@/stores/authStore';

const endpoint = `${env.apiBaseUrl}/notifications`;
const item = { id: 1, title: 'Nhắc lịch sự kiện', body: 'Lịch riêng của An', read: false,
  type: 'EVENT_REMINDER', referenceType: 'EVENT', referenceId: 8, createdAt: '2026-12-18T03:00:00Z' };
const server = setupServer(http.get(endpoint, ({ request }) => {
  const items = request.headers.get('authorization') === 'Bearer account-1' ? [item] : [];
  return HttpResponse.json({ data: { items, totalItems: items.length, unreadCount: items.length, hasNext: false } });
}));
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());
afterEach(() => {
  server.resetHandlers();
  act(() => useAuthStore.getState().clearSession());
});

function login(id: number) {
  useAuthStore.getState().setSession({ id, email: 'user@example.test', fullName: 'An',
    role: 'USER', timezone: 'Asia/Ho_Chi_Minh' }, `account-${id}`);
}

function openInbox() {
  login(1);
  render(<AppProviders><MemoryRouter><NotificationsPage /></MemoryRouter></AppProviders>);
  return userEvent.setup();
}

it('cho thử lại sau lỗi tải và giữ trạng thái chưa đọc khi PATCH thất bại', async () => {
  const fail = () => HttpResponse.json({ error: { message: 'Tạm thời gián đoạn' } }, { status: 503 });
  server.use(http.get(endpoint, fail, { once: true }), http.patch(`${endpoint}/1/read`, fail));
  const user = openInbox();
  await user.click(await screen.findByRole('button', { name: 'Thử lại' }));
  await user.click(await screen.findByRole('button', { name: 'Đánh dấu đã đọc' }));
  expect(await screen.findByText('Không thể cập nhật thông báo. Vui lòng thử lại.')).toBeVisible();
  expect(screen.getByText('Chưa đọc (1)')).toBeVisible();
});

it('tìm được thông báo chưa đọc ngay cả khi nằm sau 20 mục đầu', async () => {
  const older = { ...item, id: 21, body: 'Lời nhắc cũ chưa đọc' };
  const recent = Array.from({ length: 20 }, (_, i) => ({ ...item, id: i + 1, read: true }));
  server.use(http.get(endpoint, ({ request }) => {
    const params = new URL(request.url).searchParams;
    const unread = params.get('unreadOnly') === 'true';
    const firstPage = !unread && params.get('page') === '0';
    return HttpResponse.json({ data: { items: firstPage ? recent : [older], totalItems: unread ? 1 : 21,
      unreadCount: 1, hasNext: firstPage } });
  }));
  const user = openInbox();
  await user.click(await screen.findByRole('tab', { name: 'Chưa đọc (1)' }));
  expect(await screen.findByText(older.body)).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'Tất cả (21)' }));
  await user.click(await screen.findByRole('button', { name: 'Xem thêm thông báo' }));
  expect(await screen.findByText(older.body)).toBeVisible();
  expect(screen.getAllByText(item.body)).toHaveLength(20);
});

it('giữ chi tiết khi đã đọc và đóng khi đổi tài khoản', async () => {
  let read = false;
  server.use(
    http.patch(`${endpoint}/1/read`, () => {
      read = true;
      return HttpResponse.json({ data: { id: 1 } });
    }),
    http.get(endpoint, ({ request }) => {
      const unread = new URL(request.url).searchParams.get('unreadOnly') === 'true';
      const items = unread && read ? [] : [{ ...item, read }];
      return HttpResponse.json({ data: { items, totalItems: items.length, unreadCount: read ? 0 : 1, hasNext: false } });
    }),
  );
  const user = openInbox();
  await user.click(await screen.findByRole('tab', { name: 'Chưa đọc (1)' }));
  await user.click(await screen.findByRole('button', { name: 'Chi tiết' }));
  await screen.findByText('Chưa đọc (0)');
  expect(screen.getByRole('dialog')).toBeVisible();
  act(() => login(2));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('đổi tài khoản không hiển thị dữ liệu đã lưu trong bộ nhớ của người trước', async () => {
  openInbox();
  expect(await screen.findByText(item.body)).toBeVisible();
  act(() => login(2));
  expect(screen.queryByText(item.body)).not.toBeInTheDocument();
  expect(await screen.findByText('Không có thông báo nào')).toBeVisible();
});
