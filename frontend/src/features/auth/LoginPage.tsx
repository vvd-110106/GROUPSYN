import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { generatePath, Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';
import { useAuthStore } from '@/stores/authStore';
import type { NormalizedApiError } from '@/types/api';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập email')
    .email('Email không đúng định dạng')
    .max(255, 'Email tối đa 255 ký tự'),
  password: z
    .string()
    .min(6, 'Mật khẩu tối thiểu 6 ký tự')
    .max(128, 'Mật khẩu tối đa 128 ký tự'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const inviteToken = typeof state?.inviteToken === 'string' ? state.inviteToken : undefined;
  const toast = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const loginMutation = useMutation({
    mutationFn: authApi.login,
    onSuccess: (res) => {
      setSession(res.user, res.accessToken);
      toast.show(`Xin chào ${res.user.fullName}!`, 'success');
      const destination = inviteToken
        ? generatePath(ROUTES.GUEST_INVITE, { token: encodeURIComponent(inviteToken) })
        : res.user.role === 'ADMIN' ? ROUTES.ADMIN_DASHBOARD : ROUTES.DASHBOARD;
      navigate(destination, {
        replace: true,
      });
    },
    onError: (error: NormalizedApiError) => {
      if (error.code === 'RATE_LIMITED' && error.retryAfterSeconds) {
        setServerError(`Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${error.retryAfterSeconds} giây.`);
        return;
      }
      setServerError(
        error.status === 401
          ? 'Email hoặc mật khẩu không chính xác.'
          : error.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.',
      );
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <span className="text-xs font-semibold text-[var(--color-primary)]">Chào mừng trở lại</span>
        <h1 className="gs-page-title mt-1">Đăng nhập</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Truy cập lịch cá nhân, không gian nhóm và kế hoạch AI của bạn.
        </p>
      </div>

      {serverError && <Alert variant="danger">{serverError}</Alert>}

      <form
        onSubmit={handleSubmit((values) => {
          if (loginMutation.isPending) return;
          setServerError('');
          loginMutation.mutate(values);
        })}
        className="space-y-4"
        noValidate
      >
        <FormField label="Email" htmlFor="login-email" required error={errors.email?.message}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="login-email"
              hasError={Boolean(errors.email)}
              aria-describedby={errors.email ? 'login-email-description' : undefined}
              type="email"
              placeholder="name@groupsync.vn"
              className="pl-9"
              {...register('email', {
                onChange: () => {
                  if (serverError) setServerError('');
                },
              })}
            />
          </div>
        </FormField>

        <FormField
          label="Mật khẩu"
          htmlFor="login-password"
          required
          error={errors.password?.message}
        >
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="login-password"
              hasError={Boolean(errors.password)}
              aria-describedby={errors.password ? 'login-password-description' : undefined}
              type={showPassword ? 'text' : 'password'}
              placeholder="Nhập mật khẩu"
              className="pl-9 pr-10"
              {...register('password', {
                onChange: () => {
                  if (serverError) setServerError('');
                },
              })}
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

        <div className="flex items-center justify-end">
          <Link
            to={ROUTES.FORGOT_PASSWORD}
            className="text-xs font-medium text-[var(--color-primary)] hover:underline"
          >
            Quên mật khẩu?
          </Link>
        </div>

        <Button type="submit" className="w-full" size="lg" loading={loginMutation.isPending}>
          Đăng nhập
        </Button>
      </form>

      <p className="text-center text-sm text-[var(--color-text-secondary)]">
        Chưa có tài khoản?{' '}
        <Link
          to={ROUTES.REGISTER}
          state={inviteToken ? { inviteToken } : undefined}
          className="font-semibold text-[var(--color-primary)] hover:underline"
        >
          Đăng ký ngay
        </Link>
      </p>
    </div>
  );
}
