import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Eye, Link2, Lock, Plus, QrCode, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  Modal,
  ModalCancelButton,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui';
import { eventsApi } from '@/services/endpoints/events.api';
import { useAuthStore } from '@/stores/authStore';
import type { NormalizedApiError } from '@/types/api';
import type { CalendarShareDto, CalendarSharePermission } from '@/types/calendar';
import {
  formatDatePartInTimeZone,
  formatDateTimeInTimeZone,
  isValidIsoDateOnly,
  localDateToUtcRange,
  resolveDisplayTimeZone,
} from '@/utils/format';

const ALLOWED_PERMISSIONS = new Set<CalendarSharePermission>(['FREE_BUSY', 'READ_DETAILS']);

export function CalendarSharePage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const ownerId = user?.id;
  const displayTimeZone = resolveDisplayTimeZone(user?.timezone);
  const shareQueryKey = ['calendar-shares', ownerId];
  const submittingRef = useRef(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [permission, setPermission] = useState<CalendarSharePermission>('FREE_BUSY');
  const [expiresAt, setExpiresAt] = useState('');
  const [permissionError, setPermissionError] = useState('');
  const [expiresAtError, setExpiresAtError] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<CalendarShareDto | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data: shares = [], isPending, isError, refetch } = useQuery({
    queryKey: shareQueryKey,
    queryFn: eventsApi.listShares,
  });

  const todayInDisplayTz = formatDatePartInTimeZone(new Date(nowMs).toISOString(), displayTimeZone);

  // Hẹn đúng một timer cho mốc chuyển ngày kế tiếp theo múi giờ hồ sơ hoặc mốc hết hạn sớm nhất của liên kết đang hoạt động.
  useEffect(() => {
    const endOfTodayMs = Date.parse(localDateToUtcRange(todayInDisplayTz, 'end', displayTimeZone));
    let nextTransitionMs = Number.isNaN(endOfTodayMs) ? nowMs + 60_000 : endOfTodayMs + 1;
    for (const share of shares) {
      if (!share.expiresAt) continue;
      const expiryMs = Date.parse(share.expiresAt);
      if (!Number.isNaN(expiryMs) && expiryMs > nowMs && expiryMs < nextTransitionMs) {
        nextTransitionMs = expiryMs;
      }
    }
    const delayMs = Math.max(50, Math.min(nextTransitionMs - nowMs, 3_600_000));
    const timer = window.setTimeout(() => setNowMs(Date.now()), delayMs);

    function syncClock() {
      if (document.visibilityState === 'hidden') return;
      setNowMs(Date.now());
    }
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', syncClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', syncClock);
      document.removeEventListener('visibilitychange', syncClock);
    };
  }, [nowMs, todayInDisplayTz, displayTimeZone, shares]);

  const createMutation = useMutation<CalendarShareDto, NormalizedApiError, Parameters<typeof eventsApi.createShare>[0]>({
    mutationFn: eventsApi.createShare,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: shareQueryKey });
      toast.show('Đã tạo liên kết chia sẻ lịch mới!', 'success');
      closeCreate();
    },
    onSettled: () => {
      submittingRef.current = false;
    },
  });

  const revokeMutation = useMutation({
    mutationFn: eventsApi.revokeShare,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: shareQueryKey });
      toast.show('Đã thu hồi liên kết chia sẻ.', 'info');
      setRevokeTarget(null);
    },
  });

  const qrMutation = useMutation({
    mutationFn: async (url: string) => {
      const { toDataURL } = await import('qrcode');
      return toDataURL(url, { width: 240, margin: 4 });
    },
  });

  function openCreate() {
    setPermission('FREE_BUSY');
    setExpiresAt('');
    setPermissionError('');
    setExpiresAtError('');
    createMutation.reset();
    setCreateOpen(true);
  }

  function closeCreate() {
    setCreateOpen(false);
    setPermission('FREE_BUSY');
    setExpiresAt('');
    setPermissionError('');
    setExpiresAtError('');
    createMutation.reset();
  }

  function clearMutationError() {
    if (createMutation.error && !createMutation.isPending) {
      createMutation.reset();
    }
  }

  function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || createMutation.isPending) return;

    let nextPermissionError = '';
    let nextExpiresError = '';

    if (!ALLOWED_PERMISSIONS.has(permission)) {
      nextPermissionError = 'Vui lòng chọn quyền hiển thị hợp lệ.';
    }

    let expiresAtUtc: string | undefined;
    const trimmedExpiry = expiresAt.trim();
    if (trimmedExpiry) {
      if (!isValidIsoDateOnly(trimmedExpiry)) {
        nextExpiresError = 'Ngày hết hạn không hợp lệ hoặc không tồn tại.';
      } else {
        const year = Number(trimmedExpiry.slice(0, 4));
        if (year > 9999) {
          nextExpiresError = 'Ngày hết hạn vượt quá giới hạn cho phép.';
        } else {
          // Quy đổi cuối ngày (23:59:59.999) theo múi giờ người dùng sang UTC thay vì dùng múi giờ trình duyệt.
          const candidateUtc = localDateToUtcRange(trimmedExpiry, 'end', displayTimeZone);
          const candidateMs = Date.parse(candidateUtc);
          if (Number.isNaN(candidateMs) || candidateMs <= Date.now()) {
            nextExpiresError = 'Thời hạn liên kết phải sau thời điểm hiện tại.';
          } else {
            expiresAtUtc = candidateUtc;
          }
        }
      }
    }

    setPermissionError(nextPermissionError);
    setExpiresAtError(nextExpiresError);

    if (nextPermissionError) {
      document.getElementById('calendar-share-permission')?.focus();
      return;
    }
    if (nextExpiresError) {
      document.getElementById('calendar-share-expiry')?.focus();
      return;
    }

    submittingRef.current = true;
    createMutation.mutate({
      permission,
      expiresAt: expiresAtUtc,
    });
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.show('Đã sao chép liên kết chia sẻ!', 'success');
    } catch {
      toast.show('Không thể sao chép tự động. Bạn có thể chọn liên kết để sao chép.', 'error');
    }
  }

  function openQr(url: string) {
    setQrUrl(url);
    qrMutation.mutate(url);
  }

  function closeQr() {
    setQrUrl(null);
    qrMutation.reset();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="gs-page-title">Chia sẻ lịch cá nhân</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Tạo liên kết công khai chỉ xem Rảnh/Bận hoặc xem chi tiết, có thể thu hồi bất kỳ lúc nào.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Tạo liên kết chia sẻ
        </Button>
      </div>

      <Card className="flex items-start gap-3 border-[var(--color-primary)]/25 bg-[var(--color-primary-soft)]/30">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-primary)]" />
        <div className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
          <strong className="text-[var(--color-text-primary)]">Kiểm soát quyền riêng tư:</strong>{' '}
          Liên kết <em>Chỉ xem Rảnh / Bận</em> chỉ cho phép người ngoài biết khung giờ nào bạn đã
          kín lịch, ẩn tiêu đề, mô tả và địa điểm sự kiện trên web và trong tệp lịch.
        </div>
      </Card>

      {isPending ? (
        <Skeleton className="h-20 w-full" />
      ) : isError ? (
        <EmptyState title="Không tải được liên kết chia sẻ" action={<Button onClick={() => void refetch()}>Thử lại</Button>} />
      ) : shares.length === 0 ? (
        <EmptyState
          icon={<Link2 className="h-6 w-6" />}
          title="Chưa có liên kết chia sẻ nào"
          description="Tạo liên kết đầu tiên để chia sẻ khung giờ rảnh với bạn bè, đối tác hoặc xuất tệp .ics."
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Tạo liên kết chia sẻ
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {shares.map((share) => {
            const path = new URL(share.shareUrl, window.location.origin).pathname;
            const url = new URL(path, window.location.origin).href;
            const isFreeBusy = share.permission === 'FREE_BUSY';
            const isExpired = Boolean(share.expiresAt && Date.parse(share.expiresAt) <= nowMs);
            return (
              <section
                key={share.id}
                aria-label={isFreeBusy ? 'Liên kết Rảnh / Bận' : 'Liên kết xem chi tiết'}
              >
                <Card
                  interactive
                  className="flex min-w-0 flex-col justify-between gap-4 lg:flex-row lg:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        isFreeBusy
                          ? 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)]'
                          : 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                      }`}
                    >
                      {isFreeBusy ? <Lock className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                    </span>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="line-clamp-2 min-w-0 wrap-anywhere text-sm font-semibold" title={url}>
                          {url}
                        </span>
                        <Badge tone={isFreeBusy ? 'neutral' : 'primary'}>
                          {isFreeBusy ? 'Chỉ xem Rảnh / Bận' : 'Xem chi tiết'}
                        </Badge>
                        {isExpired && <Badge tone="warning">Đã hết hạn</Badge>}
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] tabular-nums">
                        Tạo lúc {formatDateTimeInTimeZone(share.createdAt, displayTimeZone)}
                        {share.expiresAt
                          ? ` · Hết hạn: ${formatDateTimeInTimeZone(share.expiresAt, displayTimeZone)}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isExpired}
                      title={isExpired ? 'Liên kết đã hết hạn' : undefined}
                      onClick={() => void copyUrl(url)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Sao chép
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isExpired}
                      title={isExpired ? 'Liên kết đã hết hạn' : undefined}
                      onClick={() => openQr(url)}
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Mã QR
                    </Button>
                    <ButtonLink to={path} variant="secondary" size="sm">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở xem
                    </ButtonLink>
                    <Button variant="danger" size="sm" onClick={() => setRevokeTarget(share)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      Thu hồi
                    </Button>
                  </div>
                </Card>
              </section>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={closeCreate}
        formValues={[permission, expiresAt]}
        preventClose={createMutation.isPending}
        title="Tạo liên kết chia sẻ lịch"
        size="sm"
      >
        <form noValidate onSubmit={handleCreateSubmit} className="space-y-4">
          {createMutation.error && <Alert tone="danger">{createMutation.error.message}</Alert>}
          <FormField label="Quyền hiển thị" htmlFor="calendar-share-permission" error={permissionError} required>
            <Select
              id="calendar-share-permission"
              value={permission}
              onChange={(e) => {
                setPermission(e.target.value as CalendarSharePermission);
                if (permissionError) setPermissionError('');
                clearMutationError();
              }}
              options={[
                { value: 'FREE_BUSY', label: 'Chỉ hiển thị Rảnh / Bận (Bảo mật cao)' },
                { value: 'READ_DETAILS', label: 'Hiển thị tiêu đề, mô tả và địa điểm sự kiện' },
              ]}
            />
          </FormField>

          <FormField
            label="Ngày hết hạn (không bắt buộc)"
            htmlFor="calendar-share-expiry"
            error={expiresAtError}
            hint={`Hết hiệu lực lúc 23:59 theo múi giờ ${displayTimeZone}. Để trống nếu không đặt hạn.`}
          >
            <Input
              id="calendar-share-expiry"
              type="date"
              min={todayInDisplayTz}
              value={expiresAt}
              onChange={(e) => {
                setExpiresAt(e.target.value);
                if (expiresAtError) setExpiresAtError('');
                clearMutationError();
              }}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <ModalCancelButton />
            <Button type="submit" loading={createMutation.isPending} disabled={createMutation.isPending}>
              Tạo liên kết
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={qrUrl !== null}
        onClose={closeQr}
        title="Mã QR chia sẻ lịch"
        size="sm"
        footer={qrUrl && <Button variant="secondary" onClick={() => void copyUrl(qrUrl)}>Sao chép liên kết</Button>}
      >
        <div className="space-y-3 text-center text-sm">
          {qrMutation.data && (
            <>
              <img src={qrMutation.data} width={240} height={240} className="mx-auto h-auto max-w-full rounded-lg"
                alt="Mã QR chia sẻ lịch cá nhân" />
              <p>Quét mã để mở lịch với quyền của liên kết này.</p>
            </>
          )}
          {qrMutation.isPending && <p role="status">Đang tạo mã QR…</p>}
          {qrMutation.isError && <p role="alert">Không thể tạo mã QR. Bạn vẫn có thể sao chép liên kết.</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Thu hồi liên kết chia sẻ #${revokeTarget?.id ?? ''}?`}
        description="Người có liên kết này sẽ không còn xem được lịch của bạn nữa. Bạn có chắc muốn thu hồi?"
        confirmLabel="Thu hồi ngay"
        danger
        onCancel={() => setRevokeTarget(null)}
        onConfirm={async () => { if (revokeTarget) await revokeMutation.mutateAsync(revokeTarget.id); }}
      />
    </div>
  );
}
