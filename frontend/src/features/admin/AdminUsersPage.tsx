import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Unlock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FormField,
  Pagination,
  SearchInput,
  Select,
  Table,
  Textarea,
  useToast,
} from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { adminApi } from '@/services/endpoints/admin.api';
import type { AdminUserDto } from '@/types/admin';
import type { NormalizedApiError, PageResponse } from '@/types/api';
import { formatDateTime } from '@/utils/format';

const PAGE_SIZE = 5;

export function AdminUsersPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [sortKey, setSortKey] = useState<'fullName' | 'status' | 'createdAt'>('createdAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);
  const [targetUser, setTargetUser] = useState<AdminUserDto | null>(null);
  const [reason, setReason] = useState('');

  const sortParam = `${sortKey},${sortAsc ? 'asc' : 'desc'}`;

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery<
    PageResponse<AdminUserDto>,
    NormalizedApiError
  >({
    queryKey: ['admin', 'users', page, search, status, role, sortParam],
    queryFn: ({ signal }) =>
      adminApi.listUsers(
        {
          page,
          size: PAGE_SIZE,
          search: search.trim() || undefined,
          status: status || undefined,
          role: role || undefined,
          sort: sortParam,
        },
        signal,
      ),
    retry: (failureCount, err) => err.status !== 403 && err.status !== 404 && failureCount < 1,
    placeholderData: (previous, query) =>
      query?.queryKey[3] === search &&
      query?.queryKey[4] === status &&
      query?.queryKey[5] === role &&
      query?.queryKey[6] === sortParam
        ? previous
        : undefined,
  });

  const isForbidden = error?.status === 403;

  const statusMutation = useMutation({
    mutationFn: ({ userId, nextStatus, reasonText }: { userId: number; nextStatus: 'ACTIVE' | 'LOCKED'; reasonText: string }) =>
      adminApi.updateUserStatus(userId, { status: nextStatus, reason: reasonText }),
    onSuccess: (_updated, variables) => {
      if (status) setPage(0);
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'user', variables.userId] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      toast.show('Đã cập nhật trạng thái tài khoản người dùng!', 'success');
      setTargetUser(null);
      setReason('');
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Quản lý người dùng</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tìm kiếm, lọc trạng thái và khóa/mở khóa tài khoản có ghi nhận Audit Log bắt buộc.
        </p>
      </div>

      {isForbidden ? (
        <Alert variant="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error?.message || 'Bạn không có quyền truy cập danh sách người dùng (403).'}</span>
            <Link to={ROUTES.FORBIDDEN} className="text-xs font-semibold underline">
              Xem chi tiết quyền truy cập
            </Link>
          </div>
        </Alert>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(0);
              }}
              placeholder="Tìm theo tên hoặc email..."
              className="w-full sm:w-64"
            />
            <Select
              aria-label="Lọc người dùng theo trạng thái"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
              className="w-full sm:w-48"
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'ACTIVE', label: 'Đang hoạt động' },
                { value: 'LOCKED', label: 'Đã bị khóa' },
              ]}
            />
            <Select
              aria-label="Lọc người dùng theo vai trò"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(0);
              }}
              className="w-full sm:w-44"
              options={[
                { value: '', label: 'Tất cả vai trò' },
                { value: 'USER', label: 'Người dùng' },
                { value: 'ADMIN', label: 'Quản trị viên' },
              ]}
            />
          </div>

          <Table
            loading={isPending}
            error={error?.message}
            onRetry={() => void refetch()}
            data={data?.items || []}
            rowKey={(u) => u.id}
            sortKey={sortKey}
            sortDirection={sortAsc ? 'asc' : 'desc'}
            onSort={(key) => {
              const k = key as 'fullName' | 'status' | 'createdAt';
              if (sortKey === k) setSortAsc((v) => !v);
              else {
                setSortKey(k);
                setSortAsc(true);
              }
              setPage(0);
            }}
          columns={[
            {
              key: 'fullName',
              header: 'Người dùng',
              sortable: true,
              render: (u) => (
                <Link
                  to={`/admin/users/${u.id}`}
                  className="flex min-w-0 items-center gap-2.5 font-medium text-[var(--color-primary)] hover:underline"
                >
                  <Avatar name={u.fullName} size="sm" />
                  <div className="min-w-0">
                    <div className="wrap-anywhere">{u.fullName}</div>
                    <div className="wrap-anywhere text-xs font-normal text-[var(--color-text-secondary)]">
                      {u.email}
                    </div>
                  </div>
                </Link>
              ),
            },
            {
              key: 'role',
              header: 'Vai trò',
              render: (u) => (
                <Badge tone={u.role === 'ADMIN' ? 'ai' : 'neutral'}>{u.role}</Badge>
              ),
            },
            {
              key: 'status',
              header: 'Trạng thái',
              sortable: true,
              render: (u) => (
                <Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'} dot>
                  {u.status === 'ACTIVE' ? 'Hoạt động' : 'Đã khóa'}
                </Badge>
              ),
            },
            {
              key: 'createdAt',
              header: 'Ngày tạo',
              sortable: true,
              render: (u) => <span className="text-xs tabular-nums">{formatDateTime(u.createdAt)}</span>,
            },
            {
              key: 'actions',
              header: 'Thao tác',
              render: (u) => (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setTargetUser(u);
                    setReason('');
                  }}
                >
                  {u.status === 'ACTIVE' ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      Khóa
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      Mở khóa
                    </>
                  )}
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
      )}

      <ConfirmDialog
        open={Boolean(targetUser)}
        onClose={() => setTargetUser(null)}
        title={
          targetUser?.status === 'ACTIVE'
            ? `Khóa tài khoản: ${targetUser.fullName}`
            : `Mở khóa tài khoản: ${targetUser?.fullName}`
        }
        description={targetUser?.status === 'ACTIVE'
          ? 'Tài khoản này sẽ bị khóa và các phiên đăng nhập hiện tại sẽ bị thu hồi. Lý do sẽ được ghi vào Nhật ký quản trị.'
          : 'Người dùng có thể đăng nhập lại sau khi mở khóa. Lý do sẽ được ghi vào Nhật ký quản trị.'}
        confirmLabel={targetUser?.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
        variant={targetUser?.status === 'ACTIVE' ? 'danger' : 'primary'}
        formValues={[reason]}
        onConfirm={async () => {
          if (!targetUser) return;
          if (!reason.trim()) throw new Error('Bắt buộc nhập lý do thay đổi trạng thái.');
          await statusMutation.mutateAsync({
            userId: targetUser.id,
            nextStatus: targetUser.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
            reasonText: reason.trim(),
          });
        }}
      >
        <FormField label="Lý do thực hiện" htmlFor="admin-user-status-reason" required>
          <Textarea
            id="admin-user-status-reason"
            aria-label="Lý do thực hiện"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Nhập lý do rõ ràng để lưu vào Audit Log..."
          />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}
