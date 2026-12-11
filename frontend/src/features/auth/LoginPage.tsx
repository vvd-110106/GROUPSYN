import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';
import { useAuthStore } from '@/stores/authStore';

const loginSchema = z.object({
  email: z.string().email('Email không đúng định dạng'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    setValue,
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
      navigate(res.user.role === 'ADMIN' ? ROUTES.ADMIN_DASHBOARD : ROUTES.DASHBOARD, {
        replace: true,
      });
    },
    onError: (err: { message?: string }) => {
      setServerError(err.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.');
    },
  });

  function fillDemo(email: string) {
    setServerError('');
    setValue('email', email, { shouldValidate: true });
    setValue('password', 'password123', { shouldValidate: true });
  }

  return (
    <div className="space-y-6">
      <div>
        <span className="text-xs font-semibold text-[var(--color-primary)]">
          Chào mừng trở lại
        </span>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Đăng nhập</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Truy cập lịch cá nhân, không gian nhóm và kế hoạch AI của bạn.
        </p>
      </div>

      {serverError && <Alert variant="danger">{serverError}</Alert>}

      <form
        onSubmit={handleSubmit((values) => {
          setServerError('');
          loginMutation.mutate(values);
        })}
        className="space-y-4"
        noValidate
      >
        <FormField label="Email" required error={errors.email?.message}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              type="email"
              placeholder="name@groupsync.vn"
              className="pl-9"
              {...register('email')}
            />
          </div>
        </FormField>

        <FormField label="Mật khẩu" required error={errors.password?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              type={showPassword ? 'text' : 'password'}
              placeholder="Nhập mật khẩu"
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

      <div className="space-y-2.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/65 p-3.5">
        <p className="text-xs font-medium text-[var(--color-text-secondary)]">
          Điền nhanh tài khoản dùng thử:
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => fillDemo('user@groupsync.vn')}>
            Người dùng
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => fillDemo('admin@groupsync.vn')}>
            Quản trị viên
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => fillDemo('lan@groupsync.vn')}>
            Tài khoản bị khóa
          </Button>
        </div>
      </div>

      <p className="text-center text-sm text-[var(--color-text-secondary)]">
        Chưa có tài khoản?{' '}
        <Link to={ROUTES.REGISTER} className="font-semibold text-[var(--color-primary)] hover:underline">
          Đăng ký ngay
        </Link>
      </p>
    </div>
  );
}
