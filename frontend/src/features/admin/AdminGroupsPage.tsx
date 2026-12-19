import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, Pagination, SearchInput, Table } from '@/components/ui';
import { adminApi } from '@/services/endpoints/admin.api';
import { formatDateTime } from '@/utils/format';

const PAGE_SIZE = 10;

export function AdminGroupsPage() {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<'name' | 'memberCount' | 'createdAt'>('createdAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);

  const { data, isPending, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ['admin', 'groups', page, search],
    queryFn: () => adminApi.listGroups({ page, size: PAGE_SIZE, search }),
    placeholderData: (previous, query) => query?.queryKey[3] === search ? previous : undefined,
  });

  const sortedItems = [...(data?.items || [])].sort((a, b) => {
    const cmp =
      sortKey === 'memberCount'
        ? a.memberCount - b.memberCount
        : String(a[sortKey]).localeCompare(String(b[sortKey]));
    return sortAsc ? cmp : -cmp;
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="gs-page-title">Quản lý nhóm (Metadata)</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Chế độ chỉ đọc metadata nhóm — không hiển thị nội dung lịch riêng hay bình chọn chi tiết.
        </p>
      </div>

      <Card className="space-y-4">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(0);
          }}
          placeholder="Tìm theo tên nhóm hoặc email trưởng nhóm..."
          className="w-full sm:w-72"
        />

        <Table
          loading={isPending}
          error={error?.message}
          onRetry={() => void refetch()}
          data={sortedItems}
          rowKey={(g) => g.id}
          sortKey={sortKey}
          onSort={(key) => {
            const k = key as 'name' | 'memberCount' | 'createdAt';
            if (sortKey === k) setSortAsc((v) => !v);
            else {
              setSortKey(k);
              setSortAsc(true);
            }
          }}
          columns={[
            {
              key: 'name',
              header: 'Tên nhóm',
              sortable: true,
              render: (g) => (
                <Link
                  to={`/admin/groups/${g.id}`}
                  className="font-medium text-[var(--color-primary)] hover:underline"
                >
                  {g.name}
                </Link>
              ),
            },
            { key: 'ownerEmail', header: 'Trưởng nhóm', render: (g) => g.ownerEmail },
            {
              key: 'memberCount',
              header: 'Số thành viên',
              sortable: true,
              render: (g) => <span className="tabular-nums font-medium">{g.memberCount}</span>,
            },
            {
              key: 'status',
              header: 'Trạng thái',
              render: (g) => (
                <Badge tone={g.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
                  {g.status === 'ACTIVE' ? 'Hoạt động' : 'Lưu trữ'}
                </Badge>
              ),
            },
            {
              key: 'createdAt',
              header: 'Ngày tạo',
              sortable: true,
              render: (g) => <span className="text-xs tabular-nums">{formatDateTime(g.createdAt)}</span>,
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
    </div>
  );
}
