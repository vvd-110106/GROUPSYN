import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Clock,
  Coffee,
  Compass,
  Expand,
  Heart,
  MapPin,
  Navigation,
  Palette,
  Plus,
  Sparkles,
  Ticket,
  Trees,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AiRecommendationBanner, AiStatePanel } from '@/components/ai';
import { ImageGalleryLightbox } from '@/components/media/ImageGalleryLightbox';
import { SmartImage } from '@/components/media/SmartImage';
import { resolvePlaceMedia } from '@/components/media/mediaCatalog';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  FormField,
  Modal,
  SearchInput,
  Select,
  Skeleton,
  SortSelect,
  useToast,
} from '@/components/ui';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import type { PlaceRecommendationDto } from '@/types/itinerary';
import { formatVnd } from '@/utils/format';

const INTERESTS = [
  { id: 'Tất cả', icon: Compass },
  { id: 'Cà phê', icon: Coffee },
  { id: 'Ẩm thực', icon: Utensils },
  { id: 'Nghệ thuật', icon: Palette },
  { id: 'Ngoài trời', icon: Trees },
  { id: 'Giải trí', icon: Ticket },
  { id: 'Học tập', icon: BookOpen },
] as const;

function buildProposalReason(place: PlaceRecommendationDto): string {
  if (place.aiReason) return place.aiReason;
  const env = place.indoor ? 'không gian trong nhà ổn định' : 'không gian ngoài trời thoáng đãng';
  return `Cách ${place.distanceKm} km, chi phí khoảng ${formatVnd(place.estimatedCostVnd)}/người, phù hợp với ${env}.`;
}

