import { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { RoleRoute } from '@/app/router/RoleRoute';
import { GlobalLoader } from '@/components/feedback/GlobalLoader';
import { ROUTES } from '@/constants/routes';
import { AdminAiUsagePage } from '@/features/admin/AdminAiUsagePage';
import { AdminAuditLogsPage } from '@/features/admin/AdminAuditLogsPage';
import { AdminDashboardPage } from '@/features/admin/AdminDashboardPage';
import { AdminFeedbacksPage } from '@/features/admin/AdminFeedbacksPage';
import { AdminGroupDetailPage } from '@/features/admin/AdminGroupDetailPage';
import { AdminGroupsPage } from '@/features/admin/AdminGroupsPage';
import { AdminHealthPage } from '@/features/admin/AdminHealthPage';
import { AdminUserDetailPage } from '@/features/admin/AdminUserDetailPage';
import { AdminUsersPage } from '@/features/admin/AdminUsersPage';
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { CalendarPage } from '@/features/calendar/CalendarPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { GroupDetailPage } from '@/features/groups/GroupDetailPage';
import { GroupsPage } from '@/features/groups/GroupsPage';
import { ItinerariesPage } from '@/features/itinerary/ItinerariesPage';
import { ItineraryDetailPage } from '@/features/itinerary/ItineraryDetailPage';
import { ItineraryNewPage } from '@/features/itinerary/ItineraryNewPage';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { DiscoverPage } from '@/features/recommendations/DiscoverPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { CalendarSharePage } from '@/features/sharing/CalendarSharePage';
import { AdminLayout } from '@/layouts/AdminLayout';
import { AuthLayout } from '@/layouts/AuthLayout';
import { GuestLayout } from '@/layouts/GuestLayout';
import { PublicLayout } from '@/layouts/PublicLayout';
import { UserLayout } from '@/layouts/UserLayout';
import { ForbiddenPage } from '@/pages/errors/ForbiddenPage';
import { NotFoundPage } from '@/pages/errors/NotFoundPage';
import { SystemErrorPage } from '@/pages/errors/SystemErrorPage';
import { GuestInvitePage } from '@/pages/guest/GuestInvitePage';
import { GuestPollPage } from '@/pages/guest/GuestPollPage';
import { LandingPage } from '@/pages/public/LandingPage';
import { SharedCalendarPage } from '@/pages/public/SharedCalendarPage';
import { env } from '@/app/env';

function previewPage(title: string, preview: React.ReactNode) {
  if (env.apiMode === 'mock') return preview;
  return (
    <section className="space-y-4">
      <h1 className="gs-page-title">{title}</h1>
      <p>Chức năng này chưa khả dụng. Dữ liệu sẽ hiển thị khi dịch vụ được kết nối.</p>
    </section>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<GlobalLoader />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path={ROUTES.LANDING} element={<LandingPage />} />
          <Route path={ROUTES.SHARED_CALENDAR} element={<SharedCalendarPage />} />
        </Route>

        <Route element={<GuestLayout />}>
          <Route path={ROUTES.GUEST_INVITE} element={<GuestInvitePage />} />
          <Route path={ROUTES.GUEST_POLL} element={<GuestPollPage />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route path={ROUTES.LOGIN} element={<LoginPage />} />
          <Route path={ROUTES.REGISTER} element={<RegisterPage />} />
          <Route path={ROUTES.FORGOT_PASSWORD} element={<ForgotPasswordPage />} />
          <Route path={ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route path={ROUTES.APP_ROOT} element={<UserLayout />}>
            <Route index element={<Navigate to={ROUTES.DASHBOARD} replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="calendar/share" element={<CalendarSharePage />} />
            <Route path="groups" element={<GroupsPage />} />
            <Route path="groups/:groupId" element={<GroupDetailPage />} />
            <Route path="discover" element={<DiscoverPage />} />
            <Route path="itineraries" element={<ItinerariesPage />} />
            <Route path="itineraries/new" element={<ItineraryNewPage />} />
            <Route path="itineraries/:itineraryId" element={<ItineraryDetailPage />} />
            <Route path="analytics" element={previewPage('Thống kê thời gian', <AnalyticsPage />)} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          <Route element={<RoleRoute allowedRoles={['ADMIN']} />}>
            <Route path={ROUTES.ADMIN_ROOT} element={<AdminLayout />}>
              <Route index element={<Navigate to={ROUTES.ADMIN_DASHBOARD} replace />} />
              <Route path="dashboard" element={previewPage('Tổng quan quản trị', <AdminDashboardPage />)} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="users/:userId" element={<AdminUserDetailPage />} />
              <Route path="groups" element={previewPage('Quản lý nhóm', <AdminGroupsPage />)} />
              <Route path="groups/:groupId" element={previewPage('Chi tiết nhóm', <AdminGroupDetailPage />)} />
              <Route path="audit-logs" element={previewPage('Nhật ký quản trị', <AdminAuditLogsPage />)} />
              <Route path="ai-usage" element={previewPage('Mức sử dụng AI', <AdminAiUsagePage />)} />
              <Route path="health" element={<AdminHealthPage />} />
              <Route path="feedbacks" element={previewPage('Phản hồi Pilot', <AdminFeedbacksPage />)} />
            </Route>
          </Route>
        </Route>

        <Route path={ROUTES.FORBIDDEN} element={<ForbiddenPage />} />
        <Route path={ROUTES.SYSTEM_ERROR} element={<SystemErrorPage />} />
        <Route path={ROUTES.NOT_FOUND} element={<NotFoundPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
