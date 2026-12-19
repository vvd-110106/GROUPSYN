import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, Modal, Pagination, Select, Table } from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';
import type { AuditLogDto } from '@/types/admin';
import { formatDateTime } from '@/utils/format';

const PAGE_SIZE = 10;

const AUDIT_ACTION_LABELS: Record<string, string> = {
  USER_LOCKED: 'Khóa tài khoản',
  USER_UNLOCKED: 'Mở khóa tài khoản',
  FEEDBACK_UPDATED: 'Cập nhật phản hồi',
  AI_QUOTA_CHECKED: 'Kiểm tra hạn mức AI',
};

export function AdminAuditLogsPage() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AuditLogDto | null>(null);

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ['admin', 'audit-logs', page, action],
    queryFn: () => adminApi.listAuditLogs({ page, size: PAGE_SIZE, action }),
    placeholderData: (previous, query) => query?.queryKey[3] === action ? previous : undefined,
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Nhật ký quản trị (Audit Logs)</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Truy vết đầy đủ mọi thao tác quản trị theo thời gian UTC, không thể sửa đổi.
        </p>
      </div>

      <Card className="space-y-4">
        <Select
          aria-label="Lọc nhật ký theo hành động"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(0);
          }}
          className="sm:w-60"
          options={[
            { value: '', label: 'Tất cả hành động' },
            { value: 'USER_LOCKED', label: 'Khóa tài khoản' },
            { value: 'USER_UNLOCKED', label: 'Mở khóa tài khoản' },
            { value: 'FEEDBACK_UPDATED', label: 'Cập nhật phản hồi' },
            { value: 'AI_QUOTA_CHECKED', label: 'Kiểm tra hạn mức AI' },
          ]}
        />

        <Table
          loading={isPending}
          error={error?.message}
          onRetry={() => void refetch()}
          data={data?.items || []}
          rowKey={(l) => l.id}
          columns={[
            {
              key: 'action',
              header: 'Hành động',
              render: (l) => (
                <div className="space-y-0.5">
                  <Badge tone={l.action === 'USER_LOCKED' ? 'danger' : 'primary'}>
                    {AUDIT_ACTION_LABELS[l.action] || l.action}
                  </Badge>
                  <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                    {l.action}
                  </div>
                </div>
              ),
            },
            { key: 'actorEmail', header: 'Người thực hiện', render: (l) => l.actorEmail },
            {
              key: 'target',
              header: 'Đối tượng',
              render: (l) => `${l.targetType} #${l.targetId}`,
            },
            {
              key: 'reason',
              header: 'Lý do',
              render: (l) => <span className="text-xs">{l.reason || '—'}</span>,
            },
            {
              key: 'createdAt',
              header: 'Thời gian',
              render: (l) => <span className="text-xs">{formatDateTime(l.createdAt)}</span>,
            },
            {
              key: 'detail',
              header: '',
              render: (l) => (
                <Button size="sm" variant="ghost" onClick={() => setSelected(l)}>
                  Chi tiết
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

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Chi tiết Audit Log #${selected?.id}`}
        size="sm"
      >
        {selected && (
          <pre className="overflow-x-auto rounded-lg bg-[var(--color-bg-elevated)] p-3 text-xs">
            {JSON.stringify(selected, null, 2)}
          </pre>
        )}
      </Modal>
    </div>
  );
}
