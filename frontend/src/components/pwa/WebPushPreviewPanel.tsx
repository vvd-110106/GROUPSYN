import { AlertTriangle, Bell, Clock, Info, Laptop, Smartphone } from 'lucide-react';
import { Alert, Badge } from '@/components/ui';

export function WebPushPreviewPanel() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Minh họa thông báo đẩy trên thiết bị</h3>
          <p className="text-xs text-[var(--color-text-secondary)]">
            Hình minh họa cách thông báo hệ điều hành hiển thị khi người dùng đã cấp quyền Web Push.
          </p>
        </div>
        <Badge tone="neutral">Minh họa OS</Badge>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-[var(--color-border)] bg-slate-900 p-4 text-slate-100 shadow-sm">
          <div className="mb-3 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1 font-medium">
              <Smartphone className="h-3.5 w-3.5" />
              Màn hình khóa Android
            </span>
            <span className="tabular-nums">06:45</span>
          </div>
          <div className="rounded-xl border border-slate-700 bg-slate-800/90 p-3">
            <div className="flex items-center justify-between text-[11px] text-indigo-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Bell className="h-3 w-3" />
                GROUPSYNC
              </span>
              <span>Bây giờ</span>
            </div>
            <div className="mt-1.5 text-xs font-semibold text-white">Sắp đến giờ đi học!</div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
              Bạn có lịch đi học lúc 07:00. Còn 15 phút nữa sự kiện sẽ bắt đầu.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] bg-slate-900 p-4 text-slate-100 shadow-sm">
          <div className="mb-3 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1 font-medium">
              <Smartphone className="h-3.5 w-3.5" />
              Màn hình khóa iPhone
            </span>
            <span className="tabular-nums">06:10</span>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur">
            <div className="flex items-center justify-between text-[11px] text-violet-200">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Clock className="h-3 w-3" />
                GROUPSYNC
              </span>
              <span>Vừa xong</span>
            </div>
            <div className="mt-1.5 text-xs font-semibold text-white">
              Đến giờ chuẩn bị xuất phát!
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-200">
              Bạn nên xuất phát lúc 06:25 để đến trường đúng giờ.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between text-[11px] text-[var(--color-text-secondary)]">
            <span className="inline-flex items-center gap-1 font-medium">
              <Laptop className="h-3.5 w-3.5" />
              Trung tâm thông báo máy tính
            </span>
            <span className="tabular-nums">10:02</span>
          </div>
          <div className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-bg-surface)] p-3">
            <div className="flex items-center justify-between text-[11px] text-[var(--color-warning)]">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3 w-3" />
                GROUPSYNC
              </span>
              <span className="text-[var(--color-text-muted)]">Cảnh báo</span>
            </div>
            <div className="mt-1.5 text-xs font-semibold text-[var(--color-text-primary)]">
              Lịch trình có xung đột!
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
              Bạn không có đủ thời gian di chuyển đến sự kiện tiếp theo.
            </p>
          </div>
        </div>
      </div>

      <Alert tone="info">
        <div className="flex items-start gap-1.5 text-xs">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Lưu ý: Thời điểm nhận thông báo đẩy phụ thuộc vào quyền thông báo người dùng đã cấp,
            trình duyệt, chế độ tiết kiệm pin của thiết bị và kết nối mạng tại thời điểm gửi.
          </span>
        </div>
      </Alert>
    </div>
  );
}
