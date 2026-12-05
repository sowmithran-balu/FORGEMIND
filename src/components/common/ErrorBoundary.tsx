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
      <div className="flex h-full min-h-[240px] w-full flex-col items-center justify-center bg-[#181818] p-6 text-[#CCCCCC]">
        <div className="w-full max-w-2xl rounded-md border border-rose-500/40 bg-[#202022] p-5 shadow-lg">
          <div className="flex items-center gap-2 text-rose-400">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <h2 className="text-sm font-semibold">
              FORGEMIND UI Recovery{this.props.scope ? ` — ${this.props.scope}` : ''}
            </h2>
          </div>
          <p className="mt-2 font-mono text-xs text-rose-200">
            {this.state.error.message || 'Unexpected rendering error'}
          </p>
          {this.state.componentStack && (
            <pre className="mt-3 max-h-48 overflow-auto rounded border border-[#2B2B2B] bg-[#141416] p-2.5 font-mono text-[11px] text-[#9BA1A6]">
              {this.state.componentStack.trim()}
            </pre>
          )}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded bg-[#0078D4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1084DD]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Recover View
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded border border-[#2B2B2B] px-3 py-1.5 text-xs text-[#CCCCCC] hover:bg-[#2A2D2E]"
            >
              Reload Window
            </button>
          </div>
        </div>
      </div>
    );
  }
}
