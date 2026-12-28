import React from 'react';
import { AlertTriangle, RefreshCw, Home, ChevronDown, ChevronUp } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      reported: false,
      incidentId: null,
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo });

    // Safely send diagnostic report to backend System Error Monitor
    try {
      fetch('/api/system-errors/client', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: error?.message || 'Uncaught client render error',
          stack: error?.stack || '',
          componentStack: errorInfo?.componentStack || '',
          url: window.location.href,
          userAgent: navigator.userAgent,
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.data?.incidentId) {
            this.setState({ reported: true, incidentId: data.data.incidentId });
          }
        })
        .catch(() => {});
    } catch {
      // Safe fallback
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-ink-50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-xl sm:p-8">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-100 text-red-600">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-red-700">
                  System Diagnostics &amp; Protection
                </span>
                <h1 className="text-xl font-bold text-ink-900">Application Error Encountered</h1>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-ink-600">
              An unexpected interface exception occurred. The incident has been recorded in the persistent
              system monitoring log for Super Admin investigation and resolution.
            </p>

            {this.state.incidentId && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800">
                <span>Incident Reference:</span>
                <code className="font-mono font-bold">{this.state.incidentId}</code>
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn btn-primary inline-flex items-center gap-2"
              >
                <RefreshCw className="h-4 w-4" /> Reload page
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/';
                }}
                className="btn btn-outline inline-flex items-center gap-2"
              >
                <Home className="h-4 w-4" /> Go to Dashboard
              </button>
              <button
                type="button"
                onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-800 ml-auto"
              >
                {this.state.showDetails ? (
                  <>
                    Hide Technical Details <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    View Technical Details <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>

            {this.state.showDetails && (
              <div className="mt-5 rounded-lg border border-lavender-200 bg-[#F4F3FA] p-4 font-mono text-xs text-ink-800 overflow-x-auto max-h-60">
                <p className="text-danger-600 font-bold mb-2">{this.state.error?.toString()}</p>
                <pre className="whitespace-pre-wrap text-[11px] text-ink-600">
                  {this.state.error?.stack}
                </pre>
                {this.state.errorInfo?.componentStack && (
                  <pre className="mt-2 border-t border-ink-200 pt-2 text-[10px] text-ink-500 whitespace-pre-wrap">
                    {this.state.errorInfo.componentStack}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
