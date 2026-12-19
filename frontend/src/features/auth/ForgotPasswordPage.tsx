import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Mail, MailCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Alert, Button, FormField, Input } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/endpoints/auth.api';
import type { NormalizedApiError } from '@/types/api';

const schema = z.object({
  email: z.string().trim().email('Email không đúng định dạng').max(255, 'Email tối đa 255 ký tự'),
});
const sentMessage = 'Nếu email này đã đăng ký với GROUPSYNC, bạn sẽ nhận được mã xác minh.';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [now, setNow] = useState(Date.now);
  const [resendAfter, setResendAfter] = useState(0);
  const [verifyAfter, setVerifyAfter] = useState(0);
  const resendSeconds = Math.max(0, Math.ceil((resendAfter - now) / 1000));
  const verifySeconds = Math.max(0, Math.ceil((verifyAfter - now) / 1000));

  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (!resendSeconds && !verifySeconds) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [now, resendSeconds, verifySeconds]);

  function showCodeStep(address: string, wait: number) {
    const timestamp = Date.now();
    setNow(timestamp);
    setResendAfter(timestamp + wait * 1000);
    setEmail(address);
  }

  const send = useMutation<{ retryAfterSeconds: number }, NormalizedApiError, string>({
    mutationFn: authApi.forgotPassword,
    onSuccess: ({ retryAfterSeconds }, address) => {
      showCodeStep(address, retryAfterSeconds);
      setCode('');
      verify.reset();
    },
    onError: (error, address) => {
      if (error.status === 429 && error.retryAfterSeconds) {
        showCodeStep(address, error.retryAfterSeconds);
      }
    },
  });

  const verify = useMutation<{ token: string }, NormalizedApiError, { email: string; code: string }>({
    mutationFn: ({ email, code }) => authApi.verifyResetCode(email, code),
    onSuccess: ({ token }) => navigate(ROUTES.RESET_PASSWORD, { state: { resetToken: token } }),
    onError: (error) => {
      if (error.status === 429 && error.retryAfterSeconds) {
        const timestamp = Date.now();
        setNow(timestamp);
        setVerifyAfter(timestamp + error.retryAfterSeconds * 1000);
      }
    },
  });

  const busy = send.isPending || verify.isPending;
  const codeError = verify.error?.status === 429 && verifySeconds
    ? `Vui lòng chờ ${verifySeconds} giây trước khi xác minh lại.`
    : verify.error?.message;

  return (
    <div className="space-y-6">
      {email ? (
        <>
          <div className="space-y-2">
            <MailCheck className="h-7 w-7 text-[var(--color-primary)]" />
            <h1 className="gs-page-title">Nhập mã xác minh</h1>
            <p className="text-sm text-[var(--color-text-secondary)]">{sentMessage}</p>
            <p className="wrap-anywhere text-sm font-medium">{email}</p>
          </div>
          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            if (!busy && code.length === 6 && !verifySeconds) verify.mutate({ email, code });
          }}>
            <FormField label="Mã xác minh" htmlFor="reset-code" required error={codeError}>
              <Input
                id="reset-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Nhập 6 chữ số"
                value={code}
                hasError={Boolean(codeError)}
                aria-describedby={codeError ? 'reset-code-description' : undefined}
                onChange={(event) => {
                  setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                  if (!verifySeconds && !verify.isPending) verify.reset();
                }}
              />
            </FormField>
            <Button type="submit" className="w-full" size="lg" loading={verify.isPending}
              disabled={busy || code.length !== 6 || verifySeconds > 0}>
              Xác minh
            </Button>
          </form>
          {send.error && send.error.status !== 429 && <Alert tone="danger">{send.error.message}</Alert>}
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => {
              setEmail('');
              setCode('');
              send.reset();
              verify.reset();
            }}>
              Sửa email
            </Button>
            <Button type="button" variant="secondary" loading={send.isPending}
              disabled={busy || resendSeconds > 0} onClick={() => send.mutate(email)}>
              {resendSeconds > 0 ? `Gửi lại mã sau ${resendSeconds} giây` : 'Gửi lại mã'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div>
            <h1 className="gs-page-title">Quên mật khẩu</h1>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              Nhập email đăng ký để nhận mã xác minh.
            </p>
          </div>
          <form onSubmit={handleSubmit(({ email }) => { if (!busy) send.mutate(email); })} className="space-y-4" noValidate>
            <FormField label="Email" htmlFor="forgot-email" required error={errors.email?.message ?? send.error?.message}>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@groupsync.vn"
                  className="pl-9"
                  hasError={Boolean(errors.email || send.error)}
                  aria-describedby={errors.email || send.error ? 'forgot-email-description' : undefined}
                  {...register('email')}
                />
              </div>
            </FormField>
            <Button type="submit" className="w-full" size="lg" loading={send.isPending}>
              Gửi mã xác minh
            </Button>
          </form>
        </>
      )}

      <div className="text-center">
        <Link to={ROUTES.LOGIN}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-primary)]">
          <ArrowLeft className="h-4 w-4" />
          Quay lại đăng nhập
        </Link>
      </div>
    </div>
  );
}