export function DiscoverPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const initialInterest = searchParams.get('interest') || 'Tất cả';
  const initialQuery = searchParams.get('q') || '';
  const initialBudget = searchParams.get('budget') || '200000';

  const [interest, setInterest] = useState(
    INTERESTS.some((i) => i.id === initialInterest) ? initialInterest : 'Tất cả',
  );
  const [keyword, setKeyword] = useState(initialQuery);
  const [maxDistanceKm, setMaxDistanceKm] = useState('10');
  const [maxBudgetVnd, setMaxBudgetVnd] = useState(
    ['70000', '100000', '200000', '500000'].includes(initialBudget) ? initialBudget : '200000',
  );
  const [sortBy, setSortBy] = useState('score');
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [selectedPlace, setSelectedPlace] = useState<PlaceRecommendationDto | null>(null);
  const [addModalPlace, setAddModalPlace] = useState<PlaceRecommendationDto | null>(null);
  const [targetItineraryId, setTargetItineraryId] = useState('1');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const { data: places = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['recommendations', interest, maxDistanceKm, maxBudgetVnd],
    queryFn: () =>
      itinerariesApi.searchRecommendations({
        interest,
        maxDistanceKm: Number(maxDistanceKm),
        maxBudgetVnd: Number(maxBudgetVnd),
      }),
  });

  const { data: itineraries = [] } = useQuery({
    queryKey: ['itineraries'],
    queryFn: itinerariesApi.list,
  });

  const addToItinerary = useMutation({
    mutationFn: (place: PlaceRecommendationDto) => {
      const media = resolvePlaceMedia(place);
      return itinerariesApi.addItem(Number(targetItineraryId), {
        title: `Trải nghiệm tại ${place.name}`,
        placeName: place.name,
        address: place.address,
        startTimeUtc: '2026-12-20T08:00:00Z',
        endTimeUtc: '2026-12-20T09:30:00Z',
        estimatedCost: place.estimatedCostVnd,
        costIsEstimated: true,
        dataSource: place.dataSource,
        locked: false,
        category: place.category,
        thumbnailUrl: media.url,
        imageSource: media.imageSource,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      queryClient.invalidateQueries({ queryKey: ['itinerary', Number(targetItineraryId)] });
      toast.success('Đã thêm địa điểm vào lịch trình!');
      setAddModalPlace(null);
      setSelectedPlace(null);
    },
  });

  const sortedPlaces = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const filtered = places.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(q)),
    );
    if (sortBy === 'distance') return filtered.sort((a, b) => a.distanceKm - b.distanceKm);
    if (sortBy === 'cost') return filtered.sort((a, b) => a.estimatedCostVnd - b.estimatedCostVnd);
    return filtered.sort((a, b) => b.score - a.score);
  }, [places, keyword, sortBy]);

  function toggleFavorite(id: string) {
    setFavorites((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const selectedMedia = selectedPlace ? resolvePlaceMedia(selectedPlace) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Khám phá &amp; Đề xuất hoạt động</h1>
            <Badge tone="ai">
              <Sparkles className="h-3 w-3" />
              Xếp hạng theo ngữ cảnh
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Tìm địa điểm phù hợp theo sở thích, bán kính di chuyển và chi phí ước tính từ OpenStreetMap.
          </p>
        </div>
        <span className="text-xs font-medium text-[var(--color-text-muted)] tabular-nums">
          Đang hiển thị {sortedPlaces.length} gợi ý
        </span>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {INTERESTS.map((item) => {
            const Icon = item.icon;
            const active = interest === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setInterest(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-[var(--color-primary)] text-white shadow-xs'
                    : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.id}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Tìm theo tên hoặc khu vực">
            <SearchInput
              value={keyword}
              onChange={setKeyword}
              placeholder="Cà phê, Ba Đình, bảo tàng..."
            />
          </FormField>

          <FormField label="Khoảng cách tối đa">
            <Select
              value={maxDistanceKm}
              onChange={(e) => setMaxDistanceKm(e.target.value)}
              options={[
                { value: '3', label: 'Trong bán kính 3 km' },
                { value: '5', label: 'Trong bán kính 5 km' },
                { value: '10', label: 'Trong bán kính 10 km' },
              ]}
            />
          </FormField>

          <FormField label="Ngân sách tối đa / người">
            <Select
              value={maxBudgetVnd}
              onChange={(e) => setMaxBudgetVnd(e.target.value)}
              options={[
                { value: '70000', label: 'Dưới 70.000 ₫' },
                { value: '100000', label: 'Dưới 100.000 ₫' },
                { value: '200000', label: 'Dưới 200.000 ₫' },
                { value: '500000', label: 'Dưới 500.000 ₫' },
              ]}
            />
          </FormField>

          <FormField label="Sắp xếp theo">
            <SortSelect
              value={sortBy}
              onChange={setSortBy}
              options={[
                { value: 'score', label: 'Phù hợp tiêu chí nhất' },
                { value: 'distance', label: 'Gần nhất trước' },
                { value: 'cost', label: 'Chi phí thấp nhất' },
              ]}
            />
          </FormField>
        </div>
      </Card>

      {isError ? (
        <AiStatePanel
          state="error"
          title="Không thể tải danh sách đề xuất AI"
          description="Kết nối đến dịch vụ gợi ý địa điểm tạm thời gián đoạn. Vui lòng thử lại."
          onRetry={() => refetch()}
        />
      ) : isLoading ? (
        <div className="space-y-4">
          <AiStatePanel
            state="loading"
            title="Syncy AI đang xếp hạng địa điểm theo sở thích và ngân sách..."
          />
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        </div>
      ) : sortedPlaces.length === 0 ? (
        <EmptyState
          title="Không tìm thấy địa điểm khớp bộ lọc"
          description="Thử nới rộng khoảng cách, tăng mức ngân sách tối đa hoặc chuyển sang danh mục Tất cả."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setInterest('Tất cả');
                setKeyword('');
                setMaxDistanceKm('10');
                setMaxBudgetVnd('200000');
              }}
            >
              Đặt lại bộ lọc
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          <AiRecommendationBanner
            title="Syncy AI đề xuất dành riêng cho bạn"
            subtitle={`Ưu tiên theo "${interest}", bán kính ≤ ${maxDistanceKm} km và ngân sách ≤ ${formatVnd(Number(maxBudgetVnd))}/người.`}
            phase="MVP_ACTIVE"
          >
            <div className="grid gap-3 md:grid-cols-2">
              {sortedPlaces.slice(0, 2).map((topPlace) => {
                const topMedia = resolvePlaceMedia(topPlace);
                return (
                  <div
                    key={`ai-top-${topPlace.id}`}
                    className="flex items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-2.5 shadow-xs"
                  >
                    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg">
                      <SmartImage
                        src={topMedia.url}
                        alt={topPlace.name}
                        aspect="4/3"
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-[var(--color-text-primary)]">
                          {topPlace.name}
                        </span>
                        <Badge tone="ai">{topPlace.score}% khớp</Badge>
                      </div>
                      <p className="line-clamp-1 text-xs text-[var(--color-text-secondary)]">
                        {buildProposalReason(topPlace)}
                      </p>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--color-text-muted)] tabular-nums">
                          {topPlace.distanceKm} km · ~{formatVnd(topPlace.estimatedCostVnd)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAddModalPlace(topPlace)}
                          className="font-semibold text-[var(--color-ai-accent)] hover:underline"
                        >
                          + Thêm vào kế hoạch
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </AiRecommendationBanner>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {sortedPlaces.map((place) => {
            const media = resolvePlaceMedia(place);
            const liked = Boolean(favorites[place.id]);
            return (
              <Card
                key={place.id}
                padding="none"
                interactive
                className="group flex flex-col justify-between overflow-hidden"
              >
                <div>
                  <SmartImage
                    src={media.url}
                    alt={place.name}
                    aspect="16/10"
                    zoomOnHover
                    imageSource={media.imageSource}
                  >
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/50 via-transparent to-slate-950/15" />
                    <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                      <span className="rounded-full bg-slate-950/70 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
                        {place.category}
                      </span>
                      <button
                        type="button"
                        aria-label={liked ? 'Bỏ lưu địa điểm' : 'Lưu địa điểm'}
                        aria-pressed={liked}
                        onClick={() => toggleFavorite(place.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950/65 text-white backdrop-blur-sm transition hover:bg-slate-900"
                      >
                        <Heart
                          className={`h-4 w-4 ${
                            liked ? 'fill-rose-500 text-rose-500' : 'text-white'
                          }`}
                        />
                      </button>
                    </div>
                  </SmartImage>

                  <div className="space-y-3 p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-base font-bold tracking-tight">{place.name}</h2>
                        <Badge tone="ai">Điểm {place.score}</Badge>
                      </div>
                      <p className="mt-1 flex items-start gap-1 text-xs text-[var(--color-text-secondary)]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                        <span>{place.address}</span>
                      </p>
                    </div>

                    <p className="rounded-xl bg-[var(--color-bg-elevated)]/75 p-2.5 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                      <strong className="text-[var(--color-text-primary)]">Lý do đề xuất:</strong>{' '}
                      {buildProposalReason(place)}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Navigation className="h-3.5 w-3.5 text-[var(--color-info)]" />
                          {place.distanceKm} km
                        </span>
                        <Badge tone="neutral">{place.indoor ? 'Trong nhà' : 'Ngoài trời'}</Badge>
                      </div>
                      <span className="inline-flex items-center gap-1 font-bold text-[var(--color-text-primary)] tabular-nums">
                        <Wallet className="h-3.5 w-3.5 text-[var(--color-primary)]" />~
                        {formatVnd(place.estimatedCostVnd)}/người
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--color-divider)] px-4 py-3">
                  <span className="text-xs text-[var(--color-text-muted)]">
                    Nguồn: {place.dataSource}
                  </span>
                  <div className="flex gap-1.5">
                    <Button variant="secondary" size="sm" onClick={() => setSelectedPlace(place)}>
                      Chi tiết
                    </Button>
                    <Button size="sm" onClick={() => setAddModalPlace(place)}>
                      <Plus className="h-3.5 w-3.5" />
                      Thêm
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
          </div>
        </div>
      )}

      <Drawer
        open={Boolean(selectedPlace)}
        onClose={() => setSelectedPlace(null)}
        title={selectedPlace?.name || 'Chi tiết địa điểm'}
        side="right"
      >
        {selectedPlace && selectedMedia && (
          <div className="space-y-4">
            <div className="group relative overflow-hidden rounded-2xl border border-[var(--color-border)]">
              <SmartImage
                src={selectedMedia.url}
                alt={selectedPlace.name}
                aspect="16/10"
                zoomOnHover
                imageSource={selectedMedia.imageSource}
                showSourceBadge
              />
              <button
                type="button"
                aria-label="Phóng to thư viện ảnh"
                onClick={() => {
                  setLightboxIndex(0);
                  setLightboxOpen(true);
                }}
                className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-slate-950/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm transition hover:bg-slate-900"
              >
                <Expand className="h-3 w-3" />
                {selectedMedia.gallery.length} ảnh
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <Badge tone="primary">{selectedPlace.category}</Badge>
              <Badge tone="ai">Điểm tiêu chí {selectedPlace.score}/100</Badge>
              <Badge tone="neutral">{selectedPlace.dataSource}</Badge>
            </div>

            <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {selectedPlace.description}
            </p>

            <div className="space-y-2.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/50 p-3.5 text-xs">
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span>{selectedPlace.address}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span>Giờ mở cửa: {selectedPlace.openHours || '08:00 – 21:00'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span>
                  Khoảng cách: {selectedPlace.distanceKm} km · Chi phí ước tính:{' '}
                  <strong>{formatVnd(selectedPlace.estimatedCostVnd)}/người</strong>
                </span>
              </div>
            </div>

            {selectedPlace.tags && (
              <div className="flex flex-wrap gap-1.5">
                {selectedPlace.tags.map((t) => (
                  <Badge key={t} tone="neutral">
                    {t}
                  </Badge>
                ))}
              </div>
            )}

            <Button className="w-full" size="lg" onClick={() => setAddModalPlace(selectedPlace)}>
              <Plus className="h-4 w-4" />
              Thêm vào lịch trình
            </Button>
          </div>
        )}
      </Drawer>

      {selectedPlace && selectedMedia && (
        <ImageGalleryLightbox
          open={lightboxOpen}
          images={selectedMedia.gallery.map((url, idx) => ({
            url,
            alt: `${selectedPlace.name} - ảnh ${idx + 1}`,
            caption: selectedPlace.address,
          }))}
          activeIndex={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxOpen(false)}
          title={selectedPlace.name}
          imageSource={selectedMedia.imageSource}
        />
      )}

      <Modal
        open={Boolean(addModalPlace)}
        onClose={() => setAddModalPlace(null)}
        title="Thêm địa điểm vào lịch trình"
        size="sm"
      >
        {addModalPlace && (
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-text-secondary)]">
              Chọn lịch trình bạn muốn thêm <strong>{addModalPlace.name}</strong>:
            </p>
            <FormField label="Lịch trình đích">
              <Select
                value={targetItineraryId}
                onChange={(e) => setTargetItineraryId(e.target.value)}
                options={itineraries.map((i) => ({ value: String(i.id), label: i.title }))}
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAddModalPlace(null)}>
                Hủy
              </Button>
              <Button
                loading={addToItinerary.isPending}
                onClick={() => addToItinerary.mutate(addModalPlace)}
              >
                Xác nhận thêm
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
