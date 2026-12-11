import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Alert, Avatar, Badge, Breadcrumb, Card } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { formatDateTime } from '@/utils/format';

export function AdminUserDetailPage() {
  const { userId } = useParams();
  const id = Number(userId || 1);

  const { data: user } = useQuery({
    queryKey: ['admin', 'user', id],
    queryFn: () => adminApi.userDetail(id),
  });

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Quản lý người dùng', to: ROUTES.ADMIN_USERS },
          { label: user?.fullName || `User #${id}` },
        ]}
      />

      <Card className="space-y-4">
        <div className="flex items-center gap-4">
          <Avatar name={user?.fullName || 'User'} size="lg" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold">{user?.fullName || 'Đang tải...'}</h1>
              {user && (
                <Badge tone={user.status === 'ACTIVE' ? 'success' : 'danger'}>
                  {user.status === 'ACTIVE' ? 'Hoạt động' : 'Đã khóa'}
                </Badge>
              )}
            </div>
            <p className="text-sm text-[var(--color-text-secondary)]">{user?.email}</p>
          </div>
        </div>

        {user && (
          <div className="grid gap-3 border-t border-[var(--color-border)] pt-4 text-sm sm:grid-cols-3">
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Vai trò</span>
              <div className="mt-0.5 font-semibold">{user.role}</div>
            </div>
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Ngày tạo</span>
              <div className="mt-0.5 font-semibold">{formatDateTime(user.createdAt)}</div>
            </div>
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Lý do khóa (nếu có)</span>
              <div className="mt-0.5 font-semibold">{user.lockReason || 'Không có'}</div>
            </div>
          </div>
        )}
      </Card>

      <Alert variant="info">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            Quyền riêng tư: Quản trị viên chỉ được xem thông tin hồ sơ cơ bản, tuyệt đối không truy
            cập lịch cá nhân hoặc nội dung prompt AI của người dùng.
          </span>
        </div>
      </Alert>
    </div>
  );
}
