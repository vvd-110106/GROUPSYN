import { CalendarRange, Clock, Navigation, Sparkles, Users } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { HERO_MEDIA } from '@/components/media/mediaCatalog';
import { ThemeToggle } from '@/components/ui';
import { ROUTES } from '@/constants/routes';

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
  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--color-bg-canvas)]">
      <header className="gs-glass sticky top-0 z-20 border-b border-[var(--color-border)]">
        <div className="mx-auto flex h-[var(--header-height)] max-w-7xl items-center justify-between gap-2 px-3 sm:px-4 md:px-6">
          <Link to={ROUTES.LANDING} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-brand-action)] text-white">
              <CalendarRange className="h-4 w-4" />
            </span>
            <span className="text-base font-bold tracking-tight">GROUPSYNC</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-10 px-4 py-8 sm:items-center sm:px-6 lg:grid-cols-12 lg:px-8">
        <section className="hidden space-y-5 lg:col-span-6 lg:block">
          <div className="relative overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-surface)]">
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
                <div key={item.title} className="flex items-start gap-3.5">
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

        <section className="mx-auto w-full min-w-0 max-w-lg lg:col-span-6">
          <div className="sm:rounded-xl sm:border sm:border-[var(--color-border)] sm:bg-[var(--color-bg-surface)] sm:p-8">
            <Outlet />
          </div>
        </section>
      </main>
    </div>
  );
}
