import { http, passthrough } from 'msw';
import { setupWorker } from 'msw/browser';
import { env } from '@/app/env';
import { handlers } from '@/mocks/handlers';

const realModules = env.mockPassthrough;
const realAuthHandlers = realModules.includes('auth')
  ? [
      ...['login', 'register', 'refresh', 'logout', 'forgot-password', 'verify-reset-code', 'reset-password'].map((action) =>
        http.post(`${env.apiBaseUrl}/auth/${action}`, () => passthrough()),
      ),
      http.get(`${env.apiBaseUrl}/users/me`, () => passthrough()),
      http.put(`${env.apiBaseUrl}/users/me`, () => passthrough()),
      http.put(`${env.apiBaseUrl}/users/me/password`, () => passthrough()),
    ]
  : [];

const realCalendarHandlers = realModules.includes('calendar')
  ? [
      http.all(`${env.apiBaseUrl}/events`, () => passthrough()),
      http.all(`${env.apiBaseUrl}/events/:id`, () => passthrough()),
      http.all(`${env.apiBaseUrl}/shares`, () => passthrough()),
      http.delete(`${env.apiBaseUrl}/shares/:id`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/public/shares/:token`, ({ params }) => {
        if (params.token !== 'demo-share-token') return passthrough();
      }),
      http.get(`${env.apiBaseUrl}/public/shares/:token/ics`, ({ params }) => {
        if (params.token !== 'demo-share-token') return passthrough();
      }),
    ]
  : [];

const realGroupHandlers = realModules.includes('groups')
  ? [
      http.all(`${env.apiBaseUrl}/groups`, () => passthrough()),
      http.all(`${env.apiBaseUrl}/groups/:id`, () => passthrough()),
      http.post(`${env.apiBaseUrl}/groups/:id/leave`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/groups/:id/members`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/groups/:id/common-slots`, () => passthrough()),
      http.put(`${env.apiBaseUrl}/groups/:id/availability`, () => passthrough()),
      http.all(`${env.apiBaseUrl}/groups/:id/polls`, () => passthrough()),
      http.all(`${env.apiBaseUrl}/polls/:id/:action`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/public/polls/:id`, () => passthrough()),
      http.post(`${env.apiBaseUrl}/public/polls/:id/session`, () => passthrough()),
      http.delete(`${env.apiBaseUrl}/groups/:id/members/:userId`, () => passthrough()),
      http.all(`${env.apiBaseUrl}/groups/:id/invites`, () => passthrough()),
      http.delete(`${env.apiBaseUrl}/groups/:id/invites/:inviteId`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/public/invites/:token`, () => passthrough()),
      http.post(`${env.apiBaseUrl}/public/invites/:token/accept`, () => passthrough()),
    ]
  : [];

const realAdminUsersHandlers = realModules.includes('admin-users')
  ? [
      http.get(`${env.apiBaseUrl}/admin/users`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/users/:id`, () => passthrough()),
      http.patch(`${env.apiBaseUrl}/admin/users/:id/status`, () => passthrough()),
    ]
  : [];

const realAdminOpsHandlers = realModules.includes('admin-ops')
  ? [
      http.get(`${env.apiBaseUrl}/admin/dashboard`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/groups`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/groups/:id`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/audit-logs`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/ai-usage`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/health`, () => passthrough()),
      http.get(`${env.apiBaseUrl}/admin/feedbacks`, () => passthrough()),
      http.patch(`${env.apiBaseUrl}/admin/feedbacks/:id`, () => passthrough()),
      http.post(`${env.apiBaseUrl}/feedbacks`, () => passthrough()),
      http.post(`${env.apiBaseUrl}/feedback`, () => passthrough()),
    ]
  : [];

export const worker = setupWorker(
  ...realAuthHandlers,
  ...realCalendarHandlers,
  ...realGroupHandlers,
  ...realAdminUsersHandlers,
  ...realAdminOpsHandlers,
  ...(realModules.includes('recommendations')
    ? [http.post(`${env.apiBaseUrl}/recommendations/search`, () => passthrough())] : []),
  ...(realModules.includes('itineraries') ? [
    http.all(`${env.apiBaseUrl}/itineraries`, () => passthrough()),
    http.post(`${env.apiBaseUrl}/itineraries/generate`, () => passthrough()),
    http.all(`${env.apiBaseUrl}/itineraries/:id`, () => passthrough()),
    http.post(`${env.apiBaseUrl}/itineraries/:id/items`, () => passthrough()),
    http.all(`${env.apiBaseUrl}/itineraries/:id/items/:itemId`, () => passthrough()),
    http.patch(`${env.apiBaseUrl}/itineraries/:id/items/:itemId/lock`, () => passthrough()),
    http.post(`${env.apiBaseUrl}/itineraries/:id/regenerate`, () => passthrough()),
  ] : []),
  ...(realModules.length > 0 ? [
    http.all(`${env.apiBaseUrl}/itineraries/:id/budget`, () => passthrough()),
    http.all(`${env.apiBaseUrl}/itineraries/:id/budget/items`, () => passthrough()),
    http.all(`${env.apiBaseUrl}/itineraries/:id/budget/items/:itemId`, () => passthrough()),
    http.get(`${env.apiBaseUrl}/notifications`, () => passthrough()),
    http.patch(`${env.apiBaseUrl}/notifications/:id/read`, () => passthrough()),
    http.patch(`${env.apiBaseUrl}/notifications/read-all`, () => passthrough()),
  ] : []),
  ...handlers,
);
