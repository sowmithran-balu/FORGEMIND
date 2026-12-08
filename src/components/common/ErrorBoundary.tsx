import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  scope?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[FORGEMIND ErrorBoundary${this.props.scope ? `:${this.props.scope}` : ''}]`, error, info);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  private handleReset = (): void => {
    this.setState({ error: null, componentStack: null });
  };

  render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="flex h-full min-h-[240px] w-full flex-col items-center justify-center bg-[var(--bg-deep)] p-6 text-[var(--text-1)]">
        <div className="lg-glass-3 w-full max-w-2xl rounded-[20px] p-5">
          <div className="flex items-center gap-2 text-[var(--cobalt-text)]">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <h2 className="lg-panel-title">
              FORGEMIND UI recovery{this.props.scope ? ` — ${this.props.scope}` : ''}
            </h2>
          </div>
          <p className="mt-2 font-mono text-xs text-[var(--text-1)]">
            {this.state.error.message || 'Unexpected rendering error'}
          </p>
          {this.state.componentStack && (
            <pre className="mt-3 max-h-48 overflow-auto rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)] p-3 font-mono text-[11px] text-[var(--text-2)]">
              {this.state.componentStack.trim()}
            </pre>
          )}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Recover view
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="lg-btn-secondary px-3.5 py-1.5 text-xs"
            >
              Reload window
            </button>
          </div>
        </div>
      </div>
    );
  }
}
