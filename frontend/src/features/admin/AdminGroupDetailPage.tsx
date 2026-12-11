import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Alert, Badge, Breadcrumb, Card } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { formatDateTime } from '@/utils/format';

export function AdminGroupDetailPage() {
  const { groupId } = useParams();
  const id = Number(groupId || 1);

  const { data: group } = useQuery({
    queryKey: ['admin', 'group', id],
    queryFn: () => adminApi.groupDetail(id),
  });

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Quản lý nhóm', to: ROUTES.ADMIN_GROUPS },
          { label: group?.name || `Nhóm #${id}` },
        ]}
      />

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">{group?.name || 'Đang tải...'}</h1>
          {group && (
            <Badge tone={group.status === 'ACTIVE' ? 'success' : 'neutral'}>
              {group.status === 'ACTIVE' ? 'Hoạt động' : 'Lưu trữ'}
            </Badge>
          )}
        </div>

        {group && (
          <div className="grid gap-4 border-t border-[var(--color-border)] pt-4 text-sm sm:grid-cols-3">
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Email trưởng nhóm</span>
              <div className="mt-0.5 font-semibold">{group.ownerEmail}</div>
            </div>
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Số lượng thành viên</span>
              <div className="mt-0.5 font-semibold tabular-nums">{group.memberCount}</div>
            </div>
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Ngày tạo</span>
              <div className="mt-0.5 font-semibold">{formatDateTime(group.createdAt)}</div>
            </div>
          </div>
        )}
      </Card>

      <Alert variant="info">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            Chính sách bảo mật: Trang này chỉ cung cấp metadata tổng hợp ở chế độ chỉ đọc để phục
            vụ vận hành hệ thống.
          </span>
        </div>
      </Alert>
    </div>
  );
}
