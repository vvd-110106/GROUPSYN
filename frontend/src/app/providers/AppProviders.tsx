import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axios from 'axios';
import { useEffect, useState, type ReactNode } from 'react';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { ToastProvider } from '@/components/feedback/ToastProvider';
import { ThemeProvider } from '@/app/providers/ThemeProvider';
import { useAuthStore } from '@/stores/authStore';

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (failureCount, error) => !axios.isCancel(error) && failureCount < 1,
            refetchOnWindowFocus: false,
            staleTime: 30_000,
          },
        },
      }),
  );

  // Hủy request đang chạy và xóa sạch cache React Query ngay khi đổi tài khoản, đăng xuất hoặc hết phiên.
  useEffect(() => {
    return useAuthStore.subscribe((state, prev) => {
      if (state.sessionVersion === prev.sessionVersion) return;
      void queryClient.cancelQueries();
      if (state.isAuthenticated) {
        queryClient.removeQueries({ type: 'inactive' });
        void queryClient.resetQueries();
      } else {
        queryClient.clear();
      }
    });
  }, [queryClient]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
