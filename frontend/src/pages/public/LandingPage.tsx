import {
  ArrowRight,
  Bell,
  CalendarCheck2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  MapPin,
  Navigation,
  Search,
  Share2,
  Sparkles,
  Users,
  Vote,
  Wallet,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AiStatusBadge, SyncyMascot } from '@/components/ai';
import { SmartImage } from '@/components/media/SmartImage';
import {
  HERO_MEDIA,
  LANDING_FEATURED_PLACES,
  LANDING_MOOD_CATEGORIES,
} from '@/components/media/mediaCatalog';
import { AvatarGroup, Badge, Button, Card, Reveal } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/stores/authStore';
import { formatVnd } from '@/utils/format';

type PreviewTab = 'travel' | 'group' | 'ai';

const BENTO_VALUES = [
  {
    icon: Navigation,
    title: 'Tính thời gian di chuyển & Giờ xuất phát',
    desc: 'Tự tính quãng đường theo phương tiện, cộng thời gian dự phòng và nhắc chuẩn bị đúng lúc để bạn luôn đến nơi đúng giờ.',
    span: 'lg:col-span-7',
    accent: 'primary' as const,
    meta: 'Thông minh theo điểm xuất phát',
  },
  {
    icon: Users,
    title: 'Tìm giờ rảnh chung & Chốt lịch nhóm',
    desc: 'Giao lịch rảnh trên bản đồ Heatmap, bình chọn nhanh và hỗ trợ Khách mời không cần tạo tài khoản.',
    span: 'lg:col-span-5',
    accent: 'primary' as const,
    meta: 'Hỗ trợ link Khách mời',
  },
  {
    icon: Sparkles,
    title: 'Lịch trình AI linh hoạt',
    desc: 'Đề xuất địa điểm và timeline theo ngân sách; khóa mục ưng ý và tái tạo phần chưa khóa.',
    span: 'lg:col-span-4',
    accent: 'ai' as const,
    meta: 'Khóa & Tái tạo từng phần',
  },
  {
    icon: CalendarCheck2,
    title: 'Lịch cá nhân & Cảnh báo xung đột',
    desc: 'Xem theo Ngày, Tuần, Tháng; phát hiện cả trùng giờ lẫn thiếu thời gian di chuyển giữa 2 sự kiện.',
    span: 'lg:col-span-4',
    accent: 'primary' as const,
    meta: 'Kiểm tra xung đột 2 lớp',
  },
  {
    icon: Wallet,
    title: 'Ngân sách, Checklist & Nhắc nhở PWA',
    desc: 'Chia chi phí VND theo đầu người, giao việc checklist và nhận thông báo ngay trên điện thoại hoặc máy tính.',
    span: 'lg:col-span-4',
    accent: 'primary' as const,
    meta: 'Chia tiền VND rõ ràng',
  },
];

const STEPS = [
  {
    step: '01',
    icon: MapPin,
    title: 'Đồng bộ lịch & địa điểm quen thuộc',
    desc: 'Thiết lập Nhà riêng, Trường học, Nơi làm việc để hệ thống tự tính giờ xuất phát và phát hiện xung đột.',
  },
  {
    step: '02',
    icon: Vote,
    title: 'Tìm giờ rảnh chung & bình chọn',
    desc: 'Mời thành viên hoặc gửi link khách mời, chọn khung giờ rảnh nhất trên Heatmap và chốt lịch một chạm.',
  },
  {
    step: '03',
    icon: Sparkles,
    title: 'Hoàn thiện kế hoạch & thực thi',
    desc: 'Sinh lịch trình AI, khóa mục ưng ý, chia ngân sách, giao checklist và nhận nhắc nhở đúng thời điểm.',
  },
];

const HERO_AVATARS = [
  { name: 'Minh Nguyễn' },
  { name: 'Nguyễn Thu Hà' },
  { name: 'Trần Quốc Hưng' },
  { name: 'Lê Khánh Linh' },
];

