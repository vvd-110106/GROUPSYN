import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Pagination,
  Select,
  Table,
  Textarea,
  useToast,
} from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';
import type { PilotFeedbackDto } from '@/types/admin';
import { formatDateTime } from '@/utils/format';

const PAGE_SIZE = 10;

export function AdminFeedbacksPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<PilotFeedbackDto | null>(null);
  const [nextStatus, setNextStatus] = useState<PilotFeedbackDto['status']>('IN_REVIEW');
  const [adminNote, setAdminNote] = useState('');

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ['admin', 'feedbacks', page, statusFilter],
    queryFn: () => adminApi.listFeedbacks({ page, size: PAGE_SIZE, status: statusFilter }),
    placeholderData: (previous, query) => query?.queryKey[3] === statusFilter ? previous : undefined,
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('No feedback selected');
      return adminApi.updateFeedback(selected.id, { status: nextStatus, adminNote });
    },
    onSuccess: () => {
      if (statusFilter) setPage(0);
      queryClient.invalidateQueries({ queryKey: ['admin', 'feedbacks'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      toast.show('Đã cập nhật trạng thái phản hồi!', 'success');
      setSelected(null);
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Phản hồi Pilot</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tiếp nhận, phân loại và xử lý góp ý trải nghiệm từ người dùng thử nghiệm.
        </p>
      </div>

      <Card className="space-y-4">
        <Select
          aria-label="Lọc phản hồi theo trạng thái"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(0);
          }}
          className="sm:w-52"
          options={[
            { value: '', label: 'Tất cả trạng thái' },
            { value: 'NEW', label: 'Mới tiếp nhận' },
            { value: 'IN_REVIEW', label: 'Đang xem xét' },
            { value: 'RESOLVED', label: 'Đã xử lý' },
            { value: 'DISMISSED', label: 'Đã đóng' },
          ]}
        />

        <Table
          loading={isPending}
          error={error?.message}
          onRetry={() => void refetch()}
          data={data?.items || []}
          rowKey={(f) => f.id}
          columns={[
            {
              key: 'user',
              header: 'Người gửi',
              render: (f) => (
                <div>
                  <div className="text-sm font-medium">{f.userEmail || 'Ẩn danh'}</div>
                  <div className="text-xs text-[var(--color-text-muted)]">{f.pagePath || '/'}</div>
                </div>
              ),
            },
            {
              key: 'category',
              header: 'Phân loại',
              render: (f) => <Badge tone="neutral">{f.category}</Badge>,
            },
            {
              key: 'rating',
              header: 'Đánh giá',
              render: (f) => (
                <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-[var(--color-warning)] text-[var(--color-warning)]" />
                  {f.rating ?? '—'}/5
                </span>
              ),
            },
            {
              key: 'message',
              header: 'Nội dung',
              render: (f) => <p className="max-w-xs truncate text-xs">{f.message}</p>,
            },
            {
              key: 'status',
              header: 'Trạng thái',
              render: (f) => (
                <Badge
                  dot
                  variant={
                    f.status === 'NEW'
                      ? 'warning'
                      : f.status === 'RESOLVED'
                        ? 'success'
                        : 'primary'
                  }
                >
                  {f.status}
                </Badge>
              ),
            },
            {
              key: 'action',
              header: '',
              render: (f) => (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSelected(f);
                    setNextStatus(f.status);
                    setAdminNote(f.adminNote || '');
                  }}
                >
                  Xử lý
                </Button>
              ),
            },
          ]}
        />
        {data && (
          <Pagination
            page={data.page}
            pending={isPlaceholderData}
            totalPages={data.totalPages}
            totalItems={data.totalItems}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Cập nhật phản hồi #${selected?.id ?? ''}`}
        description="Lưu trạng thái xử lý và ghi chú cho phản hồi này vào cổng quản trị."
        confirmLabel="Lưu trạng thái phản hồi"
        variant="primary"
        formValues={[nextStatus, adminNote]}
        onConfirm={() => updateMutation.mutateAsync()}
      >
        {selected && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[var(--color-bg-elevated)] p-3 text-xs leading-relaxed">
              <div className="font-semibold">{selected.userEmail}</div>
              <p className="mt-1">{selected.message}</p>
              <div className="mt-1.5 text-[11px] text-[var(--color-text-muted)]">
                {formatDateTime(selected.createdAt)} · Trang {selected.pagePath}
              </div>
            </div>

            <FormField label="Trạng thái xử lý">
              <Select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as PilotFeedbackDto['status'])}
                options={[
                  { value: 'NEW', label: 'Mới tiếp nhận (NEW)' },
                  { value: 'IN_REVIEW', label: 'Đang xem xét (IN_REVIEW)' },
                  { value: 'RESOLVED', label: 'Đã xử lý (RESOLVED)' },
                  { value: 'DISMISSED', label: 'Đã đóng (DISMISSED)' },
                ]}
              />
            </FormField>

            <FormField label="Ghi chú quản trị">
              <Textarea
                rows={3}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Ghi chú hướng xử lý nội bộ..."
              />
            </FormField>

          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
