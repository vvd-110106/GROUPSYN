import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';
import { useAuthStore } from '@/stores/authStore';
import type { NormalizedApiError } from '@/types/api';

const schema = z
  .object({
    password: z
      .string()
      .min(8, 'Mật khẩu mới tối thiểu 8 ký tự')
      .refine(
        (password) => new TextEncoder().encode(password).length <= 72,
        'Mật khẩu tối đa 72 byte UTF-8',
      ),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp',
    path: ['confirmPassword'],
  });

export function ResetPasswordPage() {
  const { state } = useLocation();
  const token = typeof state?.resetToken === 'string' ? state.resetToken : null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  const mutation = useMutation<void, NormalizedApiError, { token: string; password: string }>({
    mutationFn: ({ token, password }) => authApi.resetPassword(token, password),
    onSuccess: () => {
      useAuthStore.getState().clearSession();
      queryClient.clear();
      toast.success('Đã đặt lại mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới.');
      navigate(ROUTES.LOGIN, { replace: true });
    },
  });

  if (!token) {
    return (
      <div className="space-y-6">
        <h1 className="gs-page-title">Đặt lại mật khẩu</h1>
        <Alert variant="danger">Bạn cần xác minh mã gửi về email trước khi đặt lại mật khẩu.</Alert>
        <Link
          to={ROUTES.FORGOT_PASSWORD}
          className="text-sm font-semibold text-[var(--color-primary)] hover:underline"
        >
          Yêu cầu mã xác minh
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="gs-page-title">Đặt lại mật khẩu</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Đặt mật khẩu mới cho tài khoản của bạn.
        </p>
      </div>

      <form
        onSubmit={handleSubmit(({ password }) => { if (!mutation.isPending) mutation.mutate({ token, password }); })}
        className="space-y-4"
        noValidate
      >
        {mutation.error && (
          <Alert tone="danger">
            {mutation.error.message}
            {mutation.error.status === 401 && (
              <Link to={ROUTES.FORGOT_PASSWORD} className="mt-1 block font-semibold underline">Yêu cầu mã xác minh mới</Link>
            )}
          </Alert>
        )}
        <FormField label="Mật khẩu mới" htmlFor="reset-password" required error={errors.password?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="reset-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              hasError={Boolean(errors.password)}
              placeholder="Tối thiểu 8 ký tự"
              className="pl-9 pr-10"
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-2.5 top-2 rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </FormField>
        <FormField label="Nhập lại mật khẩu mới" htmlFor="reset-confirm-password" required error={errors.confirmPassword?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="reset-confirm-password"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              hasError={Boolean(errors.confirmPassword)}
              placeholder="Nhập lại mật khẩu mới"
              className="pl-9 pr-10"
              {...register('confirmPassword')}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((visible) => !visible)}
              aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
              aria-controls="reset-confirm-password"
              className="absolute right-2.5 top-2 rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </FormField>
        <Button type="submit" className="w-full" size="lg" loading={mutation.isPending}>
          Đặt lại mật khẩu
        </Button>
      </form>
    </div>
  );
}
