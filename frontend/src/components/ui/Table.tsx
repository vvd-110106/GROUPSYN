import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Display';

export interface TableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  render: (row: T) => ReactNode;
}

interface TableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  sortKey?: string;
  sortDirection?: 'asc' | 'desc';
  onSort?: (key: string) => void;
}

export function Table<T>({
  columns,
  data,
  rowKey,
  loading = false,
  error,
  onRetry,
  emptyTitle = 'Chưa có dữ liệu',
  emptyDescription = 'Không tìm thấy bản ghi nào phù hợp với bộ lọc hiện tại.',
  sortKey,
  sortDirection,
  onSort,
}: TableProps<T>) {
  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  if (loading) {
    return (
      <div className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (data.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  const hasSorting = Boolean(onSort && columns.some((column) => column.sortable));

  return (
    <div className="min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] sm:overflow-x-auto">
      <table role="table" className="block w-full border-collapse text-left text-sm sm:table">
        <thead
          role="rowgroup"
          className={`${hasSorting ? 'block overflow-x-auto' : 'max-sm:sr-only'} rounded-t-xl border-b border-[var(--color-divider)] bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-secondary)] sm:table-header-group`}
        >
          <tr role="row" className="flex flex-wrap px-2 sm:table-row sm:px-0">
            {columns.map((col) => {
              const isSortable = Boolean(col.sortable && onSort);
              const isActiveSort = isSortable && sortKey === col.key;
              const ariaSort = isSortable
                ? isActiveSort && sortDirection
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
                : undefined;

              return (
                <th
                  key={col.key}
                  role="columnheader"
                  scope="col"
                  aria-sort={ariaSort}
                  className={`${isSortable ? 'flex' : 'max-sm:sr-only'} px-2 py-3 whitespace-nowrap sm:table-cell sm:px-4`}
                >
                  {isSortable ? (
                    <button
                      type="button"
                      onClick={() => onSort?.(col.key)}
                      className={`inline-flex items-center gap-1 transition hover:text-[var(--color-text-primary)] ${
                        isActiveSort ? 'text-[var(--color-primary)]' : ''
                      }`}
                    >
                      {col.header}
                      {isActiveSort && sortDirection === 'asc' ? (
                        <ArrowUp aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      ) : isActiveSort && sortDirection === 'desc' ? (
                        <ArrowDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <ArrowUpDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y divide-[var(--color-divider)] sm:table-row-group">
          {data.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              className="grid grid-cols-2 gap-3 p-3 transition-colors hover:bg-[var(--color-bg-elevated)]/55 sm:table-row sm:p-0"
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  role="cell"
                  className="min-w-0 wrap-anywhere first:col-span-2 sm:px-4 sm:py-3.5"
                >
                  {col.header && (
                    <span aria-hidden="true" className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)] sm:hidden">
                      {col.header}
                    </span>
                  )}
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  label = 'Phân trang',
  pending = false,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems?: number;
  pageSize?: number;
  label?: string;
  pending?: boolean;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;

  const range = totalItems && pageSize
    ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, totalItems)} / ${totalItems} mục`
    : undefined;

  return (
    <nav aria-label={label} aria-busy={pending} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--color-divider)] pt-3 text-xs text-[var(--color-text-secondary)]">
      <span aria-live="polite" className="tabular-nums">
        {range ?? (typeof totalItems === 'number' ? `Tổng ${totalItems} mục` : '')}
      </span>
      <div className="flex items-center gap-2" aria-live="polite">
        <Button
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={pending || page <= 0}
          onClick={() => onPageChange(page - 1)}
          leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
        >
          Trước
        </Button>
        <span className="font-medium whitespace-nowrap tabular-nums">
          Trang {page + 1} / {Math.max(1, totalPages)}
        </span>
        <Button
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={pending || page + 1 >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Sau
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </nav>
  );
}

export function PaginatedList<T>({
  items,
  pageSize,
  label,
  children,
}: {
  items: T[];
  pageSize: number;
  label: string;
  children: (visibleItems: T[], firstIndex: number) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  if (page !== currentPage) setPage(currentPage);
  const firstIndex = currentPage * pageSize;

  return (
    <>
      {children(items.slice(firstIndex, firstIndex + pageSize), firstIndex)}
      <Pagination
        label={label}
        page={currentPage}
        totalPages={totalPages}
        totalItems={items.length}
        pageSize={pageSize}
        onPageChange={setPage}
      />
    </>
  );
}
