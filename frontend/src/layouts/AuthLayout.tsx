import { CalendarRange, Clock, Moon, Navigation, Sparkles, Sun, Users } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { HERO_MEDIA } from '@/components/media/mediaCatalog';
import { ROUTES } from '@/constants/routes';
import { useThemeStore } from '@/stores/themeStore';

const HIGHLIGHTS = [
  {
    icon: Clock,
    title: 'Giờ xuất phát thông minh',
    desc: 'Tự tính thời gian di chuyển, dự phòng và nhắc chuẩn bị trước khi rời đi.',
  },
  {
    icon: Users,
    title: 'Giao lịch rảnh cả nhóm',
    desc: 'Tìm khung giờ chung qua Heatmap, bình chọn nhanh và hỗ trợ Khách mời.',
  },
  {
    icon: Sparkles,
    title: 'Lịch trình & Ngân sách AI',
    desc: 'Khóa hoạt động ưng ý, tái tạo phần còn lại và tự chia chi phí VND.',
  },
];

export function AuthLayout() {
  const { mode, toggleMode } = useThemeStore();

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--color-bg-canvas)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[image:var(--gradient-hero-glow)]"
      />

      <header className="gs-glass sticky top-0 z-20 flex h-[var(--header-height)] items-center justify-between border-b border-[var(--color-border)] px-4 md:px-8">
        <Link to={ROUTES.LANDING} className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[image:var(--gradient-ai)] text-white shadow-xs">
            <CalendarRange className="h-4 w-4" />
          </span>
          <span className="text-base font-bold tracking-tight">GROUPSYNC</span>
        </Link>
        <button
          type="button"
          onClick={toggleMode}
          aria-label="Chuyển giao diện sáng tối"
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-2 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] hover:text-[var(--color-text-primary)]"
        >
          {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      <main className="relative mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-4 py-8 lg:grid-cols-12 lg:px-8">
        <section className="hidden space-y-5 lg:col-span-6 lg:block">
          <div className="relative overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-md)]">
            <SmartImage
              src={HERO_MEDIA.teamCollab}
              alt="Nhóm bạn và đồng nghiệp cùng lên kế hoạch trên GROUPSYNC"
              aspect="16/9"
              loading="eager"
            >
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
              <div className="absolute inset-x-4 bottom-4 flex flex-wrap items-end justify-between gap-2 text-white">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium backdrop-blur-md">
                    Không gian lập lịch cộng tác
                  </div>
                  <h2 className="mt-1.5 text-xl font-bold leading-snug">
                    Mỗi cuộc hẹn bắt đầu từ một kế hoạch chung.
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 rounded-xl bg-slate-950/75 px-3 py-1.5 text-xs font-medium backdrop-blur-md">
                  <Navigation className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Xuất phát 06:25 · Đúng giờ</span>
                </div>
              </div>
            </SmartImage>
          </div>

          <div className="grid gap-3">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 shadow-[var(--shadow-xs)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold">{item.title}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mx-auto w-full max-w-md lg:col-span-6">
          <div className="gs-modal-enter relative overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-md)] sm:p-8">
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 bg-[image:var(--gradient-ai)]"
            />
            <Outlet />
          </div>
        </section>
      </main>
    </div>
  );
}
