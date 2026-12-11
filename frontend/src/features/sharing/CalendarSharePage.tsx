import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Eye, Link2, Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  Modal,
  Select,
  useToast,
} from '@/components/ui';
import { eventsApi } from '@/services/endpoints/events.api';
import type { CalendarShareDto } from '@/types/calendar';
import { formatDateTime } from '@/utils/format';

export function CalendarSharePage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [permission, setPermission] = useState<'FREE_BUSY' | 'READ_DETAILS'>('FREE_BUSY');
  const [expiresAt, setExpiresAt] = useState('2027-01-31');
  const [revokeTarget, setRevokeTarget] = useState<CalendarShareDto | null>(null);

  const { data: shares = [] } = useQuery({
    queryKey: ['calendar-shares'],
    queryFn: eventsApi.listShares,
  });

  const createMutation = useMutation({
    mutationFn: eventsApi.createShare,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendar-shares'] });
      toast.show('Đã tạo liên kết chia sẻ lịch mới!', 'success');
      setCreateOpen(false);
    },
  });

  const revokeMutation = useMutation({
    mutationFn: eventsApi.revokeShare,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendar-shares'] });
      toast.show('Đã thu hồi liên kết chia sẻ.', 'info');
      setRevokeTarget(null);
    },
  });

  function copyUrl(url: string) {
    navigator.clipboard?.writeText(url);
    toast.show('Đã sao chép liên kết chia sẻ!', 'success');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Chia sẻ lịch cá nhân</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Tạo liên kết công khai chỉ xem Rảnh/Bận hoặc xem chi tiết, có thể thu hồi bất kỳ lúc nào.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Tạo liên kết chia sẻ
        </Button>
      </div>

      <Card className="flex items-start gap-3 border-[var(--color-primary)]/25 bg-[var(--color-primary-soft)]/30">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-primary)]" />
        <div className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
          <strong className="text-[var(--color-text-primary)]">Kiểm soát quyền riêng tư:</strong>{' '}
          Liên kết <em>Chỉ xem Rảnh / Bận</em> chỉ cho phép người ngoài biết khung giờ nào bạn đã
          kín lịch, hoàn toàn ẩn tiêu đề và địa điểm sự kiện.
        </div>
      </Card>

      {shares.length === 0 ? (
        <EmptyState
          icon={<Link2 className="h-6 w-6" />}
          title="Chưa có liên kết chia sẻ nào"
          description="Tạo liên kết đầu tiên để chia sẻ khung giờ rảnh với bạn bè, đối tác hoặc xuất tệp .ics."
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Tạo liên kết chia sẻ
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4">
          {shares.map((share) => {
            const path = share.shareUrl.replace(/^https?:\/\/[^/]+/, '');
            const isFreeBusy = share.permission === 'FREE_BUSY';
            return (
              <Card
                key={share.id}
                interactive
                className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"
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
                      <span className="truncate text-sm font-semibold">{share.shareUrl}</span>
                      <Badge tone={isFreeBusy ? 'neutral' : 'primary'}>
                        {isFreeBusy ? 'Chỉ xem Rảnh / Bận' : 'Xem chi tiết'}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--color-text-secondary)] tabular-nums">
                      Tạo lúc {formatDateTime(share.createdAt)}
                      {share.expiresAt ? ` · Hết hạn: ${formatDateTime(share.expiresAt)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => copyUrl(share.shareUrl)}>
                    <Copy className="h-3.5 w-3.5" />
                    Sao chép
                  </Button>
                  <Link to={path}>
                    <Button variant="secondary" size="sm">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở xem
                    </Button>
                  </Link>
                  <Button variant="danger" size="sm" onClick={() => setRevokeTarget(share)}>
                    <Trash2 className="h-3.5 w-3.5" />
                    Thu hồi
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo liên kết chia sẻ lịch"
        size="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate({
              permission,
              expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:00`).toISOString() : undefined,
            });
          }}
          className="space-y-4"
        >
          <FormField label="Quyền hiển thị">
            <Select
              value={permission}
              onChange={(e) => setPermission(e.target.value as 'FREE_BUSY' | 'READ_DETAILS')}
              options={[
                { value: 'FREE_BUSY', label: 'Chỉ hiển thị Rảnh / Bận (Bảo mật cao)' },
                { value: 'READ_DETAILS', label: 'Hiển thị tiêu đề và địa điểm sự kiện' },
              ]}
            />
          </FormField>

          <FormField label="Ngày hết hạn liên kết">
            <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Tạo liên kết
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Thu hồi liên kết chia sẻ"
        description="Người có liên kết này sẽ không còn xem được lịch của bạn nữa. Bạn có chắc muốn thu hồi?"
        confirmLabel="Thu hồi ngay"
        danger
        loading={revokeMutation.isPending}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
      />
    </div>
  );
}
