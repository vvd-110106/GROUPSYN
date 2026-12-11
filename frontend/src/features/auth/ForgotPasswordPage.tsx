import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Mail, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button, FormField, Input, useToast } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';

const schema = z.object({
  email: z.string().email('Email không đúng định dạng'),
});

export function ForgotPasswordPage() {
  const toast = useToast();
  const [sentEmail, setSentEmail] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  const mutation = useMutation({
    mutationFn: (v: { email: string }) => authApi.forgotPassword(v.email),
    onSuccess: (_, variables) => {
      setSentEmail(variables.email);
      toast.show('Đã gửi hướng dẫn đặt lại mật khẩu.', 'success');
    },
  });

  if (sentEmail) {
    return (
      <div className="space-y-5 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-success-soft)] text-[var(--color-success)] ring-8 ring-[var(--color-success-soft)]/40">
          <MailCheck className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-xl font-bold">Kiểm tra email của bạn</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-text-secondary)]">
            Nếu địa chỉ <strong>{sentEmail}</strong> tồn tại trong hệ thống, chúng tôi đã gửi liên
            kết đặt lại mật khẩu có hiệu lực trong 30 phút.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Link to={`${ROUTES.RESET_PASSWORD}?token=demo-reset-token`}>
            <Button className="w-full" size="lg">
              Mở trang đặt lại mật khẩu (Demo)
            </Button>
          </Link>
          <Button variant="ghost" onClick={() => setSentEmail('')}>
            Nhập lại email khác
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quên mật khẩu</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Nhập email đăng ký để nhận liên kết đặt lại mật khẩu.
        </p>
      </div>

      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="space-y-4" noValidate>
        <FormField label="Email" required error={errors.email?.message}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
            <Input type="email" placeholder="name@groupsync.vn" className="pl-9" {...register('email')} />
          </div>
        </FormField>
        <Button type="submit" className="w-full" size="lg" loading={mutation.isPending}>
          Gửi hướng dẫn đặt lại
        </Button>
      </form>

      <div className="text-center">
        <Link
          to={ROUTES.LOGIN}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại đăng nhập
        </Link>
      </div>
    </div>
  );
}
