import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('GROUPSYNC ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
          <h1 className="gs-page-title">Đã xảy ra lỗi giao diện</h1>
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
            Vui lòng tải lại trang hoặc quay về trang chủ.
          </p>
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="mt-4 rounded-lg bg-[var(--color-brand-action)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-brand-action-hover)]"
          >
            Quay về trang chủ
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
