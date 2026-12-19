import { CheckCircle2, Download, Laptop, Share, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Modal, Tabs, useToast } from '@/components/ui';
import { usePwaInstall } from '@/hooks/usePwaInstall';

interface PwaInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export function PwaInstallModal({ open, onClose }: PwaInstallModalProps) {
  const toast = useToast();
  const { status, canPrompt, triggerInstall } = usePwaInstall();
  const [osTab, setOsTab] = useState('android');

  async function handleInstallClick() {
    if (canPrompt) {
      const outcome = await triggerInstall();
      if (outcome === 'accepted') {
        toast.info('Bạn đã chấp nhận yêu cầu cài đặt. Hãy kiểm tra biểu tượng trên thiết bị.');
      }
      return;
    }
    toast.info('Hãy làm theo hướng dẫn bên dưới để thêm GROUPSYNC vào màn hình chính.');
  }

  return (
    <Modal open={open} onClose={onClose} title="Cài đặt GROUPSYNC trên thiết bị" size="md">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)]/60 p-4">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="Logo GROUPSYNC"
              className="h-12 w-12 rounded-xl shadow-xs"
            />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold">GROUPSYNC</h3>
                <Badge
                  tone={
                    status === 'installed' ? 'success' : status === 'ready' ? 'primary' : 'neutral'
                  }
                >
                  {status === 'installed'
                    ? 'Đã cài đặt'
                    : status === 'ready'
                      ? 'Sẵn sàng cài đặt'
                      : 'Cài thủ công qua trình duyệt'}
                </Badge>
              </div>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Mở nhanh từ màn hình chính, giao diện gọn toàn màn hình và nhận thông báo đẩy.
              </p>
            </div>
          </div>

          {status === 'installed' ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-success)]">
              <CheckCircle2 className="h-4 w-4" />
              Đang dùng chế độ ứng dụng
            </span>
          ) : (
            <Button size="sm" onClick={handleInstallClick}>
              <Download className="h-4 w-4" />
              Cài đặt GROUPSYNC
            </Button>
          )}
        </div>

        <Tabs
          activeId={osTab}
          onChange={setOsTab}
          items={[
            { id: 'android', label: 'Android (Chrome)' },
            { id: 'iphone', label: 'iPhone (Safari)' },
            { id: 'desktop', label: 'Máy tính (Chrome / Edge)' },
          ]}
        />

        {osTab === 'android' && (
          <div className="space-y-2.5 text-sm text-[var(--color-text-secondary)]">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-text-primary)]">
              <Smartphone className="h-4 w-4 text-[var(--color-primary)]" />
              Các bước cài đặt trên Android
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>Mở GROUPSYNC bằng trình duyệt <strong>Google Chrome</strong>.</li>
              <li>Nhấn nút <strong>Cài đặt GROUPSYNC</strong> ở trên hoặc chọn biểu tượng <strong>ba chấm (⋮)</strong> góc phải trên.</li>
              <li>Chọn <strong>Thêm vào màn hình chính</strong> (hoặc <strong>Cài đặt ứng dụng</strong>) → nhấn <strong>Cài đặt</strong>.</li>
            </ol>
          </div>
        )}

        {osTab === 'iphone' && (
          <div className="space-y-2.5 text-sm text-[var(--color-text-secondary)]">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-text-primary)]">
              <Share className="h-4 w-4 text-[var(--color-primary)]" />
              Các bước thêm vào màn hình chính trên iPhone
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>Mở GROUPSYNC bằng trình duyệt <strong>Safari</strong> (iOS 16.4 trở lên để hỗ trợ Web Push).</li>
              <li>Nhấn biểu tượng <strong>Chia sẻ (Share)</strong> ở thanh công cụ phía dưới màn hình.</li>
              <li>Cuộn xuống chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong> → nhấn <strong>Thêm</strong>.</li>
            </ol>
          </div>
        )}

        {osTab === 'desktop' && (
          <div className="space-y-2.5 text-sm text-[var(--color-text-secondary)]">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-text-primary)]">
              <Laptop className="h-4 w-4 text-[var(--color-primary)]" />
              Các bước cài đặt trên Windows / macOS
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>Mở GROUPSYNC bằng <strong>Chrome</strong> hoặc <strong>Microsoft Edge</strong>.</li>
              <li>Nhấn biểu tượng <strong>Cài đặt ứng dụng</strong> nằm ở cuối thanh địa chỉ URL (hoặc nút Cài đặt ở trên).</li>
              <li>GROUPSYNC sẽ mở dưới dạng cửa sổ độc lập không có thanh trình duyệt.</li>
            </ol>
          </div>
        )}

        <Alert tone="info">
          GROUPSYNC vẫn hoạt động như website chuẩn mà không cần tải qua App Store hay Google Play.
        </Alert>
      </div>
    </Modal>
  );
}
