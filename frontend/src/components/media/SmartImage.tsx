import { ImageOff } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ImageSourceType } from '@/types/itinerary';

export type ImageAspect = '16/10' | '16/9' | '4/3' | '3/2' | '3/4' | '1/1' | '21/9';

const aspectClasses: Record<ImageAspect, string> = {
  '16/10': 'aspect-[16/10]',
  '16/9': 'aspect-video',
  '4/3': 'aspect-[4/3]',
  '3/2': 'aspect-[3/2]',
  '3/4': 'aspect-[3/4]',
  '1/1': 'aspect-square',
  '21/9': 'aspect-[21/9]',
};

const SOURCE_LABELS: Partial<Record<ImageSourceType, string>> = {
  CATEGORY_ILLUSTRATION: 'Ảnh minh họa danh mục',
  GOOGLE_PLACES: 'Ảnh địa điểm thực tế',
  USER_UPLOAD: 'Ảnh thành viên tải lên',
};

export interface SmartImageProps {
  src?: string;
  alt: string;
  aspect?: ImageAspect;
  loading?: 'lazy' | 'eager';
  zoomOnHover?: boolean;
  className?: string;
  imgClassName?: string;
  imageSource?: ImageSourceType;
  showSourceBadge?: boolean;
  fallbackLabel?: string;
  children?: ReactNode;
}

export function SmartImage({
  src,
  alt,
  aspect = '16/10',
  loading = 'lazy',
  zoomOnHover = false,
  className = '',
  imgClassName = '',
  imageSource,
  showSourceBadge = false,
  fallbackLabel = 'Chưa có ảnh thực tế',
  children,
}: SmartImageProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  const showFallback = !src || errored;
  const sourceLabel = imageSource ? SOURCE_LABELS[imageSource] : undefined;

  return (
    <div
      className={`relative w-full overflow-hidden bg-[var(--color-bg-elevated)] ${aspectClasses[aspect]} ${className}`}
    >
      {showFallback ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[var(--color-primary-soft)] via-[var(--color-bg-elevated)] to-[var(--color-ai-soft)] px-3 text-center text-[var(--color-text-secondary)]">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-bg-surface)]/80 text-[var(--color-primary)] shadow-xs">
            <ImageOff className="h-4 w-4" />
          </span>
          <span className="text-[11px] font-medium">{fallbackLabel}</span>
        </div>
      ) : (
        <>
          {!loaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 animate-pulse bg-gradient-to-r from-[var(--color-bg-elevated)] via-[var(--color-bg-surface)]/40 to-[var(--color-bg-elevated)]"
            />
          )}
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            loading={loading}
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            className={`h-full w-full object-cover transition-opacity duration-300 ${
              loaded ? 'opacity-100' : 'opacity-0'
            } ${zoomOnHover ? 'gs-img-zoom' : ''} ${imgClassName}`}
          />
        </>
      )}

      {showSourceBadge && sourceLabel && !showFallback && (
        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-slate-950/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-[3px]">
          {sourceLabel}
        </span>
      )}

      {children}
    </div>
  );
}
