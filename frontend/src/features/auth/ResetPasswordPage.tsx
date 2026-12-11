import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';

const schema = z
  .object({
    password: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp',
    path: ['confirmPassword'],
  });

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || 'demo-reset-token';
  const toast = useToast();
  const [done, setDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  const mutation = useMutation({
    mutationFn: (v: { password: string }) => authApi.resetPassword(token, v.password),
    onSuccess: () => {
      setDone(true);
      toast.show('Đặt lại mật khẩu thành công!', 'success');
    },
  });

  if (done) {
    return (
      <div className="space-y-5 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-success-soft)] text-[var(--color-success)] ring-8 ring-[var(--color-success-soft)]/40">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-xl font-bold">Đặt lại mật khẩu thành công</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.
          </p>
        </div>
        <Link to={ROUTES.LOGIN} className="block">
          <Button className="w-full" size="lg">
            Đến trang đăng nhập
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Đặt lại mật khẩu</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tạo mật khẩu mới an toàn cho tài khoản của bạn.
        </p>
      </div>

      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="space-y-4" noValidate>
        <FormField label="Mật khẩu mới" required error={errors.password?.message}>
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
        <FormField label="Xác nhận mật khẩu mới" required error={errors.confirmPassword?.message}>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input
              type={showPassword ? 'text' : 'password'}
              placeholder="Nhập lại mật khẩu mới"
              className="pl-9"
              {...register('confirmPassword')}
            />
          </div>
        </FormField>
        <Button type="submit" className="w-full" size="lg" loading={mutation.isPending}>
          Cập nhật mật khẩu
        </Button>
      </form>
    </div>
  );
}
