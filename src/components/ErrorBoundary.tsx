import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
  stack: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, errorMessage: '', stack: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || String(error),
      stack: error?.stack || '',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Renderer ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#F5F6F8] p-8 text-slate-900">
          <div className="w-full max-w-xl rounded-lg border border-rose-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-rose-700">Application Error</h2>
            <p className="mt-1.5 font-mono text-xs text-rose-600">{this.state.errorMessage}</p>
            {this.state.stack && (
              <pre className="mt-3 max-h-48 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-600">
                {this.state.stack}
              </pre>
            )}
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
