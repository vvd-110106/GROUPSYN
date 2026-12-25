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
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Trees,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AiRecommendationBanner, AiStatePanel } from '@/components/ai';
import { ImageGalleryLightbox } from '@/components/media/ImageGalleryLightbox';
import { SmartImage } from '@/components/media/SmartImage';
import { resolvePlaceMedia } from '@/components/media/mediaCatalog';
import {
  Alert,
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  FormField,
  Input,
  ConfirmDialog,
  SearchInput,
  Select,
  Skeleton,
  SortSelect,
  useToast,
} from '@/components/ui';
import { itinerariesApi } from '@/services/endpoints/itineraries.api';
import type { PlaceRecommendationDto } from '@/types/itinerary';
import { formatVnd } from '@/utils/format';
import { itineraryInstant } from '@/utils/itineraryTime';

const INTERESTS = [
  { id: 'Tất cả', icon: Compass },
  { id: 'Cà phê', icon: Coffee },
  { id: 'Ẩm thực', icon: Utensils },
  { id: 'Nghệ thuật', icon: Palette },
  { id: 'Ngoài trời', icon: Trees },
  { id: 'Giải trí', icon: Ticket },
  { id: 'Học tập', icon: BookOpen },
] as const;
const EMPTY_PLACES: PlaceRecommendationDto[] = [];
const AI_TITLES = {
  GEMINI: 'Gợi ý từ Gemini',
  MOCK: 'Gợi ý từ chế độ mô phỏng',
  FALLBACK: 'Gợi ý dự phòng',
} as const;

function buildProposalReason(place: PlaceRecommendationDto): string {
  if (place.aiReason) return place.aiReason;
  return `${place.category} · ${distanceLabel(place.distanceKm)} · ${costLabel(place)}`;
}

function distanceLabel(km: number | null): string {
  return km == null ? 'Chưa rõ khoảng cách' : `${km.toLocaleString('vi-VN')} km`;
}

function costLabel(place: PlaceRecommendationDto): string {
  return place.estimatedCostVnd == null ? 'Chưa rõ chi phí'
    : `${place.costIsEstimated ? '~' : ''}${formatVnd(place.estimatedCostVnd)}/người`;
}

function PlaceSource({ source }: { source: string }) {
  return source === 'OpenStreetMap' ? (
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline underline-offset-2">
      © OpenStreetMap contributors
    </a>
  ) : source;
}

