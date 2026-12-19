import {
  ArrowRight,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Navigation,
  Sparkles,
  Users,
  Vote,
  Wallet,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { EventTiming } from '@/components/travel/SmartTravelCard';
import {
  HERO_MEDIA,
  LANDING_FEATURED_PLACES,
  LANDING_MOOD_CATEGORIES,
} from '@/components/media/mediaCatalog';
import { AvatarGroup, Badge, ButtonLink, Card, Reveal, Tabs } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/stores/authStore';
import { formatVnd } from '@/utils/format';

type PreviewTab = 'travel' | 'group' | 'ai';

const OTHER_FEATURES = [
  {
    icon: Sparkles,
    title: 'Lịch trình AI linh hoạt',
    desc: 'Gợi ý địa điểm theo ngân sách. Giữ lại các hoạt động đã chọn khi tạo lại lịch trình.',
    accent: 'ai' as const,
  },
  {
    icon: CalendarCheck2,
    title: 'Lịch cá nhân',
    desc: 'Xem theo ngày, tuần hoặc tháng. Nhận cảnh báo khi trùng giờ hoặc thiếu thời gian di chuyển.',
    accent: 'primary' as const,
  },
  {
    icon: Wallet,
    title: 'Ngân sách và việc cần làm',
    desc: 'Chia chi phí theo đầu người, phân công việc chuẩn bị và theo dõi tiến độ.',
    accent: 'primary' as const,
  },
];

const STEPS = [
  {
    icon: Users,
    title: 'Gửi liên kết mời',
    desc: 'Tạo bình chọn và gửi liên kết vào cuộc trò chuyện của nhóm.',
  },
  {
    icon: Vote,
    title: 'Chọn giờ rảnh',
    desc: 'Mọi người chọn các khung giờ có thể tham gia. Khách mời có thể chọn ngay khi mở liên kết.',
  },
  {
    icon: CalendarCheck2,
    title: 'Chốt lịch',
    desc: 'Trưởng nhóm xem kết quả bình chọn rồi chốt giờ hẹn cho cả nhóm.',
  },
];

const EXAMPLE_OPTIONS = [
  { day: 'Thứ Sáu', time: 'Thứ Sáu, 18:30–20:00', votes: 2 },
  { day: 'Thứ Bảy', time: 'Thứ Bảy, 08:30–12:00', votes: 4 },
  { day: 'Chủ nhật', time: 'Chủ nhật, 15:00–17:00', votes: 3 },
];

const SAMPLE_MEMBERS = [
  { name: 'Minh Nguyễn' },
  { name: 'Nguyễn Thu Hà' },
  { name: 'Trần Quốc Hưng' },
  { name: 'Lê Khánh Linh' },
];

const SHOWCASE_LABELS = ['Ảnh nhóm', 'Bình chọn mẫu'];
const SHOWCASE_DELAY_MS = 6500;

function LandingShowcase() {
  const showcaseRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [slide, setSlide] = useState(0);
  const showPoll = slide === 1;

  useEffect(() => {
    const hover = window.matchMedia?.('(hover: hover)');
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const timer = window.setInterval(() => {
      const showcase = showcaseRef.current;
      if (!showcase || reducedMotion?.matches || document.hidden) return;
      if (showcase.matches(':focus-within') || (hover?.matches && showcase.matches(':hover'))) return;

      const { top, bottom } = showcase.getBoundingClientRect();
      if (bottom <= 0 || top >= window.innerHeight) return;

      setSlide((slide + 1) % SHOWCASE_LABELS.length);
    }, SHOWCASE_DELAY_MS);

    return () => window.clearInterval(timer);
  }, [slide]);

  return (
    <Card padding="none" className="min-w-0 overflow-hidden">
      <div
        ref={showcaseRef}
        role="region"
        aria-label="Ảnh nhóm và bình chọn mẫu"
        tabIndex={0}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchStart.current =
            event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchCancel={() => {
          touchStart.current = null;
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          touchStart.current = null;
          const touch = event.changedTouches[0];
          if (!start || !touch) return;
          const horizontal = touch.clientX - start.x;
          const vertical = touch.clientY - start.y;
          if (Math.abs(horizontal) > 45 && Math.abs(horizontal) > Math.abs(vertical)) {
            setSlide(horizontal > 0 ? 0 : 1);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            setSlide(event.key === 'ArrowLeft' ? 0 : 1);
          }
        }}
        className="relative isolate grid min-h-[17rem] touch-pan-y place-items-center overflow-hidden px-3 pt-4 pb-12 focus-visible:-outline-offset-2 sm:px-5 md:min-h-[19rem] lg:min-h-[22rem]"
      >
        <div className="absolute inset-0 -z-10">
          <SmartImage
            src={HERO_MEDIA.mainGroup}
            alt="Nhóm bạn ngắm cảnh trong chuyến đi"
            aspect="16/9"
            loading="eager"
            className="h-full"
          />
        </div>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-slate-950/40 transition-opacity duration-500 ease-in-out motion-reduce:transition-none ${showPoll ? 'opacity-100' : 'opacity-0'}`}
        />
        <div
          aria-hidden={!showPoll}
          role="group"
          aria-labelledby="showcase-poll-title"
          className={`pointer-events-none relative w-full max-w-[22rem] space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 transition-opacity duration-500 ease-in-out motion-reduce:transition-none sm:p-4 ${showPoll ? 'opacity-100' : 'opacity-0'}`}
        >
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
              <CalendarCheck2 aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="text-xs text-[var(--color-text-secondary)]">Bình chọn mẫu</p>
              <h2 id="showcase-poll-title" className="text-base font-semibold">Cà phê cuối tuần</h2>
            </div>
          </div>
          <dl className="space-y-0.5">
            {EXAMPLE_OPTIONS.map(({ time, votes }) => (
              <div
                key={time}
                className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs tabular-nums sm:text-sm ${votes === 4 ? 'bg-[var(--color-primary-soft)]' : ''}`}
              >
                <dt className={votes === 4 ? 'font-semibold text-[var(--color-primary)]' : ''}>
                  {time}
                </dt>
                <dd className="shrink-0 text-xs tabular-nums text-[var(--color-text-secondary)]">
                  {votes}/4 người rảnh
                </dd>
              </div>
            ))}
          </dl>
          <p className="flex items-center gap-2 border-t border-[var(--color-divider)] pt-2.5 text-xs font-medium text-[var(--color-success)]">
            <CalendarCheck2 aria-hidden="true" className="size-4" />
            Đã chốt lịch thứ Bảy lúc 08:30
          </p>
        </div>

        <div className="absolute bottom-2.5 left-1/2 flex -translate-x-1/2 rounded-full border border-white/15 bg-slate-950/55 px-1 backdrop-blur-sm">
          {SHOWCASE_LABELS.map((label, index) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              aria-current={slide === index ? 'true' : undefined}
              onClick={() => setSlide(index)}
              className="group grid size-7 place-items-center rounded-full focus-visible:outline-white"
            >
              <span
                aria-hidden="true"
                className={`size-1.5 rounded-full bg-white transition-opacity duration-300 motion-reduce:transition-none ${slide === index ? 'opacity-100' : 'opacity-45 group-hover:opacity-75'}`}
              />
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <AvatarGroup members={SAMPLE_MEMBERS} max={4} size="xs" />
          <span className="text-xs font-medium sm:text-sm">4/4 thành viên rảnh</span>
        </div>
        <Badge tone="success">08:30 thứ Bảy</Badge>
      </div>
    </Card>
  );
}