export function LandingPage() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const carouselRef = useRef<HTMLDivElement>(null);

  const [previewTab, setPreviewTab] = useState<PreviewTab>('travel');
  const [searchActivity, setSearchActivity] = useState('');
  const [searchArea, setSearchArea] = useState('Hà Nội');
  const [searchBudget, setSearchBudget] = useState('200000');

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    if (isAuthenticated) {
      const params = new URLSearchParams();
      if (searchActivity.trim()) params.set('q', searchActivity.trim());
      if (searchArea) params.set('area', searchArea);
      if (searchBudget) params.set('budget', searchBudget);
      navigate(`${ROUTES.DISCOVER}?${params.toString()}`);
      return;
    }
    navigate(ROUTES.REGISTER);
  }

  function scrollCarousel(direction: -1 | 1) {
    const el = carouselRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 340, behavior: 'smooth' });
  }

  return (
    <div className="space-y-16 md:space-y-20">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-5 py-7 shadow-[var(--shadow-sm)] sm:px-8 md:px-10 md:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-hero-glow)]"
        />

        <div className="relative grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-primary)]" />
              <span>GROUPSYNC — Trang giới thiệu</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl font-bold leading-[1.14] tracking-tight sm:text-4xl lg:text-[44px]">
                Mọi cuộc hẹn bắt đầu từ một{' '}
                <span className="bg-[image:var(--gradient-ai)] bg-clip-text text-transparent">
                  kế hoạch chung
                </span>
                .
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[var(--color-text-secondary)] sm:text-base">
                Lên lịch thông minh, tìm khung giờ rảnh cả nhóm, tự tính thời gian di chuyển và
                để AI gợi ý lịch trình trọn vẹn theo ngân sách thực tế.
              </p>
            </div>

            {/* Thanh tìm kiếm trực quan theo hoạt động, khu vực và ngân sách */}
            <form
              onSubmit={handleQuickSearch}
              className="grid gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-2 shadow-[var(--shadow-sm)] sm:grid-cols-12"
            >
              <div className="relative flex items-center sm:col-span-5">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--color-text-muted)]" />
                <input
                  type="text"
                  value={searchActivity}
                  onChange={(e) => setSearchActivity(e.target.value)}
                  aria-label="Tìm hoạt động hoặc địa điểm"
                  placeholder="Cà phê, bảo tàng, ăn tối..."
                  className="h-10 w-full rounded-xl bg-[var(--color-bg-surface)] pl-9 pr-3 text-sm font-medium text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/25 sm:text-xs"
                />
              </div>

              <div className="sm:col-span-3">
                <select
                  aria-label="Chọn khu vực"
                  value={searchArea}
                  onChange={(e) => setSearchArea(e.target.value)}
                  className="h-10 w-full rounded-xl bg-[var(--color-bg-surface)] px-3 text-xs font-medium text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/25"
                >
                  <option value="Hà Nội">Hà Nội</option>
                  <option value="Đà Nẵng">Đà Nẵng</option>
                  <option value="TP.HCM">TP. Hồ Chí Minh</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <select
                  aria-label="Chọn mức ngân sách"
                  value={searchBudget}
                  onChange={(e) => setSearchBudget(e.target.value)}
                  className="h-10 w-full rounded-xl bg-[var(--color-bg-surface)] px-2.5 text-xs font-medium text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/25"
                >
                  <option value="100000">≤ 100k</option>
                  <option value="200000">≤ 200k</option>
                  <option value="500000">≤ 500k</option>
                </select>
              </div>

              <Button type="submit" size="md" className="h-10 w-full rounded-xl sm:col-span-2">
                Tìm
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-3">
              <Link to={ROUTES.REGISTER}>
                <Button size="lg">
                  Tạo kế hoạch miễn phí
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <a href="#workflow">
                <Button variant="secondary" size="lg">
                  Xem cách hoạt động
                </Button>
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" />
                Light &amp; Dark Mode
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" />
                Cài đặt PWA trên điện thoại
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" />
                Xuất lịch .ics &amp; Link Khách
              </span>
            </div>
          </div>

          {/* Visual Collage + 2 Floating Cards bố trí đối góc, tránh chồng lấn */}
          <div className="relative lg:col-span-6">
            <div className="relative mx-auto max-w-lg lg:max-w-none">
              <div className="overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-lg)]">
                <SmartImage
                  src={HERO_MEDIA.mainGroup}
                  alt="Nhóm bạn cùng tận hưởng chuyến đi đã được lập kế hoạch trên GROUPSYNC"
                  aspect="4/3"
                  loading="eager"
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-slate-950/10" />
                </SmartImage>
              </div>

              {/* Card 1 (góc trên-trái): Bình chọn nhóm & thành viên */}
              <div className="gs-glass absolute -top-4 left-3 right-3 rounded-2xl border border-[var(--color-border)] p-3 shadow-[var(--shadow-float)] transition-transform duration-300 hover:-translate-y-0.5 sm:left-4 sm:right-auto sm:w-72">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <AvatarGroup members={HERO_AVATARS} max={4} size="xs" />
                    <div className="text-xs">
                      <div className="font-semibold text-[var(--color-text-primary)]">
                        Weekend Explorers
                      </div>
                      <div className="text-[var(--color-text-secondary)]">
                        4/4 thành viên đồng ý
                      </div>
                    </div>
                  </div>
                  <Badge tone="success" dot>
                    08:30 T7
                  </Badge>
                </div>
              </div>

              {/* Card 2 (góc dưới-phải): Giờ xuất phát & Syncy AI đề xuất */}
              <div className="gs-float gs-glass mt-3 rounded-2xl border border-[var(--color-border)] p-3.5 shadow-[var(--shadow-float)] sm:absolute sm:-bottom-5 sm:right-4 sm:mt-0 sm:w-80">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-primary)] text-white shadow-xs">
                      <Navigation className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--color-text-primary)]">
                        Xuất phát lúc 06:25
                      </div>
                      <div className="text-xs text-[var(--color-text-secondary)]">
                        Xe máy · 6,4 km · Nhắc 06:10
                      </div>
                    </div>
                  </div>
                  <Badge tone="success">Đúng giờ</Badge>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--color-border)]/70 pt-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--color-ai-accent)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    Syncy AI · Cà phê Yên
                  </span>
                  <span className="font-semibold text-[var(--color-text-primary)] tabular-nums">
                    ~195.000 ₫/người
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Product Preview */}
      <Reveal>
        <section id="preview" className="grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <Badge tone="primary">
              Trải nghiệm trực tiếp
            </Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Từ giờ xuất phát cá nhân đến kế hoạch nhóm trọn vẹn
            </h2>
            <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
              Chuyển đổi giữa 3 trụ cột cốt lõi để xem cách GROUPSYNC tính toán thời gian thực tế,
              giao lịch rảnh nhóm và cân đối chi phí AI.
            </p>
            <div className="flex items-center gap-3 rounded-2xl border border-[var(--color-ai-accent)]/25 bg-[var(--color-bg-surface)] p-3 shadow-xs">
              <SyncyMascot size="sm" mood="happy" />
              <div className="min-w-0 flex-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-[var(--color-text-primary)]">Syncy AI</span>
                  <AiStatusBadge phase="COMING_SOON" />
                </div>
                <p className="mt-0.5 text-[var(--color-text-secondary)]">
                  Nhân vật trợ lý ở góc dưới bên phải sẵn sàng giới thiệu câu hỏi gợi ý; AI sinh
                  kế hoạch &amp; tái tạo từng phần đã hoạt động trong ứng dụng.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link to="/shared/demo-share-token">
                <Button variant="secondary" size="sm">
                  Xem lịch chia sẻ mẫu
                </Button>
              </Link>
              <Link to="/guest/invite/demo-guest-token">
                <Button variant="ghost" size="sm">
                  Thử chế độ Khách mời
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-md)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                </div>

                <div className="flex items-center gap-1 rounded-xl bg-[var(--color-bg-elevated)] p-1 text-xs font-medium">
                  {(
                    [
                      { id: 'travel', label: 'Di chuyển' },
                      { id: 'group', label: 'Giờ rảnh nhóm' },
                      { id: 'ai', label: 'Lịch trình AI' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPreviewTab(t.id)}
                      className={`rounded-lg px-3 py-1 transition ${
                        previewTab === t.id
                          ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs'
                          : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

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
                      <Badge tone="primary" dot>
                        Xuất phát 06:25
                      </Badge>
                    </div>

                    <div className="space-y-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-canvas)] p-3.5 text-xs">
                      <div className="flex items-center justify-between text-[var(--color-ai-accent)]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Bell className="h-3.5 w-3.5" />
                          06:10 · Nhắc chuẩn bị trước 15 phút
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-dashed border-[var(--color-info)]/55 bg-[var(--color-info-soft)]/50 px-3 py-2 text-[var(--color-info)]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Navigation className="h-3.5 w-3.5" />
                          06:25 – 06:50 · Xe máy (25 phút · 6,4 km)
                        </span>
                        <span className="text-[11px] font-semibold">+10p dự phòng</span>
                      </div>
                      <div className="flex items-center justify-between pt-1 text-[var(--color-text-secondary)]">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                          Nhà riêng → 144 Xuân Thủy, Cầu Giấy
                        </span>
                        <span className="font-bold text-[var(--color-text-primary)] tabular-nums">
                          07:00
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
                        <h3 className="text-base font-semibold">Khung giờ rảnh chung tối ưu</h3>
                      </div>
                      <Badge tone="success" dot>
                        4/4 rảnh
                      </Badge>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-primary)]/35 bg-[var(--color-primary-soft)]/70 p-3.5">
                        <div className="flex items-center gap-2.5">
                          <Clock className="h-4 w-4 text-[var(--color-primary)]" />
                          <div>
                            <div className="text-xs font-semibold">Thứ 7 · 08:30 – 12:00</div>
                            <div className="text-[11px] text-[var(--color-text-secondary)]">
                              Phù hợp cả nhóm · Quán Thánh, Ba Đình
                            </div>
                          </div>
                        </div>
                        <Badge tone="primary">Đề xuất tốt nhất</Badge>
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-canvas)] p-3 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                          <Share2 className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                          Hỗ trợ link Khách mời không cần đăng nhập
                        </span>
                        <span className="font-semibold text-[var(--color-primary)]">7 ngày</span>
                      </div>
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
                        <h3 className="text-base font-semibold">Timeline &amp; Chia đầu người</h3>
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
            </div>
          </div>
        </section>
      </Reveal>

      {/* Khám phá theo nhu cầu */}
      <Reveal>
        <section id="mood-discover" className="space-y-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
                Khám phá theo nhu cầu
              </span>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                Chọn đúng không khí cho từng cuộc hẹn
              </h2>
            </div>
            <Link
              to={isAuthenticated ? ROUTES.DISCOVER : ROUTES.LOGIN}
              className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--color-primary)] hover:underline"
            >
              Mở trang Khám phá
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {LANDING_MOOD_CATEGORIES.map((cat) => (
              <Link
                key={cat.id}
                to={
                  isAuthenticated
                    ? `${ROUTES.DISCOVER}?interest=${encodeURIComponent(cat.id)}`
                    : ROUTES.REGISTER
                }
                className="group relative overflow-hidden rounded-2xl border border-[var(--color-border)] shadow-[var(--shadow-xs)] transition hover:shadow-[var(--shadow-card-hover)]"
              >
                <SmartImage src={cat.imageUrl} alt={cat.title} aspect="16/10" zoomOnHover>
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent" />
                  <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-2 text-white">
                    <div>
                      <h3 className="text-base font-bold leading-snug">{cat.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-200">{cat.subtitle}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white/18 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md">
                      {cat.count}
                    </span>
                  </div>
                </SmartImage>
              </Link>
            ))}
          </div>
        </section>
      </Reveal>

      {/* Địa điểm đề xuất nổi bật */}
      <Reveal>
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-[var(--color-ai-accent)]" />
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ai-accent)]">
                  Gợi ý nổi bật tại Hà Nội
                </span>
              </div>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                Địa điểm được nhóm yêu thích tuần này
              </h2>
            </div>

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
                  <div className="absolute inset-x-3 top-3 flex items-center justify-between">
                    <span className="rounded-full bg-slate-950/70 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                      {place.category}
                    </span>
                    <span className="rounded-full bg-[var(--color-ai-accent)] px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                      {place.score}% phù hợp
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

      {/* Tính năng khác biệt */}
      <Reveal>
        <section id="features" className="space-y-6">
          <div className="max-w-2xl">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
              Tại sao chọn GROUPSYNC
            </span>
            <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              Thiết kế cho nhịp làm việc và sinh hoạt thực tế
            </h2>
            <p className="mt-1.5 text-sm text-[var(--color-text-secondary)]">
              Tất cả công cụ phối hợp từ lịch cá nhân đến chuyến đi nhóm đều liên thông trên một
              dòng thời gian duy nhất.
            </p>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {BENTO_VALUES.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  key={item.title}
                  interactive
                  className={`${item.span} flex flex-col justify-between gap-4`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${
                        item.accent === 'ai'
                          ? 'bg-[var(--color-ai-soft)] text-[var(--color-ai-accent)]'
                          : 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <Badge tone={item.accent === 'ai' ? 'ai' : 'neutral'}>{item.meta}</Badge>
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

      {/* Quy trình 3 bước */}
      <Reveal>
        <section
          id="workflow"
          className="rounded-3xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-xs)] md:p-8"
        >
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
                Đơn giản trong 3 bước
              </span>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                Quy trình 3 bước liền mạch
              </h2>
            </div>
            <span className="text-xs text-[var(--color-text-secondary)]">
              Từ ý tưởng cuộc hẹn đến lúc cả nhóm có mặt đúng giờ
            </span>
          </div>

          <div className="mt-7 grid gap-6 md:grid-cols-3">
            {STEPS.map((s) => {
              const Icon = s.icon;
              return (
                <div
                  key={s.step}
                  className="relative space-y-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-canvas)] p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <span className="text-xs font-bold tracking-wider text-[var(--color-primary)] tabular-nums">
                      BƯỚC {s.step}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold">{s.title}</h3>
                  <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
                    {s.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </Reveal>

      {/* CTA Banner cuối trang */}
      <Reveal>
        <section className="relative overflow-hidden rounded-3xl border border-[var(--color-border)] bg-[var(--color-secondary)] text-white shadow-[var(--shadow-lg)] dark:bg-[#141b2d]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-ai)] opacity-90"
          />
          <div className="relative flex flex-col items-start justify-between gap-6 p-7 sm:flex-row sm:items-center md:p-10">
            <div className="max-w-xl space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm">
                <span>Sẵn sàng cho cuộc hẹn tiếp theo?</span>
              </div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Lên lịch thông minh. Kết nối dễ dàng. Cùng nhau trải nghiệm.
              </h2>
              <p className="text-sm text-white/85">
                Trải nghiệm ngay với tài khoản mẫu hoặc đăng ký miễn phí chỉ trong 30 giây.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Link to={ROUTES.REGISTER}>
                <Button
                  variant="secondary"
                  size="lg"
                  className="border-0 !bg-white !text-slate-900 shadow-sm hover:!bg-slate-100"
                >
                  Bắt đầu miễn phí
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link to={ROUTES.LOGIN}>
                <Button
                  variant="secondary"
                  size="lg"
                  className="!border-white/35 !bg-white/12 !text-white hover:!bg-white/22"
                >
                  Đăng nhập ngay
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
