import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '@/components/ui/Button';
import type { ImageSourceType } from '@/types/itinerary';

export interface LightboxImageItem {
  url: string;
  alt: string;
  caption?: string;
}

export interface ImageGalleryLightboxProps {
  open: boolean;
  images: LightboxImageItem[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  title?: string;
  imageSource?: ImageSourceType;
}

const SOURCE_DESCRIPTIONS: Partial<Record<ImageSourceType, string>> = {
  CATEGORY_ILLUSTRATION: 'Ảnh minh họa theo danh mục (chưa phải ảnh chụp thực tế tại địa điểm)',
  GOOGLE_PLACES: 'Ảnh địa điểm thực tế từ Google Places',
  USER_UPLOAD: 'Ảnh do thành viên GROUPSYNC tải lên',
};

export function ImageGalleryLightbox({
  open,
  images,
  activeIndex,
  onIndexChange,
  onClose,
  title,
  imageSource,
}: ImageGalleryLightboxProps) {
  const safeIndex = images.length > 0 ? Math.min(Math.max(0, activeIndex), images.length - 1) : 0;
  const current = images[safeIndex];
  const panelRef = useRef<HTMLDivElement>(null);
  const hasImage = Boolean(current);

  useEffect(() => {
    if (!open || !hasImage) return;
    const trigger = document.activeElement;
    panelRef.current?.focus();
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [open, hasImage]);

  useEffect(() => {
    if (!open || images.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Escape chỉ đóng lớp ảnh để người dùng quay lại ngăn chi tiết đang mở.
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        onIndexChange((safeIndex - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        onIndexChange((safeIndex + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, images.length, safeIndex, onIndexChange, onClose]);

  if (!open || !current) return null;

  const sourceHint = imageSource ? SOURCE_DESCRIPTIONS[imageSource] : undefined;

  return createPortal(
    <div
      ref={panelRef}
      tabIndex={-1}
      className="fixed inset-0 z-[60] flex flex-col justify-between bg-slate-950/90 p-4 text-white outline-none backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Thư viện hình ảnh'}
      onClick={onClose}
    >
      <div
        className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          {title && <h3 className="truncate text-sm font-semibold sm:text-base">{title}</h3>}
          <p className="text-xs text-slate-300 tabular-nums">
            Ảnh {safeIndex + 1} / {images.length}
            {sourceHint ? ` · ${sourceHint}` : ''}
          </p>
        </div>
        <IconButton
          label="Đóng bộ sưu tập ảnh"
          variant="ghost"
          className="text-white hover:bg-white/15 hover:text-white"
          onClick={onClose}
        >
          <X className="h-5 w-5" />
        </IconButton>
      </div>

      <div
        className="relative mx-auto flex min-h-0 w-full max-w-4xl flex-1 items-center justify-center py-4"
        onClick={(e) => e.stopPropagation()}
      >
        {images.length > 1 && (
          <button
            type="button"
            aria-label="Ảnh trước"
            onClick={() => onIndexChange((safeIndex - 1 + images.length) % images.length)}
            className="absolute left-0 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/75 text-white transition hover:bg-slate-800 sm:left-2"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div className="gs-modal-enter max-h-[70vh] w-full overflow-hidden rounded-2xl border border-white/15 bg-slate-900 shadow-2xl">
          <img
            src={current.url}
            alt={current.alt}
            className="max-h-[65vh] w-full object-contain sm:object-cover"
          />
          {current.caption && (
            <div className="border-t border-white/10 bg-slate-900/95 px-4 py-2 text-xs text-slate-300">
              {current.caption}
            </div>
          )}
        </div>

        {images.length > 1 && (
          <button
            type="button"
            aria-label="Ảnh tiếp theo"
            onClick={() => onIndexChange((safeIndex + 1) % images.length)}
            className="absolute right-0 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/75 text-white transition hover:bg-slate-800 sm:right-2"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {images.length > 1 && (
        <div
          className="mx-auto flex max-w-full items-center gap-2 overflow-x-auto pb-1"
          onClick={(e) => e.stopPropagation()}
        >
          {images.map((item, idx) => (
            <button
              key={`${item.url}-${idx}`}
              type="button"
              onClick={() => onIndexChange(idx)}
              aria-label={`Chọn ảnh ${idx + 1}`}
              className={`h-12 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                idx === safeIndex
                  ? 'border-[var(--color-primary)] opacity-100'
                  : 'border-transparent opacity-55 hover:opacity-85'
              }`}
            >
              <img src={item.url} alt={item.alt} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
