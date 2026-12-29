import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Archive, Trash2, Lock } from 'lucide-react';
import { Section, FieldRow, Segmented, Row } from './SettingsKit';
import { ordinal } from './Installments';

// Bottom sheet to add or edit one wallet/card. Nothing is saved until Save is pressed.
export default function AccountSheet({ sheet, setSheet, installmentsOn, currency, isMain, archived, onSave, onArchive, onDelete }) {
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

  const closingN = Math.round(Number(sheet?.closing));
  const closingHint = sheet?.closing ? (closingN >= 1 && closingN <= 31 ? `Cycle ends on the ${ordinal(closingN)}` : 'Use a day from 1 to 31') : 'Empty = calendar month';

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
            aria-label={isAdd ? 'Add account' : `Edit ${sheet.origName}`}
            data-testid="account-sheet"
            onSubmit={(e) => {
              e.preventDefault();
              onSave();
            }}
            className="tt-modal-sheet set-sheet relative w-full max-w-[440px] rounded-t-[26px] max-h-[90%] overflow-y-auto overflow-x-hidden no-scrollbar scroll-fade-y scroll-fade-compact"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
            style={{ paddingBottom: 'calc(20px + var(--safe-b))' }}
          >
            <div className="tt-modal-header sticky top-0 z-10 pt-2 pb-2 px-4 border-b" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div className="tt-modal-grabber mx-auto w-9 h-[5px] rounded-full mb-2" style={{ backgroundColor: 'var(--border-strong)' }} />
              <div className="grid grid-cols-[1fr_auto_1fr] items-center">
                <button type="button" onClick={() => setSheet(null)} className="justify-self-start h-9 text-[15px] font-medium" style={{ color: 'var(--accent)' }}>
                  Cancel
                </button>
                <h3 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {isAdd ? 'New account' : isCash ? 'Edit cash' : 'Edit card'}
                </h3>
                <button type="submit" className="tt-modal-primary-btn justify-self-end h-9 px-4 rounded-full text-[14px] font-semibold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}>
                  Save
                </button>
              </div>
            </div>

            <div className="tt-modal-body px-4 pt-3 space-y-5">
              {isAdd && (
                <Segmented
                  value={sheet.type}
                  onChange={(t) => set({ type: t })}
                  options={[
                    { id: 'card', label: 'Card' },
                    { id: 'cash', label: 'Cash' },
                  ]}
                />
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
                    <Section title="From the bank" footer="The credit limit only feeds Available credit; it is not your budget.">
                      <FieldRow label="Credit limit" sub="Optional" htmlFor="acc-credit">
                        <input id="acc-credit" type="number" inputMode="decimal" placeholder="None" value={sheet.credit} onChange={(e) => set({ credit: e.target.value })} className="set-input" />
                        <span className="set-unit">{currency}</span>
                      </FieldRow>
                      <FieldRow label="Statement closes" sub={closingHint} htmlFor="acc-closing">
                        <input
                          id="acc-closing"
                          type="number"
                          inputMode="numeric"
                          min="1"
                          max="31"
                          placeholder="1–31"
                          value={sheet.closing}
                          onChange={(e) => set({ closing: e.target.value })}
                          className="set-input"
                          style={{ width: 80 }}
                        />
                        <span className="set-unit">day</span>
                      </FieldRow>
                      <FieldRow label="Payment due (days after closing)" sub="Empty = 25" htmlFor="acc-due">
                        <input
                          id="acc-due"
                          type="number"
                          inputMode="numeric"
                          min="1"
                          max="60"
                          placeholder="25"
                          value={sheet.due || ''}
                          onChange={(e) => set({ due: e.target.value })}
                          className="set-input"
                          style={{ width: 80 }}
                        />
                        <span className="set-unit">days</span>
                      </FieldRow>
                      <details open={!!sheet.anchor}>
                        <summary className="px-4 py-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                          Advanced: match the bank's outstanding (optional)
                        </summary>
                      <FieldRow label="Bank outstanding" sub="From your bank app; negative = in credit" htmlFor="acc-anchor">
                        <input
                          id="acc-anchor"
                          type="text"
                          inputMode="decimal"
                          placeholder="e.g. -980.01"
                          value={sheet.anchor || ''}
                          onChange={(e) => set({ anchor: e.target.value, anchorDate: sheet.anchorDate || new Date().toLocaleDateString('en-CA') })}
                          className="set-input"
                          style={{ width: 110 }}
                        />
                      </FieldRow>
                      <FieldRow label="as of" sub="Entries after this date are added to it" htmlFor="acc-anchor-date">
                        <input
                          id="acc-anchor-date"
                          type="date"
                          value={sheet.anchorDate || ''}
                          onChange={(e) => set({ anchorDate: e.target.value })}
                          className="set-input"
                          style={{ width: 150 }}
                        />
                      </FieldRow>
                      </details>
                    </Section>
                  )}
                </>
              )}

              {!isAdd &&
                (isMain ? (
                  <p className="px-4 text-[12px] leading-snug inline-flex items-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
                    <Lock size={12} className="mt-0.5 shrink-0" />
                    This is the main account, so it can't be archived or deleted.
                  </p>
                ) : (
                  <Section footer="Delete lets you move this account's entries to another account first.">
                    <Row icon={Archive} color="#64748B" label={archived ? 'Restore account' : 'Archive account'} sub={archived ? 'Show it on Home again' : 'Hide it; entries stay'} onClick={onArchive} chevron={false} />
                    <Row icon={Trash2} color="#F43F5E" label="Delete account…" danger onClick={onDelete} chevron={false} />
                  </Section>
                ))}
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