export function LandingPage() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const carouselRef = useRef<HTMLDivElement>(null);

  const [previewTab, setPreviewTab] = useState<PreviewTab>('group');

  function scrollCarousel(direction: -1 | 1) {
    const el = carouselRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 340, behavior: 'smooth' });
  }

  return (
    <div className="space-y-10 md:space-y-14">
      <section className="py-3 md:py-8">
        <div className="grid items-center gap-6 md:grid-cols-2 lg:gap-12">
          <div className="min-w-0 space-y-5">
            <div className="space-y-3">
              <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
                Tìm giờ rảnh chung,{' '}
                <span className="block text-[var(--color-primary)]">chốt lịch cùng nhóm</span>
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[var(--color-text-secondary)] sm:text-base">
                Gửi một liên kết để mọi người chọn giờ rảnh. GROUPSYNC tổng hợp kết quả để nhóm bình
                chọn và chốt lịch hẹn.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ButtonLink to={isAuthenticated ? ROUTES.DASHBOARD : ROUTES.REGISTER} size="lg">
                {isAuthenticated ? 'Mở tổng quan' : 'Bắt đầu'}
                <ArrowRight className="h-4 w-4" />
              </ButtonLink>
              <a
                href="#workflow"
                className="text-sm font-medium text-[var(--color-link)] hover:underline"
              >
                Xem cách hoạt động
              </a>
            </div>
          </div>

          <LandingShowcase />
        </div>
      </section>

      <Reveal>
        <section id="preview" className="grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Xem cách nhóm chốt lịch
            </h2>
            <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
              Xem kết quả bình chọn, giờ xuất phát và chi phí dự kiến cho một cuộc hẹn mẫu.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <ButtonLink to="/shared/demo-share-token" variant="secondary" size="sm">
                Xem lịch chia sẻ mẫu
              </ButtonLink>
              <ButtonLink to="/guest/invite/demo-guest-token" variant="ghost" size="sm">
                Tham gia với tư cách khách mời
                <ArrowRight className="h-3.5 w-3.5" />
              </ButtonLink>
            </div>
          </div>

          <Card padding="none" className="lg:col-span-7">
            <Tabs
              items={[
                { id: 'group', label: 'Giờ rảnh chung' },
                { id: 'travel', label: 'Di chuyển' },
                { id: 'ai', label: 'Lịch trình AI' },
              ]}
              activeId={previewTab}
              onChange={(id) => setPreviewTab(id as PreviewTab)}
            />
            <div className="p-5 sm:p-6">
              {previewTab === 'travel' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                        Sáng nay · Trực tiếp
                      </p>
                      <h3 className="text-base font-semibold">Đi học lập trình hệ thống</h3>
                    </div>
                  </div>

                  <EventTiming
                    prepTime="2000-01-01T06:10:00"
                    departureTime="2000-01-01T06:25:00"
                    startTime="2000-01-01T07:00:00"
                  />
                  <div className="space-y-2 text-xs text-[var(--color-text-secondary)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Navigation className="h-3.5 w-3.5" />
                        06:25 – 06:50 · Xe máy (25 phút · 6,4 km)
                      </span>
                      <span>10 phút dự phòng</span>
                    </div>
                    <div className="flex items-center justify-between pt-1 text-[var(--color-text-secondary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                        Nhà riêng → 144 Xuân Thủy, Cầu Giấy
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {previewTab === 'group' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                        Weekend Explorers · 4 thành viên
                      </p>
                      <h3 className="text-base font-semibold">Khung giờ phù hợp nhất</h3>
                    </div>
                    <Badge tone="success" dot>
                      4/4 người rảnh
                    </Badge>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--color-primary)]/40 bg-[var(--color-primary-soft)]/35 p-3">
                      <div className="flex items-center gap-2.5">
                        <Clock className="h-4 w-4 text-[var(--color-primary)]" />
                        <div>
                          <div className="text-sm font-semibold tabular-nums">
                            Thứ Bảy · 08:30 – 12:00
                          </div>
                          <div className="text-xs text-[var(--color-text-secondary)]">
                            Quán Thánh, Ba Đình
                          </div>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--color-text-secondary)]">
                      Sau khi xem kết quả bình chọn, trưởng nhóm có thể chốt lịch cho cả nhóm.
                    </p>
                  </div>
                </div>
              )}

              {previewTab === 'ai' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                        Kế hoạch cuối tuần · Hà Nội
                      </p>
                      <h3 className="text-base font-semibold">Lịch trình và chi phí</h3>
                    </div>
                    <Badge tone="ai">195.000 ₫/người</Badge>
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-canvas)] p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">08:30 · Cà phê Yên</span>
                      <Badge tone="primary">Đã khóa</Badge>
                    </div>
                    <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
                      <span>Di chuyển 12 phút · Xe máy</span>
                      <span className="tabular-nums">2,6 km</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--color-divider)] pt-2.5">
                      <span className="font-semibold">10:30 · Bảo tàng Mỹ thuật VN</span>
                      <span className="font-semibold tabular-nums">160.000 ₫</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </section>
      </Reveal>

      <Reveal>
        <section id="mood-discover" className="scroll-mt-20 space-y-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Khám phá theo nhu cầu</h2>
            </div>
            <Link
              to={isAuthenticated ? ROUTES.DISCOVER : ROUTES.LOGIN}
              className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--color-primary)] hover:underline"
            >
              Mở trang Khám phá
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
            {LANDING_MOOD_CATEGORIES.map((cat) => (
              <Link
                key={cat.id}
                to={
                  isAuthenticated
                    ? `${ROUTES.DISCOVER}?interest=${encodeURIComponent(cat.id)}`
                    : ROUTES.REGISTER
                }
                className="group grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-stretch overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] transition-colors hover:border-[var(--color-primary)] sm:grid-cols-[6rem_minmax(0,1fr)] xl:grid-cols-[7rem_minmax(0,1fr)]"
              >
                <SmartImage src={cat.imageUrl} alt="" aspect="1/1" className="h-full min-h-26" zoomOnHover />
                <div className="flex min-w-0 items-center justify-between gap-2 p-3.5">
                  <div>
                    <h3 className="text-sm leading-snug font-semibold">{cat.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                      {cat.subtitle}
                    </p>
                  </div>
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-[var(--color-primary)] transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" />
                </div>
              </Link>
            ))}
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-2xl font-bold tracking-tight">Gợi ý địa điểm tại Hà Nội</h2>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Cuộn sang trái"
                onClick={() => scrollCarousel(-1)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] shadow-xs transition hover:border-[var(--color-border-strong)] hover:text-[var(--color-text-primary)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Cuộn sang phải"
                onClick={() => scrollCarousel(1)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] shadow-xs transition hover:border-[var(--color-border-strong)] hover:text-[var(--color-text-primary)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            ref={carouselRef}
            className="gs-no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
          >
            {LANDING_FEATURED_PLACES.map((place) => (
              <Card
                key={place.id}
                padding="none"
                interactive
                className="group w-[290px] shrink-0 snap-start overflow-hidden sm:w-[310px]"
              >
                <SmartImage src={place.imageUrl} alt={place.name} aspect="16/10" zoomOnHover>
                  <div className="absolute inset-x-3 top-3">
                    <span className="rounded-full bg-slate-950/70 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                      {place.category}
                    </span>
                  </div>
                </SmartImage>

                <div className="space-y-2.5 p-4">
                  <div>
                    <h3 className="truncate text-sm font-bold text-[var(--color-text-primary)]">
                      {place.name}
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--color-text-secondary)]">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                      <span className="truncate">{place.area}</span>
                    </p>
                  </div>

                  <p className="line-clamp-2 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                    {place.reason}
                  </p>

                  <div className="flex items-center justify-between border-t border-[var(--color-divider)] pt-2.5 text-xs">
                    <span className="text-[var(--color-text-muted)] tabular-nums">
                      Cách {place.distanceKm} km
                    </span>
                    <span className="font-bold text-[var(--color-primary)] tabular-nums">
                      ~{formatVnd(place.estimatedCostVnd)}/người
                    </span>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section id="features" className="scroll-mt-20 space-y-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Tính năng</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-12">
            <article className="space-y-5 rounded-xl border border-[var(--color-primary)]/25 bg-[var(--color-primary-soft)] p-5 lg:col-span-7 lg:p-6">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--color-brand-action)] text-white">
                  <Users aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">Lịch nhóm</h3>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-secondary)]">
                    So sánh giờ rảnh và bình chọn. Bạn bè có thể tham gia qua liên kết mời.
                  </p>
                </div>
              </div>
              <dl className="grid grid-cols-3 gap-2">
                {EXAMPLE_OPTIONS.map(({ day, votes }) => (
                  <div
                    key={day}
                    className={`rounded-lg border bg-[var(--color-bg-surface)] p-2.5 text-center sm:px-1.5 lg:p-3 ${votes === 4 ? 'border-[var(--color-primary)]/55' : 'border-[var(--color-border)]'}`}
                  >
                    <dt className="text-xs font-medium text-[var(--color-text-secondary)]">{day}</dt>
                    <dd className={`mt-1 text-sm font-semibold tabular-nums ${votes === 4 ? 'text-[var(--color-primary)]' : ''}`}>
                      {votes}/4 rảnh
                    </dd>
                  </div>
                ))}
              </dl>
            </article>

            <Card className="space-y-5 lg:col-span-5 lg:p-6">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                  <Navigation aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">Giờ xuất phát</h3>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-secondary)]">
                    Cộng thời gian di chuyển và dự phòng để biết khi nào cần rời nhà.
                  </p>
                </div>
              </div>
              <dl className="grid grid-cols-3 divide-x divide-[var(--color-divider)] rounded-lg bg-[var(--color-bg-subtle)] py-3 text-center">
                {[
                  { label: 'Chuẩn bị', time: '06:10' },
                  { label: 'Xuất phát', time: '06:25' },
                  { label: 'Bắt đầu', time: '07:00' },
                ].map(({ label, time }) => (
                  <div key={label} className="px-1">
                    <dt className="text-xs text-[var(--color-text-secondary)]">{label}</dt>
                    <dd className="mt-1 text-sm font-semibold text-[var(--color-primary)] tabular-nums">{time}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            {OTHER_FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  key={item.title}
                  className="flex items-start gap-3 lg:col-span-4"
                >
                  <div
                    className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${
                      item.accent === 'ai'
                        ? 'bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)]'
                        : 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                    }`}
                  >
                    <Icon aria-hidden="true" className="size-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold tracking-tight">{item.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-text-secondary)]">
                      {item.desc}
                    </p>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section
          id="workflow"
          className="scroll-mt-20 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 md:p-7"
        >
          <h2 className="text-2xl font-bold tracking-tight">Cách nhóm chốt lịch</h2>
          <ol className="mt-4 grid gap-x-6 md:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, desc }, index) => {
              return (
                <li
                  key={title}
                  className="space-y-2 border-t border-[var(--color-divider)] py-3"
                >
                  <h3 className="flex items-center gap-2 text-base font-semibold">
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-[var(--color-primary)]" />
                    {index + 1}. {title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
                    {desc}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      </Reveal>

      <Reveal>
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)]">
          <div className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center md:p-8">
            <div className="max-w-xl space-y-2">
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                Lên lịch cho cuộc hẹn tiếp theo
              </h2>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Tạo tài khoản để gửi bình chọn đầu tiên cho nhóm của bạn.
              </p>
            </div>
            <div className="grid w-full grid-cols-2 gap-2 min-[360px]:flex sm:w-auto sm:shrink-0">
              <ButtonLink to={isAuthenticated ? ROUTES.DASHBOARD : ROUTES.REGISTER} size="lg">
                {isAuthenticated ? 'Mở tổng quan' : 'Bắt đầu'}
              </ButtonLink>
              {!isAuthenticated && (
                <ButtonLink to={ROUTES.LOGIN} variant="secondary" size="lg">
                  Đăng nhập
                </ButtonLink>
              )}
            </div>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
