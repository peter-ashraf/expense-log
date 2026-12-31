import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Archive, Trash2, Lock, X } from 'lucide-react';
import { Section, FieldRow, Segmented, Row } from './SettingsKit';

// Bottom sheet to add or edit a Cash wallet (or v1-only card fallback without duplicate billing cycle fields).
export default function AccountSheet({ sheet, setSheet, installmentsOn, currency, isMain, archived, onSave, onArchive, onDelete, onSwitchToAddCard }) {
  const open = Boolean(sheet);
  const set = (patch) => setSheet((s) => ({ ...s, ...patch }));
  const isAdd = sheet?.mode === 'add';
  const isCash = sheet?.type === 'cash';

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setSheet(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setSheet]);

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="acc-sheet"
          className="tt-modal-overlay fixed inset-0 z-50 flex items-end justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={() => setSheet(null)} />
          <motion.form
            role="dialog"
            aria-modal="true"
            aria-label={isAdd ? (isCash ? 'Add cash wallet' : 'Add account') : `Edit ${sheet.origName}`}
            data-testid="account-sheet"
            onSubmit={(e) => {
              e.preventDefault();
              onSave();
            }}
            className="tt-modal-sheet set-sheet bl-fixed-sheet relative w-full max-w-[440px] rounded-t-[26px] shadow-2xl"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            <div className="tt-modal-header bl-fixed-sheet-head pt-2 pb-2.5 px-4 border-b" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div className="tt-modal-grabber mx-auto w-9 h-[5px] rounded-full mb-2" style={{ backgroundColor: 'var(--border-strong)' }} />
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[16px] font-semibold truncate whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                  {isAdd ? (isCash ? 'New cash wallet' : 'New account') : isCash ? 'Edit cash' : 'Edit card'}
                </h3>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setSheet(null)}
                  className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="tt-modal-body bl-fixed-sheet-body px-4 py-3 space-y-5 scroll-fade-y scroll-fade-compact">
              {isAdd && !onSwitchToAddCard && (
                <Segmented
                  value={sheet.type}
                  onChange={(t) => set({ type: t })}
                  options={[
                    { id: 'card', label: 'Card' },
                    { id: 'cash', label: 'Cash' },
                  ]}
                />
              )}

              {isAdd && onSwitchToAddCard && (
                <button
                  type="button"
                  onClick={onSwitchToAddCard}
                  className="text-[12px] font-semibold underline-offset-2 hover:underline px-1"
                  style={{ color: 'var(--accent)' }}
                >
                  Add a credit card instead
                </button>
              )}

              <Section>
                {isAdd ? (
                  <FieldRow label="Name" htmlFor="acc-name">
                    <input
                      id="acc-name"
                      type="text"
                      maxLength={30}
                      autoComplete="off"
                      placeholder={isCash ? 'e.g. Wallet' : 'e.g. CIB Visa'}
                      value={sheet.name}
                      onChange={(e) => set({ name: e.target.value })}
                      className="set-input"
                      style={{ width: 168 }}
                    />
                  </FieldRow>
                ) : (
                  <Row label="Name" value={sheet.origName} />
                )}
              </Section>

              {isCash ? (
                <Section title="Balance" footer="Set what you hold now; spending and income on this wallet adjust it from here. Empty stops tracking.">
                  <FieldRow label="Cash on hand" htmlFor="acc-cash">
                    <input id="acc-cash" type="number" inputMode="decimal" placeholder="0" value={sheet.cash} onChange={(e) => set({ cash: e.target.value })} className="set-input" />
                    <span className="set-unit">{currency}</span>
                  </FieldRow>
                </Section>
              ) : (
                <>
                  <Section title="Budget">
                    <FieldRow label="Monthly budget" sub="Your own spending target" htmlFor="acc-limit">
                      <input id="acc-limit" type="number" inputMode="decimal" placeholder="None" value={sheet.limit} onChange={(e) => set({ limit: e.target.value })} className="set-input" />
                      <span className="set-unit">{currency}</span>
                    </FieldRow>
                  </Section>
                  <Section title="Bank SMS" footer="The 4 digits your bank's texts mention (ending with 1234). Bank SMS for this card are logged to it; set the same digits in the Shortcut automation.">
                    <FieldRow label="Card last 4 digits" sub={sheet.last4 && !/^\d{4}$/.test(sheet.last4) ? 'Enter exactly 4 digits' : 'Optional'} htmlFor="acc-last4">
                      <input
                        id="acc-last4"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        autoComplete="off"
                        placeholder="1234"
                        value={sheet.last4 || ''}
                        onChange={(e) => set({ last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                        className="set-input"
                        style={{ width: 80 }}
                      />
                    </FieldRow>
                  </Section>
                  {installmentsOn && (
                    <Section title="Pre-v2 bank balance (optional)" footer="Billing cycle cutoff, due date, and credit limit are managed in Cards & billing cycles after upgrading to v2.">
                      <details open={!!sheet.anchor}>
                        <summary className="px-4 py-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                          Match bank&apos;s outstanding (v1)
                        </summary>
                        <div className="px-4 pb-3 pt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                          <div className="min-w-0">
                            <label htmlFor="acc-anchor" className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                              Bank outstanding
                            </label>
                            <input
                              id="acc-anchor"
                              type="text"
                              inputMode="decimal"
                              placeholder="e.g. -980.01"
                              value={sheet.anchor || ''}
                              onChange={(e) => set({ anchor: e.target.value, anchorDate: sheet.anchorDate || new Date().toLocaleDateString('en-CA') })}
                              className="bl-input bl-num"
                            />
                          </div>
                          <div className="min-w-0">
                            <label htmlFor="acc-anchor-date" className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                              As of
                            </label>
                            <input
                              id="acc-anchor-date"
                              type="date"
                              value={sheet.anchorDate || ''}
                              onChange={(e) => set({ anchorDate: e.target.value })}
                              className="bl-input"
                            />
                          </div>
                        </div>
                      </details>
                    </Section>
                  )}
                </>
              )}

              {!isAdd &&
                (isMain ? (
                  <p className="px-4 text-[12px] leading-snug inline-flex items-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
                    <Lock size={12} className="mt-0.5 shrink-0" />
                    This is the main account, so it can&apos;t be archived or deleted.
                  </p>
                ) : (
                  <Section footer="Delete lets you move this account's entries to another account first.">
                    <Row icon={Archive} color="#64748B" label={archived ? 'Restore account' : 'Archive account'} sub={archived ? 'Show it on Home again' : 'Hide it; entries stay'} onClick={onArchive} chevron={false} />
                    <Row icon={Trash2} color="#F43F5E" label="Delete account…" danger onClick={onDelete} chevron={false} />
                  </Section>
                ))}
            </div>

            <div className="tt-modal-footer bl-fixed-sheet-foot px-4 pt-2.5 border-t flex gap-2" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={() => setSheet(null)}
                className="flex-1 h-11 rounded-xl text-[14px] font-semibold border"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[14px] font-bold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                Save
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

