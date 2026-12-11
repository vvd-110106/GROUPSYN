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
  FormField,
  Modal,
  Pagination,
  SearchInput,
  Select,
  Table,
  Textarea,
  useToast,
} from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';
import type { AdminUserDto } from '@/types/admin';
import { formatDateTime } from '@/utils/format';

export function AdminUsersPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sortKey, setSortKey] = useState<'fullName' | 'status' | 'createdAt'>('createdAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);
  const [targetUser, setTargetUser] = useState<AdminUserDto | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const { data } = useQuery({
    queryKey: ['admin', 'users', page, search, status],
    queryFn: () => adminApi.listUsers({ page, size: 10, search, status }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, nextStatus, reasonText }: { userId: number; nextStatus: 'ACTIVE' | 'LOCKED'; reasonText: string }) =>
      adminApi.updateUserStatus(userId, { status: nextStatus, reason: reasonText }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      toast.show('Đã cập nhật trạng thái tài khoản người dùng!', 'success');
      setTargetUser(null);
      setReason('');
      setError('');
    },
    onError: (err: { message?: string }) => {
      setError(err.message || 'Không thể cập nhật trạng thái người dùng.');
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quản lý người dùng</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tìm kiếm, lọc trạng thái và khóa/mở khóa tài khoản có ghi nhận Audit Log bắt buộc.
        </p>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(0);
            }}
            placeholder="Tìm theo tên hoặc email..."
            className="w-64"
          />
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
            className="w-44"
            options={[
              { value: '', label: 'Tất cả trạng thái' },
              { value: 'ACTIVE', label: 'Đang hoạt động' },
              { value: 'LOCKED', label: 'Đã bị khóa' },
            ]}
          />
        </div>

        <Table
          data={[...(data?.items || [])].sort((a, b) => {
            const cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
            return sortAsc ? cmp : -cmp;
          })}
          rowKey={(u) => u.id}
          sortKey={sortKey}
          onSort={(key) => {
            const k = key as 'fullName' | 'status' | 'createdAt';
            if (sortKey === k) setSortAsc((v) => !v);
            else {
              setSortKey(k);
              setSortAsc(true);
            }
          }}
          columns={[
            {
              key: 'fullName',
              header: 'Người dùng',
              sortable: true,
              render: (u) => (
                <Link
                  to={`/admin/users/${u.id}`}
                  className="flex items-center gap-2.5 font-medium text-[var(--color-primary)] hover:underline"
                >
                  <Avatar name={u.fullName} size="sm" />
                  <div>
                    <div>{u.fullName}</div>
                    <div className="text-xs font-normal text-[var(--color-text-secondary)]">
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
                  variant={u.status === 'ACTIVE' ? 'danger' : 'secondary'}
                  onClick={() => {
                    setTargetUser(u);
                    setReason('');
                    setError('');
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

        <Pagination page={page} totalPages={data?.totalPages || 1} onPageChange={setPage} />
      </Card>

      <Modal
        open={Boolean(targetUser)}
        onClose={() => setTargetUser(null)}
        title={
          targetUser?.status === 'ACTIVE'
            ? `Khóa tài khoản: ${targetUser.fullName}`
            : `Mở khóa tài khoản: ${targetUser?.fullName}`
        }
        size="sm"
      >
        {targetUser && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim()) {
                setError('Bắt buộc nhập lý do thay đổi trạng thái.');
                return;
              }
              setError('');
              statusMutation.mutate({
                userId: targetUser.id,
                nextStatus: targetUser.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE',
                reasonText: reason.trim(),
              });
            }}
            className="space-y-4"
          >
            {targetUser.status === 'ACTIVE' && (
              <Alert variant="warning">
                Khóa tài khoản sẽ thu hồi toàn bộ phiên đăng nhập hiện tại của người dùng này ngay
                lập tức và ghi vào Nhật ký quản trị.
              </Alert>
            )}
            {error && <Alert variant="danger">{error}</Alert>}

            <FormField label="Lý do thực hiện" required>
              <Textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Nhập lý do rõ ràng để lưu vào Audit Log..."
              />
            </FormField>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setTargetUser(null)}>
                Hủy
              </Button>
              <Button
                type="submit"
                variant={targetUser.status === 'ACTIVE' ? 'danger' : 'primary'}
                loading={statusMutation.isPending}
              >
                Xác nhận
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
