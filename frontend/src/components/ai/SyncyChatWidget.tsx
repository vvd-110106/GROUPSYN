import {
  ArrowRight,
  Maximize2,
  Minimize2,
  Minus,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SyncyMascot } from '@/components/ai/SyncyMascot';
import { Badge, Button, IconButton } from '@/components/ui';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/stores/authStore';

type ChatWindowState = 'closed' | 'minimized' | 'open' | 'expanded';

interface SuggestedPrompt {
  text: string;
  targetRoute: string;
  targetLabel: string;
}

const SUGGESTED_PROMPTS: SuggestedPrompt[] = [
  {
    text: 'Sắp xếp lịch cá nhân cho tôi.',
    targetRoute: ROUTES.CALENDAR,
    targetLabel: 'Mở Lịch cá nhân & Trợ lý sắp xếp',
  },
  {
    text: 'Tìm thời gian rảnh chung của nhóm.',
    targetRoute: ROUTES.GROUPS,
    targetLabel: 'Mở Nhóm & Heatmap giờ rảnh',
  },
  {
    text: 'Gợi ý địa điểm đi chơi cuối tuần.',
    targetRoute: ROUTES.DISCOVER,
    targetLabel: 'Mở Khám phá địa điểm',
  },
  {
    text: 'Lập kế hoạch đi chơi với ngân sách 500.000đ.',
    targetRoute: ROUTES.ITINERARY_NEW,
    targetLabel: 'Mở AI Plan Builder',
  },
  {
    text: 'Kiểm tra lịch có bị trùng không.',
    targetRoute: ROUTES.CALENDAR,
    targetLabel: 'Kiểm tra xung đột trên Lịch',
  },
  {
    text: 'Tôi nên xuất phát lúc mấy giờ?',
    targetRoute: ROUTES.CALENDAR,
    targetLabel: 'Xem giờ xuất phát thông minh',
  },
  {
    text: 'Tối ưu lịch trình của tôi.',
    targetRoute: '/app/itineraries/1',
    targetLabel: 'Mở Lịch trình & Đề xuất điều chỉnh',
  },
  {
    text: 'Điều chỉnh kế hoạch khi thời tiết thay đổi.',
    targetRoute: '/app/itineraries/1',
    targetLabel: 'Xem Dự báo thời tiết & Replanning',
  },
];

/**
 * Nút mở và cửa sổ trò chuyện nổi Syncy AI cho khu vực người dùng & trang giới thiệu.
 * Trong MVP 5 tuần đầu chỉ hoàn thiện UI/UX (Coming Soon), không giả lập phản hồi AI thật.
 */
