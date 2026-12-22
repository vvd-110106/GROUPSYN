import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Breadcrumb, Button, Card, Skeleton } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import type { AdminGroupMetadataDto } from '@/types/admin';
import type { NormalizedApiError } from '@/types/api';
import { formatDateTime } from '@/utils/format';

export function AdminGroupDetailPage() {
  const { groupId } = useParams();
  const id = Number(groupId);
  const isValidId = Number.isInteger(id) && id > 0;

  const {
    data: group,
    isPending,
    error,
    refetch,
  } = useQuery<AdminGroupMetadataDto, NormalizedApiError>({
    queryKey: ['admin', 'group', id],
    queryFn: ({ signal }) => adminApi.groupDetail(id, signal),
    enabled: isValidId,
    retry: (failureCount, err) =>
      err.status !== 400 &&
      err.status !== 401 &&
      err.status !== 403 &&
      err.status !== 404 &&
      failureCount < 1,
  });

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Quản lý nhóm', to: ROUTES.ADMIN_GROUPS },
          { label: group?.name || (isValidId ? `Nhóm #${id}` : 'Không hợp lệ') },
        ]}
      />

      {!isValidId ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Mã nhóm không hợp lệ.</span>
            <Link
              to={ROUTES.ADMIN_GROUPS}
              className="inline-flex items-center gap-1 text-xs font-semibold underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại danh sách nhóm
            </Link>
          </div>
        </Alert>
      ) : error ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {error.message ||
                (error.status === 404
                  ? 'Không tìm thấy nhóm.'
                  : 'Không thể tải thông tin metadata nhóm.')}
            </span>
            <div className="flex items-center gap-2">
              {error.status !== 400 && error.status !== 403 && error.status !== 404 && (
                <Button size="sm" variant="secondary" onClick={() => void refetch()}>
                  Thử lại
                </Button>
              )}
              <Link to={ROUTES.ADMIN_GROUPS}>
                <Button size="sm" variant="secondary">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Về danh sách nhóm
                </Button>
              </Link>
            </div>
          </div>
        </Alert>
      ) : isPending || !group ? (
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-6 w-24 rounded-full" />
          </div>
          <div className="grid gap-4 border-t border-[var(--color-border)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="gs-page-title wrap-anywhere">{group.name}</h1>
                <Badge tone={group.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
                  {group.status === 'ACTIVE' ? 'Hoạt động' : 'Lưu trữ'}
                </Badge>
              </div>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Metadata chỉ đọc — quản trị viên không có quyền chỉnh sửa hoặc xóa nhóm.
              </p>
            </div>
            <Link to={ROUTES.ADMIN_GROUPS}>
              <Button size="sm" variant="secondary">
                <ArrowLeft className="h-3.5 w-3.5" />
                Về danh sách
              </Button>
            </Link>
          </div>

          <div className="grid gap-4 border-t border-[var(--color-border)] pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0">
              <span className="text-xs text-[var(--color-text-secondary)]">Mã nhóm</span>
              <div className="mt-0.5 font-semibold tabular-nums">#{group.id}</div>
            </div>
            <div className="min-w-0">
              <span className="text-xs text-[var(--color-text-secondary)]">Email trưởng nhóm</span>
              <div className="mt-0.5 wrap-anywhere font-semibold">{group.ownerEmail}</div>
            </div>
            <div className="min-w-0">
              <span className="text-xs text-[var(--color-text-secondary)]">Số lượng thành viên</span>
              <div className="mt-0.5 font-semibold tabular-nums">{group.memberCount}</div>
            </div>
            <div className="min-w-0">
              <span className="text-xs text-[var(--color-text-secondary)]">Ngày tạo</span>
              <div className="mt-0.5 font-semibold tabular-nums">
                {formatDateTime(group.createdAt)}
              </div>
            </div>
          </div>
        </Card>
      )}

      <Alert variant="info">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Chính sách bảo mật: Trang này chỉ cung cấp metadata tổng hợp ở chế độ chỉ đọc để phục
            vụ vận hành hệ thống. Lịch cá nhân, bình chọn, sự kiện và lời mời riêng của nhóm được ẩn
            hoàn toàn.
          </span>
        </div>
      </Alert>
    </div>
  );
}
