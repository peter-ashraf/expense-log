import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Lock, AlertTriangle, Unlock, X } from 'lucide-react';

export default function LockedStatementModal({ prompt, onConfirm, onClose }) {
  const open = Boolean(prompt);
  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="locked-stmt-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="tt-modal-overlay fixed inset-0 z-[80] flex items-center justify-center p-4"
        >
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Statement locked"
            data-testid="locked-statement-modal"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-[360px] rounded-[22px] border p-4 space-y-3 shadow-2xl"
            style={{ backgroundColor: 'var(--bl-surface-solid)', borderColor: 'var(--bl-border-strong)', color: 'var(--bl-text)' }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}
                >
                  <Lock size={15} />
                </span>
                <div>
                  <h3 className="text-[15px] font-bold leading-tight">Statement {prompt.statementKey} is locked</h3>
                  <div className="text-[11px]" style={{ color: 'var(--bl-text-3)' }}>{prompt.cardName}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-7 h-7 rounded-full inline-flex items-center justify-center"
                style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}
              >
                <X size={14} />
              </button>
            </div>

            {prompt.isSeed ? (
              <div className="rounded-xl p-3 text-[12px] leading-relaxed" style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}>
                This cycle is part of your locked Stage B seed statement boundary and cannot be re-opened directly. Adjust your seed setup in <b>Settings → Seed statement</b> if needed.
              </div>
            ) : (
              <div className="rounded-xl p-3 text-[12px] leading-relaxed flex items-start gap-2" style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-text)' }}>
                <AlertTriangle size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--bl-warn)' }} />
                <span>
                  To <b>{prompt.label}</b>, re-open statement <b>{prompt.statementKey}</b>. It will be flagged <b>Needs reconciliation</b> until you lock it again against your bank statement.
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold border"
                style={{ borderColor: 'var(--bl-border-strong)', color: 'var(--bl-text-2)' }}
              >
                {prompt.isSeed ? 'Close' : 'Cancel'}
              </button>
              {!prompt.isSeed && (
                <button
                  type="button"
                  data-testid="confirm-reopen-statement"
                  onClick={onConfirm}
                  className="flex-1 py-2.5 rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: 'var(--bl-warn)', color: '#111827' }}
                >
                  <Unlock size={13} />
                  <span>Re-open &amp; continue</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