export function SyncyChatWidget({ mobileAboveNav = false }: { mobileAboveNav?: boolean }) {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [windowState, setWindowState] = useState<ChatWindowState>('closed');
  const [hovered, setHovered] = useState(false);
  const [inputText, setInputText] = useState('');
  const [selectedPrompt, setSelectedPrompt] = useState<SuggestedPrompt | null>(null);

  useEffect(() => {
    if (windowState === 'closed') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWindowState('closed');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [windowState]);

  const positionClass = mobileAboveNav
    ? 'bottom-20 right-4 md:bottom-6 md:right-6'
    : 'bottom-5 right-4 md:bottom-6 md:right-6';

  function handleSelectSuggestion(prompt: SuggestedPrompt) {
    setSelectedPrompt(prompt);
    setInputText(prompt.text);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = inputText.trim();
    if (!text) return;
    const matched = SUGGESTED_PROMPTS.find((p) => p.text === text);
    setSelectedPrompt(
      matched ?? {
        text,
        targetRoute: isAuthenticated ? ROUTES.ITINERARY_NEW : ROUTES.LOGIN,
        targetLabel: isAuthenticated ? 'Mở AI Plan Builder' : 'Đăng nhập để trải nghiệm',
      },
    );
  }

  function handleNavigateTarget(route: string) {
    setWindowState('closed');
    navigate(isAuthenticated ? route : ROUTES.LOGIN);
  }

  if (windowState === 'closed') {
    return (
      <div className={`fixed z-40 ${positionClass}`}>
        <div className="group relative flex items-center">
          <div
            role="tooltip"
            className="pointer-events-none absolute right-full mr-3 hidden whitespace-nowrap rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] shadow-[var(--shadow-md)] group-hover:block"
          >
            Xin chào! Mình là <strong className="text-[var(--color-ai-accent)]">Syncy AI</strong>
          </div>

          <button
            type="button"
            aria-label="Mở trợ lý Syncy AI"
            onClick={() => setWindowState('open')}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className="relative flex h-14 w-14 items-center justify-center rounded-full border border-[var(--color-ai-accent)]/35 bg-[var(--color-bg-surface)] shadow-[var(--shadow-float)] ring-4 ring-[var(--color-ai-accent)]/10 transition-transform duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ai-accent)] sm:h-15 sm:w-15"
          >
            <SyncyMascot size="md" mood={hovered ? 'waving' : 'idle'} animate={hovered} />
            <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[image:var(--gradient-ai)] text-white shadow-xs">
              <Sparkles className="h-2.5 w-2.5" />
            </span>
          </button>
        </div>
      </div>
    );
  }

  if (windowState === 'minimized') {
    return (
      <div className={`fixed z-40 ${positionClass}`}>
        <div className="gs-modal-enter flex items-center gap-2.5 rounded-full border border-[var(--color-ai-accent)]/35 bg-[var(--color-bg-surface)] py-1.5 pl-2 pr-2 shadow-[var(--shadow-float)]">
          <button
            type="button"
            onClick={() => setWindowState('open')}
            className="flex items-center gap-2 text-left"
          >
            <SyncyMascot size="xs" mood="idle" />
            <div className="pr-1">
              <div className="text-xs font-bold leading-tight text-[var(--color-text-primary)]">
                Syncy AI
              </div>
              <div className="text-xs text-[var(--color-text-secondary)]">
                Trợ lý thông minh
              </div>
            </div>
          </button>
          <IconButton label="Mở rộng Syncy AI" onClick={() => setWindowState('open')}>
            <Maximize2 className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Đóng Syncy AI" onClick={() => setWindowState('closed')}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>
    );
  }

  const isExpanded = windowState === 'expanded';

  return (
    <div className={`fixed z-40 ${positionClass}`}>
      <section
        role="dialog"
        aria-label="Cửa sổ trợ lý Syncy AI"
        className={`gs-modal-enter flex flex-col overflow-hidden rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-lg)] transition-[width,height] duration-200 ${
          isExpanded
            ? 'h-[600px] max-h-[min(600px,calc(100vh-6rem))] w-[calc(100vw-2rem)] sm:w-[500px]'
            : 'h-[520px] max-h-[min(520px,calc(100vh-7rem))] w-[calc(100vw-2rem)] sm:w-[375px]'
        }`}
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <SyncyMascot size="sm" mood="happy" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-sm font-bold text-[var(--color-text-primary)]">
                  Syncy AI
                </h2>
                <Badge tone="ai">Coming Soon</Badge>
              </div>
              <p className="truncate text-[11px] text-[var(--color-text-secondary)]">
                Trợ lý thông minh của GROUPSYNC
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton label="Thu nhỏ" onClick={() => setWindowState('minimized')}>
              <Minus className="h-4 w-4" />
            </IconButton>
            <IconButton
              label={isExpanded ? 'Thu gọn cửa sổ' : 'Mở rộng cửa sổ'}
              onClick={() => setWindowState(isExpanded ? 'open' : 'expanded')}
            >
              {isExpanded ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </IconButton>
            <IconButton label="Đóng" onClick={() => setWindowState('closed')}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex flex-col items-center rounded-2xl border border-[var(--color-ai-accent)]/20 bg-gradient-to-b from-[var(--color-ai-soft)]/55 to-[var(--color-bg-canvas)] px-4 py-4 text-center">
            <SyncyMascot size="lg" mood="happy" animate={false} />
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--color-bg-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-ai-accent)] shadow-xs">
              <Sparkles className="h-3 w-3" />
              Coming Soon · Trợ lý hội thoại
            </div>
            <h3 className="mt-2 text-sm font-bold text-[var(--color-text-primary)]">
              Xin chào! Mình là Syncy AI
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-secondary)]">
              Mình giúp bạn sắp xếp lịch cá nhân, tìm giờ rảnh chung của nhóm, đề xuất địa điểm và
              cân đối ngân sách đi chơi.
            </p>
          </div>

          {selectedPrompt && (
            <div className="space-y-2.5 rounded-2xl border border-[var(--color-ai-accent)]/30 bg-[var(--color-ai-soft)]/35 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--color-text-primary)]">
                  Đã ghi nhận câu hỏi thử nghiệm
                </span>
                <Badge tone="neutral">Coming Soon</Badge>
              </div>
              <p className="rounded-xl bg-[var(--color-bg-surface)] px-3 py-2 font-medium text-[var(--color-text-primary)]">
                “{selectedPrompt.text}”
              </p>
              <p className="leading-relaxed text-[var(--color-text-secondary)]">
                Trò chuyện tự nhiên trực tiếp trong Chatbox đang được hoàn thiện cho giai đoạn sau
                MVP. Hiện bạn có thể sử dụng ngay chức năng tương ứng trên hệ thống:
              </p>
              <Button
                size="sm"
                variant="ai"
                className="w-full"
                onClick={() => handleNavigateTarget(selectedPrompt.targetRoute)}
              >
                {selectedPrompt.targetLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Câu hỏi gợi ý
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_PROMPTS.map((item) => (
                <button
                  key={item.text}
                  type="button"
                  onClick={() => handleSelectSuggestion(item)}
                  className={`rounded-xl border px-2.5 py-1.5 text-left text-xs transition ${
                    selectedPrompt?.text === item.text
                      ? 'border-[var(--color-ai-accent)] bg-[var(--color-ai-soft)] font-semibold text-[var(--color-ai-accent)]'
                      : 'border-[var(--color-border)] bg-[var(--color-bg-canvas)] text-[var(--color-text-secondary)] hover:border-[var(--color-ai-accent)]/45 hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {item.text}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="space-y-2 border-t border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Nhập yêu cầu cho Syncy AI..."
              aria-label="Nhập nội dung trò chuyện với Syncy AI"
              className="h-9 flex-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-ai-accent)] focus:outline-none"
            />
            <Button type="submit" variant="ai" size="sm" aria-label="Gửi tin nhắn">
              <Send className="h-3.5 w-3.5" />
            </Button>
          </form>
          <p className="text-center text-[11px] text-[var(--color-text-muted)]">
            Tính năng trò chuyện Syncy AI đang được phát triển (Coming Soon).
          </p>
        </footer>
      </section>
    </div>
  );
}
