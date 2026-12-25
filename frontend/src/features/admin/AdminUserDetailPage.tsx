import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock, Unlock } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import { useAuthStore } from '@/stores/authStore';
import type { AdminUserDto } from '@/types/admin';
import type { NormalizedApiError } from '@/types/api';
import { formatDateTimeInTimeZone, resolveDisplayTimeZone } from '@/utils/format';

const MAX_REASON_LENGTH = 500;

export function AdminUserDetailPage() {
  const { userId } = useParams();
  const id = Number(userId);
  const isValidId = Number.isInteger(id) && id > 0;
  const toast = useToast();
  const queryClient = useQueryClient();
  const userTimeZone = useAuthStore((s) => s.user?.timezone);
  const displayTimeZone = resolveDisplayTimeZone(userTimeZone);

  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');

  const { data: user, isPending, error, refetch } = useQuery<AdminUserDto, NormalizedApiError>({
    queryKey: ['admin', 'user', id],
    queryFn: ({ signal }) => adminApi.userDetail(id, signal),
    enabled: isValidId,
    retry: (failureCount, err) => err.status !== 403 && err.status !== 404 && failureCount < 1,
  });

  const statusMutation = useMutation({
    mutationFn: ({ nextStatus, reasonText }: { nextStatus: 'ACTIVE' | 'LOCKED'; reasonText: string }) =>
      adminApi.updateUserStatus(id, { status: nextStatus, reason: reasonText }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'user', id] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      toast.show('Đã cập nhật trạng thái tài khoản người dùng!', 'success');
      setStatusDialogOpen(false);
      setReason('');
      setReasonError('');
    },
  });

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Quản lý người dùng', to: ROUTES.ADMIN_USERS },
          { label: user?.fullName || (isValidId ? `Người dùng #${id}` : 'Không hợp lệ') },
        ]}
      />

      {!isValidId ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Mã người dùng không hợp lệ.</span>
            <Link to={ROUTES.ADMIN_USERS} className="inline-flex items-center gap-1 text-xs font-semibold underline">
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại danh sách
            </Link>
          </div>
        </Alert>
      ) : error ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error.message || 'Không thể tải thông tin người dùng.'}</span>
            <div className="flex items-center gap-2">
              {error.status !== 403 && error.status !== 404 && (
                <Button size="sm" variant="secondary" onClick={() => void refetch()}>
                  Thử lại
                </Button>
              )}
              <Link to={ROUTES.ADMIN_USERS}>
                <Button size="sm" variant="secondary">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Về danh sách
                </Button>
              </Link>
            </div>
          </div>
        </Alert>
      ) : isPending || !user ? (
        <Card className="space-y-4">
          <div className="flex items-center gap-4">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-64" />
            </div>
          </div>
          <div className="grid gap-3 border-t border-[var(--color-border)] pt-4 sm:grid-cols-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <Avatar name={user.fullName} size="lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="gs-page-title break-words">{user.fullName}</h1>
                  <Badge tone={user.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                    {user.status === 'ACTIVE' ? 'Hoạt động' : 'Đã khóa'}
                  </Badge>
                </div>
                <p className="wrap-anywhere text-sm text-[var(--color-text-secondary)]">
                  {user.email}
                </p>
              </div>
            </div>

            <Button
              size="sm"
              variant={user.status === 'ACTIVE' ? 'danger' : 'primary'}
              onClick={() => {
                setReason('');
                setReasonError('');
                setStatusDialogOpen(true);
              }}
            >
              {user.status === 'ACTIVE' ? (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  Khóa tài khoản
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  Mở khóa tài khoản
                </>
              )}
            </Button>
          </div>

          <div className="grid gap-3 border-t border-[var(--color-border)] pt-4 text-sm sm:grid-cols-3">
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Vai trò</span>
              <div className="mt-0.5 font-semibold">{user.role}</div>
            </div>
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Ngày tạo</span>
              <div className="mt-0.5 font-semibold">
                {formatDateTimeInTimeZone(user.createdAt, displayTimeZone)}
              </div>
            </div>
            <div>
              <span className="text-xs text-[var(--color-text-secondary)]">Lý do khóa (nếu có)</span>
              <div className="mt-0.5 break-words font-semibold">{user.lockReason || 'Không có'}</div>
            </div>
          </div>
        </Card>
      )}

      <Alert variant="info">
        Quyền riêng tư: Quản trị viên chỉ được xem thông tin hồ sơ cơ bản, tuyệt đối không truy cập
        lịch cá nhân hoặc nội dung prompt AI của người dùng.
      </Alert>

      {user && (
        <ConfirmDialog
          open={statusDialogOpen}
          onClose={() => {
            setStatusDialogOpen(false);
            setReason('');
            setReasonError('');
          }}
          title={
            user.status === 'ACTIVE'
              ? `Khóa tài khoản: ${user.fullName}`
              : `Mở khóa tài khoản: ${user.fullName}`
          }
          description={
            user.status === 'ACTIVE'
              ? 'Tài khoản này sẽ bị khóa và các phiên đăng nhập hiện tại sẽ bị thu hồi ngay lập tức. Lý do sẽ được ghi vào Nhật ký quản trị.'
              : 'Người dùng có thể đăng nhập lại bằng phiên mới sau khi mở khóa. Lý do sẽ được ghi vào Nhật ký quản trị.'
          }
          confirmLabel={user.status === 'ACTIVE' ? 'Xác nhận khóa' : 'Xác nhận mở khóa'}
          variant={user.status === 'ACTIVE' ? 'danger' : 'primary'}
          formValues={[reason]}
          onConfirm={async () => {
            const trimmed = reason.trim();
            if (!trimmed) {
              setReasonError('Bắt buộc nhập lý do thay đổi trạng thái.');
              document.getElementById('admin-user-detail-reason')?.focus();
              return false;
            }
            if (trimmed.length > MAX_REASON_LENGTH) {
              setReasonError(`Lý do thay đổi trạng thái tối đa ${MAX_REASON_LENGTH} ký tự.`);
              document.getElementById('admin-user-detail-reason')?.focus();
              return false;
            }
            setReasonError('');
            await statusMutation.mutateAsync({
              nextStatus: user.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
              reasonText: trimmed,
            });
          }}
        >
          <FormField
            label="Lý do thực hiện"
            htmlFor="admin-user-detail-reason"
            required
            error={reasonError}
            hint={`${reason.trim().length}/${MAX_REASON_LENGTH} ký tự`}
          >
            <Textarea
              id="admin-user-detail-reason"
              aria-label="Lý do thực hiện"
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError('');
              }}
              placeholder="Nhập lý do rõ ràng để lưu vào Audit Log..."
            />
          </FormField>
        </ConfirmDialog>
      )}
    </div>
  );
}
