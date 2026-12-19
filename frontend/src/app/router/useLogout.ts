import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';

export function useLogout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const logout = useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => {
      queryClient.clear();
      navigate(ROUTES.LOGIN, { replace: true });
    },
  });

  return {
    requestLogout: () => setOpen(true),
    logoutDialog: {
      open,
      onClose: () => setOpen(false),
      onConfirm: logout.mutateAsync,
      title: 'Đăng xuất khỏi GROUPSYNC?',
      description: 'Phiên đăng nhập hiện tại trên trình duyệt này sẽ kết thúc.',
      cancelLabel: 'Ở lại',
      confirmLabel: 'Đăng xuất',
    },
  };
}
