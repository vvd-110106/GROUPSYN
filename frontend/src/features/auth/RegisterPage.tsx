import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { generatePath, Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';
import { useAuthStore } from '@/stores/authStore';

const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Họ và tên tối thiểu 2 ký tự')
      .max(120, 'Họ và tên tối đa 120 ký tự'),
    email: z.string().trim().email('Email không đúng định dạng').max(255, 'Email tối đa 255 ký tự'),
    password: z
      .string()
      .min(8, 'Mật khẩu tối thiểu 8 ký tự')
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

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const inviteToken = typeof state?.inviteToken === 'string' ? state.inviteToken : undefined;
  const toast = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [serverError, setServerError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  const mutation = useMutation({
    mutationFn: (v: RegisterFormValues) =>
      authApi.register({ fullName: v.fullName, email: v.email, password: v.password }),
    onSuccess: (res) => {
      setSession(res.user, res.accessToken);
      toast.show('Đăng ký tài khoản thành công!', 'success');
      navigate(inviteToken
        ? generatePath(ROUTES.GUEST_INVITE, { token: encodeURIComponent(inviteToken) })
        : ROUTES.DASHBOARD, { replace: true });
    },
    onError: (err: { message?: string }) => {
      setServerError(err.message || 'Không thể đăng ký tài khoản lúc này.');
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="gs-page-title">Tạo tài khoản</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tạo tài khoản để chia sẻ giờ rảnh và chốt lịch cùng nhóm.
        </p>
      </div>

      {serverError && <Alert variant="danger">{serverError}</Alert>}

      <form
        onSubmit={handleSubmit((v) => {
          setServerError('');
          mutation.mutate(v);
        })}
        className="space-y-4"
        noValidate
      >
        <FormField
          label="Họ và tên"
          htmlFor="register-name"
          required
          error={errors.fullName?.message}
        >
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="register-name"
              hasError={Boolean(errors.fullName)}
              aria-describedby={errors.fullName ? 'register-name-description' : undefined}
              placeholder="Nguyễn Văn Minh"
              className="pl-9"
              {...register('fullName')}
            />
          </div>
        </FormField>

        <FormField label="Email" htmlFor="register-email" required error={errors.email?.message}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="register-email"
              hasError={Boolean(errors.email)}
              aria-describedby={errors.email ? 'register-email-description' : undefined}
              type="email"
              placeholder="minh@groupsync.vn"
              className="pl-9"
              {...register('email')}
            />
          </div>
        </FormField>

        <FormField
          label="Mật khẩu"
          htmlFor="register-password"
          required
          error={errors.password?.message}
        >
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="register-password"
              hasError={Boolean(errors.password)}
              aria-describedby={errors.password ? 'register-password-description' : undefined}
              type={showPassword ? 'text' : 'password'}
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

        <FormField
          label="Xác nhận mật khẩu"
          htmlFor="register-confirm-password"
          required
          error={errors.confirmPassword?.message}
        >
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              id="register-confirm-password"
              hasError={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? 'register-confirm-password-description' : undefined
              }
              type={showConfirmPassword ? 'text' : 'password'}
              placeholder="Nhập lại mật khẩu"
              className="pl-9 pr-10"
              {...register('confirmPassword')}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((visible) => !visible)}
              aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
              aria-controls="register-confirm-password"
              className="absolute right-2.5 top-2 rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </FormField>

        <Button type="submit" className="w-full" size="lg" loading={mutation.isPending}>
          Đăng ký tài khoản
        </Button>
      </form>

      <p className="text-center text-sm text-[var(--color-text-secondary)]">
        Đã có tài khoản?{' '}
        <Link
          to={ROUTES.LOGIN}
          state={inviteToken ? { inviteToken } : undefined}
          className="font-semibold text-[var(--color-primary)] hover:underline"
        >
          Đăng nhập
        </Link>
      </p>
    </div>
  );
}
