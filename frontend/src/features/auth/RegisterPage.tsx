import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';
import { useAuthStore } from '@/stores/authStore';

const registerSchema = z
  .object({
    fullName: z.string().min(2, 'Họ và tên tối thiểu 2 ký tự'),
    email: z.string().email('Email không đúng định dạng'),
    password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp',
    path: ['confirmPassword'],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const setSession = useAuthStore((s) => s.setSession);
  const [serverError, setServerError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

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
      navigate(ROUTES.DASHBOARD, { replace: true });
    },
    onError: (err: { message?: string }) => {
      setServerError(err.message || 'Không thể đăng ký tài khoản lúc này.');
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <span className="text-xs font-semibold text-[var(--color-primary)]">
          Bắt đầu miễn phí
        </span>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Tạo tài khoản</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Bắt đầu lập lịch thông minh cùng bạn bè và đồng đội.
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
        <FormField label="Họ và tên" required error={errors.fullName?.message}>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input placeholder="Nguyễn Văn Minh" className="pl-9" {...register('fullName')} />
          </div>
        </FormField>

        <FormField label="Email" required error={errors.email?.message}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input type="email" placeholder="minh@groupsync.vn" className="pl-9" {...register('email')} />
          </div>
        </FormField>

        <FormField label="Mật khẩu" required error={errors.password?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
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

        <FormField label="Xác nhận mật khẩu" required error={errors.confirmPassword?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              type={showPassword ? 'text' : 'password'}
              placeholder="Nhập lại mật khẩu"
              className="pl-9"
              {...register('confirmPassword')}
            />
          </div>
        </FormField>

        <Button type="submit" className="w-full" size="lg" loading={mutation.isPending}>
          Đăng ký tài khoản
        </Button>
      </form>

      <p className="text-center text-sm text-[var(--color-text-secondary)]">
        Đã có tài khoản?{' '}
        <Link to={ROUTES.LOGIN} className="font-semibold text-[var(--color-primary)] hover:underline">
          Đăng nhập
        </Link>
      </p>
    </div>
  );
}
