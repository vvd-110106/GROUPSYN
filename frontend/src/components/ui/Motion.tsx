import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Kích hoạt hiệu ứng xuất hiện mượt mà khi phần tử cuộn vào khung nhìn,
 * tự động hiển thị ngay trong môi trường không hỗ trợ IntersectionObserver.
 */
export function Reveal({
  children,
  className = '',
  delayMs = 0,
}: {
  children: ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(
    () => typeof window === 'undefined' || typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`gs-reveal ${visible ? 'gs-reveal-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Đếm tăng dần giá trị số liệu trên KPI và tự động bỏ qua chuyển động
 * nếu người dùng bật tùy chọn giảm chuyển động (prefers-reduced-motion).
 */
export function AnimatedNumber({
  value,
  durationMs = 550,
  suffix = '',
  decimals = 0,
}: {
  value: number;
  durationMs?: number;
  suffix?: string;
  decimals?: number;
}) {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    if (typeof window === 'undefined') {
      setDisplayValue(value);
      return;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || value === 0 || typeof requestAnimationFrame === 'undefined') {
      setDisplayValue(value);
      return;
    }

    let frameId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(value * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplayValue(value);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, durationMs]);

  const formatted =
    decimals > 0
      ? displayValue.toFixed(decimals)
      : Math.round(displayValue).toLocaleString('vi-VN');

  return (
    <>
      {formatted}
      {suffix}
    </>
  );
}