export function DiscoverPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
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
  const [targetItineraryId, setTargetItineraryId] = useState('');
  const [manualCost, setManualCost] = useState('');
  const [manualCostError, setManualCostError] = useState('');
  const addInFlightRef = useRef(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const { data: search, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['recommendations', interest, maxDistanceKm, maxBudgetVnd],
    queryFn: ({ signal }) =>
      itinerariesApi.searchRecommendations({
        interest,
        maxDistanceKm: Number(maxDistanceKm),
        maxBudgetVnd: Number(maxBudgetVnd),
      }, signal),
    retry: false,
    staleTime: 60_000,
  });
  const places = search?.places ?? EMPTY_PLACES;
  const aiSource = places[0]?.aiSource;

  const { data: itineraries = [] } = useQuery({
    queryKey: ['itineraries'],
    queryFn: itinerariesApi.list,
  });
  const editableItineraries = useMemo(
    () => itineraries.filter((plan) => plan.status !== 'COMPLETED' && plan.status !== 'CANCELLED'),
    [itineraries],
  );
  const targetItinerary = editableItineraries.find((plan) => String(plan.id) === targetItineraryId) ?? editableItineraries[0];

  function openAddPlace(place: PlaceRecommendationDto) {
    setManualCost('');
    setManualCostError('');
    addToItinerary.reset();
    setAddModalPlace(place);
  }

  const addToItinerary = useMutation({
    mutationFn: (place: PlaceRecommendationDto) => {
      if (!targetItinerary) throw new Error('Vui lòng chọn một lịch trình đang hoạt động.');
      const trimmedCost = manualCost.trim();
      let cost: number;
      if (place.estimatedCostVnd != null) {
        cost = place.estimatedCostVnd;
      } else {
        if (!trimmedCost || !/^\d+$/.test(trimmedCost) || !Number.isSafeInteger(Number(trimmedCost))) {
          throw new Error('Vui lòng nhập chi phí dự kiến là số nguyên từ 0 đến 9.007.199.254.740.991 đồng.');
        }
        cost = Number(trimmedCost);
      }
      if (!Number.isSafeInteger(cost) || cost < 0) {
        throw new Error('Chi phí dự kiến không hợp lệ.');
      }
      const dayStart = Date.parse(itineraryInstant(targetItinerary.planDate, '00:00'));
      const nextQuarterHour = Math.ceil((Date.now() + 60_000) / (15 * 60_000)) * (15 * 60_000);
      const start = Math.max(
        Date.parse(itineraryInstant(targetItinerary.planDate, '09:00')),
        nextQuarterHour,
        ...targetItinerary.items.map((item) => Date.parse(item.endTimeUtc)),
      );
      const end = start + 60 * 60_000;
      if (end > dayStart + 86_400_000) throw new Error('Ngày này không còn đủ 60 phút sau hoạt động cuối.');
      const media = resolvePlaceMedia(place);
      return itinerariesApi.addItem(targetItinerary.id, {
        title: `Trải nghiệm tại ${place.name}`.slice(0, 200),
        placeName: place.name.slice(0, 200),
        address: place.address.slice(0, 300),
        startTimeUtc: new Date(start).toISOString(),
        endTimeUtc: new Date(end).toISOString(),
        estimatedCost: cost,
        costIsEstimated: place.estimatedCostVnd == null || place.costIsEstimated,
        dataSource: place.dataSource,
        locked: false,
        category: place.category,
        thumbnailUrl: media.url,
        imageSource: media.imageSource,
      });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['itineraries'] });
      queryClient.setQueryData(['itinerary', saved.id], saved);
      toast.success('Đã thêm địa điểm vào lịch trình!');
      setAddModalPlace(null);
      setSelectedPlace(null);
      navigate(`/app/itineraries/${saved.id}`);
    },
    onError: (err) => {
      setManualCostError(err.message);
    },
    onSettled: () => {
      addInFlightRef.current = false;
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
    if (sortBy === 'distance') return filtered.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    if (sortBy === 'cost') return filtered.sort((a, b) => (a.estimatedCostVnd ?? Infinity) - (b.estimatedCostVnd ?? Infinity));
    return filtered.sort((a, b) => b.score - a.score);
  }, [places, keyword, sortBy]);

  function toggleFavorite(id: string) {
    setFavorites((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const selectedMedia = selectedPlace ? resolvePlaceMedia(selectedPlace) : null;
  const renderFilters = (variant: 'inline' | 'drawer') => (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sở thích">
        {INTERESTS.map(({ id, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setInterest(id)} aria-pressed={interest === id}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              interest === id ? 'bg-[var(--color-brand-action)] text-white'
                : 'bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface)]'}`}>
            <Icon className="h-3.5 w-3.5" />{id}
          </button>
        ))}
      </div>
      <div className={variant === 'inline' ? 'grid grid-cols-4 gap-3' : 'grid gap-3'}>
        <FormField label="Tìm theo tên hoặc khu vực" htmlFor={`discover-${variant}-keyword`}>
          <SearchInput id={`discover-${variant}-keyword`} value={keyword} onChange={setKeyword}
            placeholder="Cà phê, Ba Đình, bảo tàng..." />
        </FormField>
        <FormField label="Khoảng cách tối đa" htmlFor={`discover-${variant}-distance`}>
          <Select id={`discover-${variant}-distance`} value={maxDistanceKm} onChange={(e) => setMaxDistanceKm(e.target.value)}
            options={['3', '5', '10'].map((km) => ({ value: km, label: `Trong bán kính ${km} km` }))} />
        </FormField>
        <FormField label="Ngân sách tối đa / người" htmlFor={`discover-${variant}-budget`}>
          <Select id={`discover-${variant}-budget`} value={maxBudgetVnd} onChange={(e) => setMaxBudgetVnd(e.target.value)}
            options={['70000', '100000', '200000', '500000'].map((vnd) => ({ value: vnd, label: `Đến ${formatVnd(Number(vnd))}` }))} />
        </FormField>
        <FormField label="Sắp xếp theo">
          <SortSelect value={sortBy} onChange={setSortBy} options={[
            { value: 'score', label: 'Phù hợp tiêu chí nhất' },
            { value: 'distance', label: 'Gần nhất trước' },
            { value: 'cost', label: 'Chi phí thấp nhất' },
          ]} />
        </FormField>
      </div>
    </div>
  );


  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="gs-page-title">Khám phá &amp; Đề xuất hoạt động</h1>
            <Badge tone="ai">
              <Sparkles className="h-3 w-3" />
              Xếp hạng theo ngữ cảnh
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Tìm hoạt động quanh Hồ Hoàn Kiếm, Hà Nội. Khoảng cách tính theo đường chim bay.
          </p>
        </div>
        <span className="text-xs font-medium text-[var(--color-text-muted)] tabular-nums">
          Đang hiển thị {sortedPlaces.length} gợi ý
        </span>
      </div>

      <Card className="hidden min-w-0 lg:block">{renderFilters('inline')}</Card>
      <Card className="flex min-w-0 flex-wrap items-center justify-between gap-2 lg:hidden">
        <span className="min-w-0 text-sm">{interest} · {maxDistanceKm} km · {formatVnd(Number(maxBudgetVnd))}/người</span>
        <Button variant="secondary" size="sm" onClick={() => setFiltersOpen(true)}>
          <SlidersHorizontal className="h-4 w-4" /> Bộ lọc
        </Button>
      </Card>
      <Drawer open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Bộ lọc Khám phá">
        {renderFilters('drawer')}
        <Button className="mt-4 w-full" onClick={() => setFiltersOpen(false)}>Xem kết quả</Button>
      </Drawer>

      {search?.notice && <Alert tone="warning">{search.notice}</Alert>}

      {isError ? (
        <AiStatePanel
          state="error"
          title="Không thể tải địa điểm"
          description={error?.message || 'Kết nối đến dịch vụ gợi ý địa điểm tạm thời gián đoạn. Vui lòng thử lại.'}
          onRetry={() => refetch()}
        />
      ) : isLoading ? (
        <div className="space-y-4">
          <AiStatePanel
            state="loading"
            title="Đang tìm địa điểm phù hợp…"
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
          {places.some((place) => place.estimatedCostVnd == null) && (
            <p className="text-sm text-[var(--color-text-secondary)]">Địa điểm chưa rõ chi phí cần được xác nhận trước khi áp dụng ngân sách.</p>
          )}
          <AiRecommendationBanner
            title={aiSource ? AI_TITLES[aiSource] : 'Syncy AI đề xuất dành riêng cho bạn'}
            subtitle={`Ưu tiên theo "${interest}", bán kính ≤ ${maxDistanceKm} km và ngân sách ≤ ${formatVnd(Number(maxBudgetVnd))}/người.`}
            phase="MVP_ACTIVE"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {sortedPlaces.slice(0, 2).map((topPlace) => {
                const topMedia = resolvePlaceMedia(topPlace);
                return (
                  <div
                    key={`ai-top-${topPlace.id}`}
                    className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-2.5 shadow-xs"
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
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                        <span className="text-[var(--color-text-muted)] tabular-nums">
                          {distanceLabel(topPlace.distanceKm)} · {costLabel(topPlace)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openAddPlace(topPlace)}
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

          <div className="grid min-w-0 gap-5 md:grid-cols-2 lg:grid-cols-3" role="region" aria-label="Kết quả Khám phá">
          {sortedPlaces.map((place) => {
            const media = resolvePlaceMedia(place);
            const liked = Boolean(favorites[place.id]);
            return (
              <section key={place.id} aria-label={place.name} className="min-w-0">
              <Card
                padding="none"
                interactive
                className="group flex h-full min-w-0 flex-col justify-between overflow-hidden"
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
                        <h2 className="min-w-0 wrap-anywhere text-base font-bold tracking-tight">{place.name}</h2>
                        <Badge tone="ai">Điểm {place.score}</Badge>
                      </div>
                      <p className="mt-1 flex items-start gap-1 text-xs text-[var(--color-text-secondary)]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                        <span className="min-w-0 wrap-anywhere">{place.address || 'Chưa có địa chỉ'}</span>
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
                          {distanceLabel(place.distanceKm)}
                        </span>
                        {place.indoor != null && <Badge tone="neutral">{place.indoor ? 'Trong nhà' : 'Ngoài trời'}</Badge>}
                      </div>
                      <span className="inline-flex items-center gap-1 font-bold text-[var(--color-text-primary)] tabular-nums">
                        <Wallet className="h-3.5 w-3.5 text-[var(--color-primary)]" />{costLabel(place)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-divider)] px-4 py-3">
                  <span className="text-xs text-[var(--color-text-muted)]">
                    Nguồn: <PlaceSource source={place.dataSource} />
                  </span>
                  <div className="flex gap-1.5">
                    <Button variant="secondary" size="sm" onClick={() => setSelectedPlace(place)}>
                      Chi tiết
                    </Button>
                    <Button size="sm" onClick={() => openAddPlace(place)}>
                      <Plus className="h-3.5 w-3.5" />
                      Thêm
                    </Button>
                  </div>
                </div>
              </Card>
              </section>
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
              <Badge tone="neutral"><PlaceSource source={selectedPlace.dataSource} /></Badge>
            </div>

            <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {selectedPlace.description}
            </p>

            <div className="space-y-2.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/50 p-3.5 text-xs">
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span className="min-w-0 wrap-anywhere">{selectedPlace.address || 'Chưa có địa chỉ'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span>Giờ mở cửa: {selectedPlace.openHours || 'Chưa rõ'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
                <span>
                  {distanceLabel(selectedPlace.distanceKm)} · <strong>{costLabel(selectedPlace)}</strong>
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

            <Button className="w-full" size="lg" onClick={() => openAddPlace(selectedPlace)}>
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

      <ConfirmDialog
        open={Boolean(addModalPlace)}
        onClose={() => { if (!addToItinerary.isPending) { setManualCostError(''); setAddModalPlace(null); } }}
        title={`Thêm “${addModalPlace?.name ?? ''}” vào lịch trình`}
        description="Chọn lịch trình. Hoạt động mới kéo dài 60 phút sau mục cuối cùng và bạn có thể sửa giờ sau khi thêm."
        formValues={[targetItineraryId, manualCost]}
        confirmLabel="Thêm vào lịch trình"
        variant="primary"
        confirmDisabled={!targetItinerary || addToItinerary.isPending}
        onConfirm={async () => {
          if (!addModalPlace || addInFlightRef.current || addToItinerary.isPending) return;
          if (addModalPlace.estimatedCostVnd == null) {
            const trimmed = manualCost.trim();
            if (!trimmed || !/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed))) {
              const message = 'Vui lòng nhập chi phí dự kiến là số nguyên từ 0 đến 9.007.199.254.740.991 đồng.';
              setManualCostError(message);
              document.getElementById('discover-place-cost')?.focus();
              throw new Error(message);
            }
          }
          setManualCostError('');
          addInFlightRef.current = true;
          await addToItinerary.mutateAsync(addModalPlace);
        }}
      >
        {addModalPlace && (
          <div className="space-y-4">
            {addModalPlace.estimatedCostVnd == null && (
              <FormField label="Chi phí dự kiến (VND)" htmlFor="discover-place-cost" required error={manualCostError || undefined}>
                <Input id="discover-place-cost" inputMode="numeric" value={manualCost}
                  placeholder="Nhập 0 nếu miễn phí"
                  onChange={(e) => { setManualCost(e.target.value); setManualCostError(''); }} />
              </FormField>
            )}
            {!targetItinerary && (
              <Alert tone="info">Bạn cần có một lịch trình ở trạng thái bản nháp hoặc đã xác nhận trước khi thêm địa điểm.</Alert>
            )}
            <FormField label="Lịch trình đích" htmlFor="discover-target-plan">
              <Select
                id="discover-target-plan"
                value={targetItinerary ? String(targetItinerary.id) : ''}
                onChange={(e) => setTargetItineraryId(e.target.value)}
                options={editableItineraries.map((i) => ({ value: String(i.id), label: i.title }))}
              />
            </FormField>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
