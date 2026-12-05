import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import i18n from '../lib/i18n';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
  };

  private handleLanguageChange = (): void => {
    if (this.state.hasError) {
      this.forceUpdate();
    }
  };

  public componentDidMount(): void {
    i18n.on('languageChanged', this.handleLanguageChange);
  }

  public componentWillUnmount(): void {
    i18n.off('languageChanged', this.handleLanguageChange);
  }

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleGoHome = (): void => {
    this.setState({ hasError: false });
    window.location.assign('/');
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-[60vh] items-center justify-center p-4">
        <div className="glass-card w-full max-w-md rounded-3xl p-6 sm:p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-festive-red/40 bg-festive-red/15 text-festive-red">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-extrabold text-white">
            {i18n.t('errorBoundary.title', { defaultValue: 'Something went wrong' })}
          </h1>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-300">
            {i18n.t('errorBoundary.desc', {
              defaultValue:
                'An unexpected error occurred. Try reloading the page or returning home.',
            })}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 rounded-xl bg-festive-gold px-4 py-2.5 text-xs font-bold text-winter-950 transition hover:brightness-105"
            >
              <RefreshCw className="h-4 w-4" />
              <span>
                {i18n.t('errorBoundary.reload', { defaultValue: 'Reload page' })}
              </span>
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-winter-800/80 px-4 py-2.5 text-xs font-semibold text-white transition hover:border-festive-gold/40"
            >
              <Home className="h-4 w-4" />
              <span>{i18n.t('errorBoundary.goHome', { defaultValue: 'Go home' })}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
