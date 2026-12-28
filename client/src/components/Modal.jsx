import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, AlertTriangle } from 'lucide-react';
import { Spinner } from './ui';

export default function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-5xl' }[size];
  const node = (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-[#28283D]/35 p-0 backdrop-blur-[3px] sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex min-h-full items-end justify-center sm:items-center p-0 sm:p-2">
        <div
          role="dialog"
          aria-modal="true"
          className={`flex max-h-[92vh] w-full ${width} flex-col rounded-t-xl bg-white shadow-pop border border-ink-200/70 sm:rounded-xl my-auto anim-pop`}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-4 border-b border-ink-100 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h2 className="text-base sm:text-[17px] font-bold tracking-tight text-ink-900">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs sm:text-[13px] text-ink-500">{subtitle}</p>}
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
          <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-ink-100 bg-ink-50/60 px-4 py-3 sm:px-6 sm:py-3.5 sm:rounded-b-xl">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmText = 'Confirm', danger = false, loading = false }) {
  return (
    <Modal open={open} onClose={onClose} size="sm" title={title}
      footer={<>
        <button className="btn btn-outline" onClick={onClose} disabled={loading}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={loading}>{loading && <Spinner className="h-4 w-4 text-white" />}{confirmText}</button>
      </>}>
      <div className="flex gap-3">
        {danger && <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><AlertTriangle className="h-5 w-5" /></div>}
        <p className="pt-1.5 text-sm text-ink-600">{message}</p>
      </div>
    </Modal>
  );
}
