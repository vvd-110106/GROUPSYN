import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { env } from '@/app/env';
import { AppProviders } from '@/app/providers/AppProviders';
import { ItineraryDetailPage } from '@/features/itinerary/ItineraryDetailPage';

const planUrl = `${env.apiBaseUrl}/itineraries/42`;
const server = setupServer(
  http.get(planUrl, () => HttpResponse.json({
    data: { id: 42, title: 'Đi chơi', status: 'DRAFT', canConfirm: true, items: [] },
  })),
  http.get(`${planUrl}/budget`, () => HttpResponse.json({
    data: { itineraryId: 42, budgetLimit: 0, participantCount: 1, totalEstimated: 0, totalActual: 0,
      overBudget: false, remainingVnd: 0, excessVnd: 0, usagePercent: null, perPersonEstimated: 0, items: [] },
  })),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

async function openBudget() {
  const user = userEvent.setup();
  render(
    <AppProviders>
      <MemoryRouter initialEntries={['/itineraries/42']}>
        <Routes>
          <Route path="/itineraries/:itineraryId" element={<ItineraryDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
  await user.click(await screen.findByRole('tab', { name: 'Ngân sách' }));
  return user;
}

it('tải lại ngân sách khi kết nối được khôi phục và xử lý hạn mức 0', async () => {
  server.use(http.get(`${planUrl}/budget`, () => HttpResponse.json(
    { error: { message: 'Tạm thời chưa tải được ngân sách.' } }, { status: 503 },
  ), { once: true }));
  const user = await openBudget();
  await user.click(await screen.findByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByText('Chưa có khoản chi.')).toBeVisible();
  expect(screen.getByText(/Hạn mức bằng 0/)).toBeVisible();
});

it('chặn số lẻ và giữ nội dung để sửa khi máy chủ từ chối khoản chi', async () => {
  let requests = 0;
  server.use(http.post(`${planUrl}/budget/items`, () => {
    requests++;
    return HttpResponse.json({ error: { message: 'Tổng ngân sách vượt phạm vi VND hỗ trợ.' } }, { status: 400 });
  }));
  const user = await openBudget();
  await user.click(await screen.findByRole('button', { name: 'Thêm khoản chi' }));
  const form = within(screen.getByRole('dialog'));
  const title = form.getByLabelText(/Tên hạng mục/);
  const estimate = form.getByLabelText(/Chi phí dự kiến/);
  await user.type(title, 'Vé xe');
  await user.type(estimate, '1.5');
  const submit = form.getByRole('button', { name: 'Thêm khoản chi' });
  await user.click(submit);
  expect(form.getByText(/số nguyên/)).toBeVisible();
  expect(requests).toBe(0);
  await user.clear(estimate);
  await user.type(estimate, '20000');
  await user.click(submit);
  expect(await form.findByText(/vượt phạm vi VND/)).toBeVisible();
  expect(requests).toBe(1);
  expect(title).toHaveValue('Vé xe');
  expect(estimate).toHaveValue('20000');
});
