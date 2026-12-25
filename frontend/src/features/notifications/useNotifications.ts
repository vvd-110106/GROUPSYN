import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { notificationsApi } from '@/services/endpoints/notifications.api';
import { useAuthStore } from '@/stores/authStore';
import type { NotificationDto } from '@/types/notification';

export function useNotifications(poll = false) {
  const userId = useAuthStore((s) => s.user?.id);
  const version = useAuthStore((s) => s.sessionVersion);
  const queryKey = ['notifications', userId, version];
  const client = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const pendingReadIdsRef = useRef<Set<number>>(new Set());
  const readingAllRef = useRef(false);

  const query = useQuery({
    queryKey,
    enabled: !!userId,
    queryFn: ({ signal }) => notificationsApi.list(0, signal),
    refetchInterval: poll && userId ? 30_000 : false,
    refetchOnWindowFocus: Boolean(userId),
    retry: false,
    gcTime: 0,
  });

  const refresh = () => client.invalidateQueries({ queryKey });
  const onError = () => toast.error('Không thể cập nhật thông báo. Vui lòng thử lại.');
  const markRead = useMutation({
    mutationFn: async (id: number) => {
      if (pendingReadIdsRef.current.has(id)) return;
      pendingReadIdsRef.current.add(id);
      try {
        await notificationsApi.markRead(id);
      } finally {
        pendingReadIdsRef.current.delete(id);
      }
    },
    onSuccess: refresh,
    onError,
  });
  const markAllRead = useMutation({
    mutationFn: async () => {
      if (readingAllRef.current) return;
      readingAllRef.current = true;
      try {
        await notificationsApi.markAllRead();
      } finally {
        readingAllRef.current = false;
      }
    },
    onSuccess: async () => {
      await refresh();
      toast.success('Đã đánh dấu tất cả thông báo là đã đọc.');
    },
    onError,
  });

  function openNotification(item: NotificationDto) {
    if (!item.read && !pendingReadIdsRef.current.has(item.id)) {
      markRead.mutate(item.id);
    }
    if (item.referenceType === 'EVENT' && item.referenceId) {
      navigate(`${ROUTES.CALENDAR}?eventId=${item.referenceId}`);
    } else {
      const path = item.relatedPath;
      navigate(path?.startsWith('/app/') ? path : ROUTES.NOTIFICATIONS);
    }
  }

  const first = query.data;
  return {
    query,
    queryKey,
    items: first?.items ?? [],
    unreadCount: Math.max(0, first?.unreadCount ?? 0),
    total: Math.max(0, first?.totalItems ?? 0),
    markRead,
    markAllRead,
    openNotification,
  };
}
