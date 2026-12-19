import { X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton } from '@/components/ui/Button';

export type ModalSize = 'sm' | 'md' | 'lg';

const modalWidth: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Theo dõi các lớp overlay đang mở để khóa cuộn nền an toàn và chỉ đóng lớp trên cùng bằng phím Escape.
const activeOverlayStack: symbol[] = [];
let previousBodyOverflow = '';

function useOverlayAccessibility(
  open: boolean,
  panelRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
  preventClose = false,
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const preventCloseRef = useRef(preventClose);
  preventCloseRef.current = preventClose;

  useEffect(() => {
    if (!open) return;

    const overlayId = Symbol('overlay');
    const previouslyFocused = document.activeElement as HTMLElement | null;

    if (activeOverlayStack.length === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activeOverlayStack.push(overlayId);

    panelRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      const isTopMost = activeOverlayStack[activeOverlayStack.length - 1] === overlayId;
      if (!isTopMost) return;

      if (event.key === 'Escape' && !preventCloseRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) {
          event.preventDefault();
          panelRef.current.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || active === panelRef.current || !panelRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !panelRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = activeOverlayStack.lastIndexOf(overlayId);
      if (idx !== -1) activeOverlayStack.splice(idx, 1);
      if (activeOverlayStack.length === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open, panelRef]);
}

const ModalCloseContext = createContext({ requestClose: () => {}, disabled: false });

export function ModalCancelButton({ children = 'Hủy' }: { children?: ReactNode }) {
  const { requestClose, disabled } = useContext(ModalCloseContext);
  return <Button variant="secondary" onClick={requestClose} disabled={disabled}>{children}</Button>;
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  descriptionId?: string;
  size?: ModalSize;
  footer?: ReactNode;
  closeOnBackdrop?: boolean;
  preventClose?: boolean;
  formValues?: readonly (string | number | boolean | null | undefined)[];
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  descriptionId,
  size = 'md',
  footer,
  closeOnBackdrop = true,
  preventClose = false,
  formValues,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const currentForm = JSON.stringify(formValues);
  const currentFormRef = useRef(currentForm);
  currentFormRef.current = currentForm;
  const initialFormRef = useRef(currentForm);

  useEffect(() => {
    if (!open) return;
    initialFormRef.current = currentFormRef.current;
    const viewport = window.visualViewport;
    const backdrop = backdropRef.current;
    if (!viewport || !backdrop) return;
    const fitVisibleViewport = () => {
      backdrop.style.top = `${viewport.offsetTop}px`;
      backdrop.style.height = `${viewport.height}px`;
    };
    fitVisibleViewport();
    viewport.addEventListener('resize', fitVisibleViewport);
    viewport.addEventListener('scroll', fitVisibleViewport);
    return () => {
      viewport.removeEventListener('resize', fitVisibleViewport);
      viewport.removeEventListener('scroll', fitVisibleViewport);
    };
  }, [open]);

  function requestClose() {
    if (preventClose) return;
    if (formValues && currentForm !== initialFormRef.current) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  }

  useOverlayAccessibility(open, panelRef, requestClose, preventClose);

  if (!open) return null;

  return createPortal(
    <ModalCloseContext.Provider value={{ requestClose, disabled: preventClose }}>
      <div
        ref={backdropRef}
        className="fixed inset-x-0 top-0 z-50 flex h-dvh items-center justify-center bg-[var(--color-overlay)] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,var(--safe-bottom))]"
        onClick={() => { if (closeOnBackdrop) requestClose(); }}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          aria-describedby={descriptionId}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          className={`gs-modal-enter flex max-h-full w-full flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-md)] focus:outline-none ${modalWidth[size]}`}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-divider)] px-4 py-3.5 sm:px-5">
            <h2 className="min-w-0 wrap-anywhere text-base font-semibold tracking-tight">{title}</h2>
            {!preventClose && (
              <IconButton label="Đóng hộp thoại" onClick={requestClose} className="shrink-0">
                <X className="h-4 w-4" />
              </IconButton>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
          {footer && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-[var(--color-divider)] px-4 py-3 sm:px-5">
              {footer}
            </div>
          )}
        </div>
      </div>
      {discardOpen && (
        <Modal
          open
          title="Bỏ thay đổi chưa lưu?"
          size="sm"
          onClose={() => setDiscardOpen(false)}
          footer={
            <>
              <ModalCancelButton>Tiếp tục chỉnh sửa</ModalCancelButton>
              <Button variant="danger" onClick={() => { setDiscardOpen(false); onClose(); }}>
                Bỏ thay đổi
              </Button>
            </>
          }
        >
          <p className="text-sm text-[var(--color-text-secondary)]">Các thay đổi trong biểu mẫu này sẽ mất khi đóng.</p>
        </Modal>
      )}
    </ModalCloseContext.Provider>,
    document.body,
  );
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: 'left' | 'right';
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlayAccessibility(open, panelRef, onClose, false);

  if (!open) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex bg-[var(--color-overlay)] ${
        side === 'right' ? 'justify-end' : 'justify-start'
      }`}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`flex h-dvh w-full flex-col border-[var(--color-border)] bg-[var(--color-bg-surface)] pt-[env(safe-area-inset-top)] pb-[var(--safe-bottom)] shadow-[var(--shadow-md)] focus:outline-none ${
          side === 'right'
            ? 'gs-drawer-right-enter max-w-md border-l'
            : 'gs-drawer-left-enter max-w-xs border-r'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-divider)] px-4 py-3.5 sm:px-5">
          <h2 className="min-w-0 wrap-anywhere text-base font-semibold tracking-tight">{title}</h2>
          <IconButton label="Đóng ngăn kéo" onClick={onClose} className="shrink-0">
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export interface DropdownItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
}

export function Dropdown({
  trigger,
  children,
  items,
  align = 'right',
  triggerLabel = 'Mở menu tùy chọn',
}: {
  trigger: ReactNode;
  children?: (close: () => void) => ReactNode;
  items?: DropdownItem[];
  align?: 'left' | 'right';
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={triggerLabel}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex cursor-pointer items-center rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
      >
        {trigger}
      </button>
      {open && (
        <div
          role="menu"
          className={`gs-modal-enter absolute z-40 mt-1.5 min-w-[200px] rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-1.5 shadow-[var(--shadow-md)] ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {children
            ? children(() => setOpen(false))
            : items?.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition hover:bg-[var(--color-bg-elevated)] ${
                    item.danger ? 'text-[var(--color-danger)]' : 'text-[var(--color-text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
        </div>
      )}
    </div>
  );
}

export function Popover({
  trigger,
  content,
  children,
  align = 'right',
  triggerLabel = 'Mở khung thông tin',
}: {
  trigger: ReactNode;
  content?: ReactNode;
  children?: ReactNode;
  align?: 'left' | 'right';
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex cursor-pointer items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
      >
        {trigger}
      </button>
      {open && (
        <div
          className={`gs-modal-enter absolute z-40 mt-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-3.5 shadow-[var(--shadow-md)] ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {content ?? children}
        </div>
      )}
    </div>
  );
}

export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 hidden -translate-x-1/2 rounded-md bg-[var(--color-text-primary)] px-2 py-1 text-xs whitespace-nowrap text-[var(--color-bg-surface)] shadow-sm group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}
