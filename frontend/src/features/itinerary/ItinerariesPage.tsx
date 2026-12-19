import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Calendar, MapPin, Sparkles, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveItineraryCover } from '@/components/media/mediaCatalog';
import { Badge, Button, Card, EmptyState, SearchInput, Skeleton } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import { formatVnd } from '@/utils/format';

export function ItinerariesPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CONFIRMED' | 'DRAFT'>('ALL');

  const { data: itineraries = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['itineraries'],
    queryFn: itinerariesApi.list,
  });

  const filtered = itineraries.filter((it) => {
    const matchSearch =
      !search.trim() ||
      it.title.toLowerCase().includes(search.toLowerCase()) ||
      (it.destination || '').toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'ALL' || it.status === statusFilter;
    return matchSearch && matchStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="gs-page-title">Kế hoạch &amp; Lịch trình AI</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Quản lý timeline chi tiết, khóa hoạt động yêu thích, ngân sách, checklist và thời tiết.
          </p>
        </div>

        <Link to={ROUTES.ITINERARY_NEW}>
          <Button variant="ai" size="sm">
            <Sparkles className="h-4 w-4" />
            Tạo kế hoạch AI
          </Button>
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(
            [
              { id: 'ALL', label: 'Tất cả' },
              { id: 'CONFIRMED', label: 'Đã xác nhận' },
              { id: 'DRAFT', label: 'Bản nháp' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                statusFilter === s.id
                  ? 'bg-[var(--color-brand-action)] text-white'
                  : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo tên hoặc điểm đến..."
          className="w-64"
        />
      </div>

      {isError ? <Card><p role="alert">Không thể tải lịch trình.</p>
        <Button onClick={() => void refetch()}>Thử lại</Button></Card> : isLoading ? (
        <div className="grid gap-5 md:grid-cols-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-6 w-6" />}
          title="Chưa có lịch trình nào"
          description="Hãy để AI giúp bạn tạo một lịch trình hoàn chỉnh theo ngân sách, địa điểm và sở thích của nhóm."
          action={
            <Link to={ROUTES.ITINERARY_NEW}>
              <Button variant="ai" size="sm">
                <Sparkles className="h-4 w-4" />
                Tạo kế hoạch AI đầu tiên
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {filtered.map((it) => {
            const totalCost = it.items.reduce((sum, i) => sum + i.estimatedCost, 0);
            const coverUrl = resolveItineraryCover(it);
            return (
              <Card
                key={it.id}
                padding="none"
                interactive
                className="group flex flex-col justify-between overflow-hidden"
              >
                <div>
                  <SmartImage src={coverUrl} alt={it.title} aspect="16/9" zoomOnHover>
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                    <div className="absolute inset-x-4 top-3 flex items-center justify-between gap-2">
                      <Badge tone={it.status === 'CONFIRMED' ? 'success' : 'warning'} dot>
                        {it.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Bản nháp'}
                      </Badge>
                      {it.aiGenerated && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-ai-action)] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          <Sparkles className="h-3 w-3" />
                          Sinh bởi AI
                        </span>
                      )}
                    </div>
                    <div className="absolute inset-x-4 bottom-3 flex items-center justify-between text-xs text-white">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <MapPin className="h-3.5 w-3.5 text-indigo-300" />
                        {it.destination || 'Chưa có điểm đến'}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                        <Calendar className="h-3.5 w-3.5 text-indigo-300" />
                        {it.planDate}
                      </span>
                    </div>
                  </SmartImage>

                  <div className="space-y-3 p-4">
                    <h2 className="text-base font-bold tracking-tight">{it.title}</h2>

                    <div className="flex flex-wrap gap-1.5">
                      {it.items.slice(0, 3).map((item) => (
                        <span
                          key={item.id}
                          className="rounded-lg bg-[var(--color-bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--color-text-secondary)]"
                        >
                          {item.placeName || item.title}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--color-divider)] px-4 py-3">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1 font-bold text-[var(--color-text-primary)] tabular-nums">
                      <Wallet className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                      {formatVnd(totalCost)}
                    </span>
                    <span className="text-[var(--color-text-muted)]">·</span>
                    <span className="text-[var(--color-text-secondary)]">
                      {it.items.length} hoạt động
                    </span>
                  </div>

                  <Link
                    to={`/app/itineraries/${it.id}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
                  >
                    Mở chi tiết
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
