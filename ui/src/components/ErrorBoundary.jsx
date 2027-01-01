import React from 'react';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';

function sameResetKeys(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('Unexpected render error') };
  }

  componentDidCatch(error, info) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[ErrorBoundary]', this.props.title || 'View crashed', error, info?.componentStack || '');
    }
    if (typeof this.props.onError === 'function') {
      try { this.props.onError(error, info); } catch { /* ignore */ }
    }
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && !sameResetKeys(prevProps.resetKeys, this.props.resetKeys)) {
      this.setState({ error: null });
    }
  }

  handleReset() {
    this.setState({ error: null });
    if (typeof this.props.onReset === 'function') {
      try { this.props.onReset(); } catch { /* ignore */ }
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const {
      title = 'Something went wrong',
      compact = false,
      onClose,
    } = this.props;
    const message = error && error.message ? String(error.message) : 'A display error occurred in this section.';

    if (compact) {
      return (
        <div
          data-testid="error-boundary-fallback"
          role="alert"
          className="rounded-2xl border p-4 space-y-2.5 text-center"
          style={{
            backgroundColor: 'var(--bl-surface-2, var(--bg-card))',
            borderColor: 'var(--bl-border-strong, var(--border-subtle))',
            color: 'var(--bl-text, var(--text-primary))',
          }}
        >
          <div className="mx-auto w-9 h-9 rounded-full flex items-center justify-center" style={{ backgroundColor: 'rgba(244, 63, 94, 0.14)', color: 'var(--negative, #F43F5E)' }}>
            <AlertTriangle size={18} />
          </div>
          <div className="space-y-1">
            <div className="text-[13.5px] font-bold">{title}</div>
            <div className="text-[11.5px] break-words" style={{ color: 'var(--bl-text-2, var(--text-secondary))' }}>
              {message}
            </div>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-3.5 py-2 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5"
              style={{
                backgroundColor: 'var(--bl-accent, var(--accent))',
                color: 'var(--bl-accent-fg, var(--accent-fg))',
              }}
            >
              <RotateCcw size={13} />
              <span>Retry</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  onClose();
                }}
                className="px-3.5 py-2 rounded-xl text-[12px] font-semibold border inline-flex items-center gap-1.5"
                style={{
                  borderColor: 'var(--bl-border, var(--border-subtle))',
                  color: 'var(--bl-text-2, var(--text-secondary))',
                  backgroundColor: 'var(--bl-surface, var(--bg-pill))',
                }}
              >
                <X size={13} />
                <span>Close</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        data-testid="error-boundary-fallback"
        role="alert"
        className="min-h-[260px] w-full flex items-center justify-center p-6"
        style={{ color: 'var(--bl-text, var(--text-primary))' }}
      >
        <div
          className="w-full max-w-[380px] rounded-3xl border p-5 space-y-3 text-center shadow-lg"
          style={{
            backgroundColor: 'var(--bl-surface, var(--bg-card))',
            borderColor: 'var(--bl-border-strong, var(--border-subtle))',
          }}
        >
          <div className="mx-auto w-11 h-11 rounded-2xl flex items-center justify-center" style={{ backgroundColor: 'rgba(244, 63, 94, 0.14)', color: 'var(--negative, #F43F5E)' }}>
            <AlertTriangle size={22} />
          </div>
          <div className="space-y-1">
            <h2 className="text-[15px] font-extrabold">{title}</h2>
            <p className="text-[12px] break-words" style={{ color: 'var(--bl-text-2, var(--text-secondary))' }}>
              {message}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2.5 rounded-2xl text-[13px] font-bold inline-flex items-center gap-1.5"
              style={{
                backgroundColor: 'var(--bl-accent, var(--accent))',
                color: 'var(--bl-accent-fg, var(--accent-fg))',
              }}
            >
              <RotateCcw size={14} />
              <span>Try again</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  onClose();
                }}
                className="px-4 py-2.5 rounded-2xl text-[13px] font-semibold border inline-flex items-center gap-1.5"
                style={{
                  borderColor: 'var(--bl-border, var(--border-subtle))',
                  color: 'var(--bl-text-2, var(--text-secondary))',
                  backgroundColor: 'var(--bl-surface-2, var(--bg-pill))',
                }}
              >
                <X size={14} />
                <span>Close</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
