import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CalendarClock, CreditCard, Layers, Trash2, X, Zap } from 'lucide-react';
import { appToast as toast } from '../lib/motionConfig';
import { formatAmt } from '../lib/helpers';
import { billing, inst, mapPlanUi, store, util } from '../lib/bridge';
import { useIsRedesign } from '../lib/styles';
import RedesignSelect from './RedesignSelect';
import Priv from './Priv';

const fieldCls = 'w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none';
const fieldStyle = { borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' };
const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
};
export const ordinal = (d) => `${d}${d % 100 >= 11 && d % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[d % 10] || 'th'}`;
const monthLabel = (k) => (k ? `${util.keyShort(k)} ${k.slice(0, 4)}` : '');

function Seg({ value, onChange, options }) {
  return (
    <div className="grid gap-1 p-1 rounded-xl border" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`, backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className="py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors"
          style={{ backgroundColor: value === o.id ? 'var(--accent)' : 'transparent', color: value === o.id ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Label({ children }) {
  return <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>{children}</div>;
}

// Convert a card purchase into a plan, or edit / pay off / delete an existing one.
export function InstallmentSheet({ open, target, view, currency = 'EGP', billingCtx = null, privacyBlur = false, onClose, onOpenWallets }) {
  const isRedesign = useIsRedesign();
  // target: { tx } (a UI entry to convert) or { plan } (an existing plan)
  const existing = target?.plan || (target?.tx && (view.plans || []).find((p) => p.entryId === target.tx.id)) || null;
  const raw = target?.tx ? target.tx.raw || target.tx : existing ? mapPlanUi(existing, view).orig : null;
  const accName = existing?.account || raw?.account || '';
  const acc = (view.accounts || []).find((a) => a.name === accName);
  const closingDay = acc?.closingDay || 0;
  const today = util.todayStr();
  const nextStmt = inst.cycleKeyOf(today, closingDay);
  const purchaseKey = raw ? inst.cycleKeyOf(raw.date, closingDay) : nextStmt;
  const defStart = purchaseKey > nextStmt ? purchaseKey : nextStmt;
  const billingCard = billingCtx?.cards?.find((c) => String(c.accountName || c.name || '').toLowerCase() === String(accName).toLowerCase()) || null;

  const [f, setF] = useState(null);
  const [confirm, setConfirm] = useState('');
  useEffect(() => {
    if (!open) return;
    setConfirm('');
    if (existing) {
      setF({
        months: [3, 6, 9, 12, 18, 24, 36].includes(existing.months) ? String(existing.months) : 'custom',
        customMonths: String(existing.months),
        rateType: existing.rateType || '',
        rate: existing.rate ? String(existing.rate) : '',
        feeType: existing.feeType || '',
        fee: existing.fee ? String(existing.fee) : '',
        start: existing.start,
        monthly: existing.monthly ? String(existing.monthly) : '',
        label: existing.label || '',
        settleFee: String(inst.settleFeePct(existing)),
        payDay: String(inst.planPayDay(existing, closingDay)),
      });
    } else {
      const eppDefStart = billingCard
        ? billing.addMonthsKey(purchaseKey, billingCard.eppFirstInstallmentOffsetMonths ?? 1)
        : defStart;
      const initPayDay = inst.planPayDay(null, closingDay);
      const initCheck = raw?.date ? inst.validateFirstBillDate(eppDefStart, closingDay, initPayDay, raw.date) : { ok: true };
      const initStart = initCheck.ok ? eppDefStart : initCheck.suggestedStart;
      setF({ months: '12', customMonths: '', rateType: '', rate: '', feeType: '', fee: '', start: initStart, monthly: '', label: (raw && (raw.seller || raw.description)) || '', settleFee: String(billingCard?.eppEarlySettlementFeePercent ?? inst.DEFAULT_SETTLE_FEE), payDay: String(initPayDay) });
    }
  }, [open, existing?.id, raw?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const principal = existing ? existing.principal : raw ? raw.amount : 0;
  const months = f ? (f.months === 'custom' ? Math.round(num(f.customMonths)) : Number(f.months)) : 12;
  const draft = f && {
    principal,
    months,
    rateType: f.rateType,
    rate: num(f.rate),
    feeType: f.feeType,
    fee: num(f.fee),
    monthly: num(f.monthly),
    start: f.start,
    settleFee: String(f.settleFee).trim() === '' ? inst.DEFAULT_SETTLE_FEE : num(f.settleFee),
    payDay: Math.min(31, Math.max(1, Math.round(num(f.payDay)) || inst.planPayDay(null, closingDay))),
  };
  const math = useMemo(() => (draft ? inst.planMath(draft) : null), [JSON.stringify(draft)]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstBillCheck = useMemo(
    () => (f?.start && draft ? inst.validateFirstBillDate(f.start, closingDay, draft.payDay, raw?.date) : { ok: true }),
    [f?.start, closingDay, draft?.payDay, raw?.date]
  );
  const status = existing ? mapPlanUi(existing, view).st : null;
  const eppCheck = useMemo(() => {
    if (!billingCard || !draft || !billing.isValidStatementKey(purchaseKey)) return null;
    try {
      return billing.validateEppConversion({
        card: billingCard,
        amountPiasters: billing.toPiasters(principal),
        months,
        enrollmentStatementKey: purchaseKey,
        statementMetaMap: billingCtx?.statements || null,
      });
    } catch {
      return null;
    }
  }, [billingCard, principal, months, purchaseKey, billingCtx?.statements, JSON.stringify(draft)]);
  const settlePreview = useMemo(() => {
    if (!status || status.closed || !draft) return null;
    try {
      return billing.computeEarlySettlement({
        remainingPrincipalPiasters: billing.toPiasters(status.remaining),
        feePercent: inst.settleFeePct({ settleFee: draft.settleFee }),
        card: billingCard || undefined,
      });
    } catch {
      return null;
    }
  }, [status?.remaining, status?.closed, draft?.settleFee, billingCard]);
  // the settlement fee as typed in the sheet (applies to the payoff even before "Save plan")
  const payoffFee = status && !status.closed ? Math.round(status.remaining * inst.settleFeePct({ settleFee: draft && draft.settleFee })) / 100 : 0;
  const startOpts = [0, 1, 2].map((n) => inst.addMonths(defStart, n));
  if (f && f.start && !startOpts.includes(f.start)) startOpts.unshift(f.start);
  if (!firstBillCheck.ok && firstBillCheck.suggestedStart && !startOpts.includes(firstBillCheck.suggestedStart)) {
    startOpts.push(firstBillCheck.suggestedStart);
    startOpts.sort();
  }
  const endKey = f && months >= 2 ? inst.addMonths(f.start, months - 1) : '';

  const runMut = (fn, label) => (billingCtx?.runWithLockGuard ? billingCtx.runWithLockGuard(fn, label) : { ok: true, result: fn() });

  const save = () => {
    if (!math || !math.ok) return toast.error(math?.error || 'Check the plan');
    if (!firstBillCheck.ok) {
      return toast.error(`First installment (${util.dateLong(firstBillCheck.firstDate)}) falls before purchase date (${util.dateLong(firstBillCheck.purchaseDate)}).`);
    }
    try {
      const res = runMut(() => store.saveInstallment({
        ...(existing || {}),
        ...draft,
        id: existing?.id,
        entryId: existing ? existing.entryId : raw.id,
        account: accName,
        label: f.label || (raw && (raw.seller || raw.description)) || 'Installment plan',
      }), existing ? 'update this installment plan' : 'convert purchase to EPP');
      if (!res.ok) return;
      util.haptic(12);
      toast.success(existing ? 'Plan updated' : `Converted to ${months} × ${formatAmt(math.monthly)} ${currency}`);
      onClose();
    } catch (e) {
      toast.error(e.message || 'Could not save the plan');
    }
  };
  const payoff = () => {
    if (confirm !== 'payoff') { setConfirm('payoff'); return; }
    try {
      const res = runMut(() => store.payoffInstallment(existing.id, { settleFee: draft.settleFee }), 'pay off this installment plan');
      if (!res.ok) return;
      const r = res.result;
      toast.success(`Paid off: ${formatAmt(r.principal)}${r.fee ? ` + ${formatAmt(r.fee)} settlement fee` : ''} ${currency} logged today`);
      onClose();
    } catch (e) {
      toast.error(e.message || 'Could not pay off plan');
    }
  };
  const del = () => {
    if (confirm !== 'delete') { setConfirm('delete'); return; }
    try {
      const res = runMut(() => store.deleteInstallment(existing.id), 'delete this installment plan');
      if (!res.ok) return;
      toast('Plan deleted · the purchase counts in full again');
      onClose();
    } catch (e) {
      toast.error(e.message || 'Could not delete plan');
    }
  };

  // credit check (a warning, never a block): only when the card has a credit limit. The purchase already sits in the
  // open statement (or in a plan's held principal), so converting does not change what is left: warn when it is over.
  const hasLimit = Boolean(acc) && Number(acc.creditLimit) > 0;
  let creditLeft = null;
  if (hasLimit && !existing) {
    const bSum = billingCard ? billingCtx?.byCardId?.[billingCard.id] : null;
    if (bSum && bSum.availableCredit !== null && bSum.availableCredit !== undefined) {
      creditLeft = billing.fromPiasters(bSum.availableCredit);
    } else {
      const all = [];
      for (const k of view.months || []) for (const e of view.by[k].entries) all.push(e);
      creditLeft = inst.cardCredit(acc, all, view.plans || [], today).available;
    }
  }

  const row = (k, v, strong) => (
    <div className="flex items-center justify-between text-[12px] py-0.5">
      <span style={{ color: 'var(--text-secondary)' }}>{k}</span>
      <span className={`tabular-nums ${strong ? 'font-bold text-[13px]' : 'font-semibold'}`} style={{ color: 'var(--text-primary)' }}>{v}</span>
    </div>
  );

  return (
    <AnimatePresence>
      {open && f && (
        <div className="tt-modal-overlay fixed inset-0 z-[60] flex flex-col justify-end items-center">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-label="Installment plan"
            initial={{ y: '105%' }}
            animate={{ y: 0 }}
            exit={{ y: '105%' }}
            transition={{ duration: 0.34, ease: [0.32, 0.72, 0, 1] }}
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[480px] rounded-t-[30px] border-t shadow-2xl"
            style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
          >
            <div className="tt-modal-header bl-fixed-sheet-head px-4 pt-3 pb-2.5 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sheet)' }}>
              <div className="min-w-0">
                <h3 className="font-display text-[15px] font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                  {existing ? 'Installment plan' : 'Convert to installments'}
                </h3>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  <Priv on={privacyBlur}>{`${formatAmt(principal)} ${currency}`}</Priv> · {accName}{raw ? ` · ${util.dateLong(raw.date)}` : ''}
                </div>
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-full" style={{ backgroundColor: 'var(--bg-pill)' }}>
                <X size={15} />
              </button>
            </div>

            <div className="tt-modal-body bl-fixed-sheet-body scroll-fade-y scroll-fade-compact px-4 py-3 space-y-3.5">
              {status && (
                <div className="p-3 rounded-2xl border text-[12px]" style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--text-primary)' }}>
                  {status.closed
                    ? `Paid off on ${util.dateLong(existing.closed)} after ${status.paid} of ${status.months}.`
                    : <>{status.paid} of {status.months} paid · <Priv on={privacyBlur}>{`${formatAmt(status.remaining)} ${currency}`}</Priv> principal left</>}
                  {status.closed && status.settleFee > 0 ? <> Settlement fee <Priv on={privacyBlur}>{`${formatAmt(status.settleFee)} ${currency}`}</Priv>.</> : ''}
                  {settlePreview && (
                    <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Early settlement preview: <Priv on={privacyBlur}>{billing.formatPiasters(settlePreview.remainingPrincipalPiasters, currency)}</Priv> + <Priv on={privacyBlur}>{billing.formatPiasters(settlePreview.feePiasters, currency)}</Priv> ({settlePreview.feePercent}% fee) = <b><Priv on={privacyBlur}>{billing.formatPiasters(settlePreview.totalSettlementPiasters, currency)}</Priv></b>
                    </div>
                  )}
                </div>
              )}

              {!existing && eppCheck && (
                <div className="space-y-1.5" data-testid="epp-validation-box">
                  {eppCheck.firstSliceStatementKey && (
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      First installment slice posts in statement <b>{eppCheck.firstSliceStatementKey}</b> ({purchaseKey} + {billingCard?.eppFirstInstallmentOffsetMonths ?? 1} cycle).
                    </div>
                  )}
                  {eppCheck.warnings.map((w) => (
                    <div key={w} className="p-2.5 rounded-xl border text-[11.5px]" style={{ borderColor: 'var(--warning)', color: 'var(--warning)', backgroundColor: 'rgba(245, 158, 11, 0.1)' }}>
                      {w}
                    </div>
                  ))}
                  {eppCheck.errors.map((err) => (
                    <div key={err} className="p-2.5 rounded-xl border text-[11.5px]" style={{ borderColor: 'var(--negative)', color: 'var(--negative)', backgroundColor: 'rgba(244, 63, 94, 0.1)' }}>
                      {err}
                    </div>
                  ))}
                </div>
              )}

              {creditLeft !== null && creditLeft < 0 && (
                <div data-testid="credit-warning" role="alert" className="p-3 rounded-2xl border text-[12px]" style={{ borderColor: 'var(--negative)', color: 'var(--negative)', backgroundColor: 'transparent' }}>
                  This purchase takes {accName} over its credit limit by {formatAmt(-creditLeft)} {currency}. You can still convert it.
                </div>
              )}
              {!existing && acc && !hasLimit && (
                <div data-testid="credit-limit-hint" className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  No credit limit set for {accName}, so available credit is not checked.{' '}
                  {onOpenWallets ? (
                    <button type="button" onClick={onOpenWallets} className="font-semibold underline" style={{ color: 'var(--accent)' }}>Set it in Wallets &amp; cards</button>
                  ) : 'Set it in Settings › Wallets & cards.'}
                </div>
              )}

              <div>
                <Label>Label</Label>
                <input value={f.label} maxLength={60} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Seller" className={fieldCls} style={fieldStyle} />
              </div>

              <div>
                <Label>Months</Label>
                <div className="flex flex-wrap gap-1.5">
                  {[...inst.TERMS.map(String), 'custom'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={f.months === m}
                      onClick={() => setF({ ...f, months: m })}
                      className="px-3 py-1.5 rounded-full text-[12px] font-bold border"
                      style={{
                        backgroundColor: f.months === m ? 'var(--accent)' : 'var(--bg-pill)',
                        color: f.months === m ? 'var(--accent-fg)' : 'var(--text-primary)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {m === 'custom' ? 'Custom' : m}
                    </button>
                  ))}
                </div>
                {f.months === 'custom' && (
                  <input inputMode="numeric" value={f.customMonths} onChange={(e) => setF({ ...f, customMonths: e.target.value })} placeholder="Number of months" className={`${fieldCls} mt-2`} style={fieldStyle} />
                )}
              </div>

              <div>
                <Label>Interest</Label>
                <Seg value={f.rateType} onChange={(v) => setF({ ...f, rateType: v })} options={[{ id: '', label: '0%' }, { id: 'flat', label: 'Flat monthly' }, { id: 'annual', label: 'Annual (reducing)' }]} />
                {f.rateType && (
                  <div className="flex items-center gap-2 mt-2">
                    <input inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} placeholder={f.rateType === 'flat' ? 'e.g. 1.5' : 'e.g. 24'} className={fieldCls} style={fieldStyle} aria-label="Rate" />
                    <span className="text-[12px] shrink-0" style={{ color: 'var(--text-muted)' }}>{f.rateType === 'flat' ? '% a month' : '% a year'}</span>
                  </div>
                )}
              </div>

              <div>
                <Label>One-time admin fee</Label>
                <div className="flex items-center gap-2">
                  <input inputMode="decimal" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} placeholder="0" className={fieldCls} style={fieldStyle} aria-label="Admin fee" />
                  <div className="w-[120px] shrink-0">
                    <Seg value={f.feeType} onChange={(v) => setF({ ...f, feeType: v })} options={[{ id: '', label: currency }, { id: 'pct', label: '%' }]} />
                  </div>
                </div>
              </div>

              <div>
                <Label>Early settlement fee</Label>
                <div className="flex items-center gap-2">
                  <input inputMode="decimal" value={f.settleFee} onChange={(e) => setF({ ...f, settleFee: e.target.value })} placeholder="5" className={fieldCls} style={fieldStyle} aria-label="Early settlement fee percent" />
                  <span className="text-[12px] shrink-0" style={{ color: 'var(--text-muted)' }}>% of what&rsquo;s left</span>
                </div>
                <div className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>Charged if you pay the plan off early (CIB: 5%, may vary by campaign). 0 = none.</div>
              </div>

              <div>
                <Label>First installment</Label>
                {isRedesign ? (
                  <RedesignSelect
                    value={f.start}
                    onChange={(e) => setF({ ...f, start: e.target.value })}
                    ariaLabel="First installment month"
                    options={startOpts.map((k, i) => ({
                      value: k,
                      label: `${monthLabel(k)}${k === defStart && i <= 1 ? ' · next statement' : ''}`,
                    }))}
                  />
                ) : (
                  <select value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className={fieldCls} style={fieldStyle}>
                    {startOpts.map((k, i) => (
                      <option key={k} value={k} style={{ color: '#000' }}>
                        {monthLabel(k)}{k === defStart && i <= 1 ? ' · next statement' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <Label>Payment day</Label>
                {isRedesign ? (
                  <RedesignSelect
                    value={f.payDay}
                    onChange={(e) => setF({ ...f, payDay: e.target.value })}
                    ariaLabel="Payment day of the month"
                    options={Array.from({ length: 31 }, (_, i) => i + 1).map((d) => ({
                      value: String(d),
                      label: `${ordinal(d)} of the month${d === (closingDay || 1) ? (closingDay ? ' · closing day' : ' · default') : ''}`,
                    }))}
                  />
                ) : (
                  <select value={f.payDay} onChange={(e) => setF({ ...f, payDay: e.target.value })} className={fieldCls} style={fieldStyle} aria-label="Payment day of the month">
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={String(d)} style={{ color: '#000' }}>
                        {ordinal(d)} of the month{d === (closingDay || 1) ? (closingDay ? ' · closing day' : ' · default') : ''}
                      </option>
                    ))}
                  </select>
                )}
                <div className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Each installment is logged on this day{f.start ? ` · first on ${util.dateLong(inst.billDate(f.start, closingDay, draft.payDay))}` : ''}.
                </div>
                {!firstBillCheck.ok && (
                  <div
                    data-testid="inst-payday-warning"
                    className="mt-2 p-2.5 rounded-xl border text-[11px] leading-snug space-y-1.5"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--negative) 10%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--negative) 38%, transparent)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div>
                      First installment (<strong>{util.dateLong(firstBillCheck.firstDate)}</strong>) falls before the purchase date (<strong>{util.dateLong(firstBillCheck.purchaseDate)}</strong>).
                    </div>
                    <button
                      type="button"
                      data-testid="btn-clamp-inst-start"
                      onClick={() => setF({ ...f, start: firstBillCheck.suggestedStart })}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      Move first installment to {monthLabel(firstBillCheck.suggestedStart)} ({util.dateLong(firstBillCheck.suggestedDate)})
                    </button>
                  </div>
                )}
              </div>

              <div>
                <Label>Bank&rsquo;s monthly amount (optional)</Label>
                <input inputMode="decimal" value={f.monthly} onChange={(e) => setF({ ...f, monthly: e.target.value })} placeholder={math && math.ok ? `Worked out: ${formatAmt(math.monthly)}` : 'As on the bank statement'} className={fieldCls} style={fieldStyle} />
                <div className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>Type the bank&rsquo;s figure and the interest is worked out from it.</div>
              </div>

              <div className="p-3 rounded-2xl border" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}>
                {math && math.ok ? (
                  <>
                    {row('Monthly', <Priv on={privacyBlur}>{`${formatAmt(math.monthly)} ${currency}`}</Priv>, true)}
                    {row(`${math.months} months`, `${monthLabel(f.start)} – ${monthLabel(endKey)}`)}
                    {row('Interest', <Priv on={privacyBlur}>{`${formatAmt(math.interest)} ${currency}`}</Priv>)}
                    {row('Admin fee', <Priv on={privacyBlur}>{`${formatAmt(math.fee)} ${currency}`}</Priv>)}
                    <div className="border-t my-1.5" style={{ borderColor: 'var(--border-subtle)' }} />
                    {row('Cost of the plan', <Priv on={privacyBlur}>{`${formatAmt(math.cost)} ${currency}`}</Priv>, true)}
                    {row('Total you pay', <Priv on={privacyBlur}>{`${formatAmt(math.totalCost)} ${currency}`}</Priv>)}
                  </>
                ) : (
                  <div className="text-[12px]" style={{ color: 'var(--negative)' }}>{math?.error || 'Fill in the plan'}</div>
                )}
              </div>

              {existing && (
                <div className="grid grid-cols-2 gap-2">
                  {!status?.done ? (
                    <button type="button" onClick={payoff} className="py-2.5 rounded-xl text-[12px] font-bold border inline-flex items-center justify-center gap-1" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
                      <Zap size={13} />
                      {confirm === 'payoff' ? `Pay ${formatAmt(status.remaining)}${payoffFee ? ` + ${formatAmt(payoffFee)} fee` : ''} now?` : 'Early payoff'}
                    </button>
                  ) : <span />}
                  <button type="button" onClick={del} className="py-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center gap-1 text-white" style={{ backgroundColor: confirm === 'delete' ? '#DC2626' : '#F43F5E' }}>
                    <Trash2 size={13} />
                    {confirm === 'delete' ? 'Delete plan?' : 'Delete plan'}
                  </button>
                </div>
              )}
              {existing && confirm === 'delete' && (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Removes the plan and its installment entries; the purchase counts in full again.</div>
              )}
            </div>

            <div
              className="bl-fixed-sheet-foot tt-modal-footer px-4 pt-2.5 border-t flex items-center gap-2"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sheet)' }}
            >
              {!(existing && existing.closed) ? (
                <button type="button" onClick={save} disabled={!math || !math.ok || !firstBillCheck.ok} className="tt-modal-primary-btn w-full py-3 rounded-2xl text-[14px] font-bold disabled:opacity-50" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}>
                  {existing ? 'Save plan' : 'Convert to installments'}
                </button>
              ) : (
                <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl text-[14px] font-bold border" style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}>
                  Close
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

// Running plans (and recently finished ones, collapsed under a count).
export function PlansCard({ view, currency = 'EGP', privacyBlur = false, account = 'all', onOpen, title = 'Installment plans' }) {
  const plans = (view.plans || [])
    .filter((p) => account === 'all' || p.account === account)
    .map((p) => mapPlanUi(p, view));
  const active = plans.filter((p) => !p.st.done);
  const finished = plans.length - active.length;
  if (!plans.length) return null;
  return (
    <div className="surface-card p-3.5" data-testid="plans-card">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="font-display text-[14px] font-bold inline-flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
          <Layers size={15} /> {title}
        </h3>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <Priv on={privacyBlur} mask="•">{active.length}</Priv> active{finished ? <> · <Priv on={privacyBlur} mask="•">{finished}</Priv> done</> : ''}
        </span>
      </div>
      <div className="space-y-2">
        {(active.length ? active : plans).map((p) => {
          const pct = Math.round((p.st.paid / Math.max(1, p.st.months)) * 100);
          return (
            <button key={p.id} type="button" onClick={() => onOpen?.(p)} className="w-full p-2.5 rounded-xl border text-left" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="font-bold truncate" style={{ color: 'var(--text-primary)' }}>{p.label || 'Installment plan'}</span>
                <span className="font-bold tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>
                  <Priv on={privacyBlur}>{`${formatAmt(p.st.monthly)} ${currency}`}</Priv><span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>/mo</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                <span>{p.st.closed ? 'Paid off' : `${p.st.paid}/${p.st.months} paid`} · ends {monthLabel(p.st.closed ? p.closed.slice(0, 7) : p.st.endKey)}</span>
                <span className="tabular-nums"><Priv on={privacyBlur}>{`${formatAmt(p.st.remaining)} left`}</Priv></span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden mt-1.5" style={{ backgroundColor: 'var(--bg-pill)' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.max(3, pct)}%`, backgroundColor: 'var(--accent)' }} />
              </div>
              {p.st.math && p.st.math.cost > 0 && (
                <div className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  <Priv on={privacyBlur}>{`Interest + fees ${formatAmt(p.st.math.cost)} ${currency}`}</Priv>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// "Settle this statement" for one card.
export function StatementCard({ view, account, currency = 'EGP', privacyBlur = false }) {
  if (!account || account.type === 'cash') return null;
  const bv = store.billingView();
  const bSum = bv && bv.active ? bv.byAccountName[String(account.name || '').toLowerCase()] : null;
  const all = [];
  for (const k of view.months || []) for (const e of view.by[k].entries) all.push(e);
  const v1 = inst.cardCredit(account, all, view.plans || [], util.todayStr());
  const curStmt = bSum?.currentStatement || null;
  const closedUnpaidStmt = bSum?.closedStatements?.find((cs) => cs.totalDue - cs.paidAmount > 0) || null;
  const s = bSum && curStmt
    ? (() => {
        const nom = closedUnpaidStmt?.dueDate || curStmt.dueDate || '';
        const eff = closedUnpaidStmt?.effectivePayByDate || closedUnpaidStmt?.dueDate || curStmt.effectivePayByDate || curStmt.dueDate || '';
        return {
          from: curStmt.periodStart,
          to: curStmt.periodEnd,
          dueDate: nom || eff,
          nominalDueDate: nom || eff,
          effectivePayByDate: eff || nom,
          datesDiffer: Boolean(nom && eff && nom !== eff),
          purchases: billing.fromPiasters(curStmt.purchases + (curStmt.cashAdvances || 0)),
          installments: billing.fromPiasters(curStmt.installments),
          fees: billing.fromPiasters((curStmt.fees || 0) + (curStmt.interest || 0)),
          refunds: billing.fromPiasters(curStmt.refunds),
          payments: billing.fromPiasters(curStmt.paidAmount),
          carried: 0,
          total: billing.fromPiasters(bSum.currentCycleNet),
          prevDue: closedUnpaidStmt ? billing.fromPiasters(Math.max(0, closedUnpaidStmt.totalDue - closedUnpaidStmt.paidAmount)) : 0,
          prevPaid: closedUnpaidStmt ? billing.fromPiasters(closedUnpaidStmt.paidAmount) : 0,
          prevCharges: closedUnpaidStmt ? billing.fromPiasters(closedUnpaidStmt.totalDue) : 0,
          prevRefunds: 0,
          prevTo: closedUnpaidStmt ? closedUnpaidStmt.periodEnd : '',
          pending: 0,
        };
      })()
    : { ...v1.statement, nominalDueDate: v1.statement.dueDate, effectivePayByDate: v1.statement.dueDate, datesDiffer: false };
  const balance = bSum ? billing.fromPiasters(bSum.totalOwed) : v1.balance;
  const held = bSum ? billing.fromPiasters(bSum.remainingEppBalance) : v1.held;
  const avail = bSum
    ? (bSum.availableCredit !== null && bSum.availableCredit !== undefined ? billing.fromPiasters(bSum.availableCredit) : null)
    : v1.available;
  const due = bSum ? billing.fromPiasters(bSum.closedUnpaidTotal) : v1.due;
  const overdue = bSum ? (bSum.reminders || []).some((r) => r.kind === 'paymentOverdue') : v1.overdue;
  const toPay = Math.max(0, balance);
  const line = (k, v) => (
    <div className="flex items-center justify-between text-[11px]">
      <span style={{ color: 'var(--text-secondary)' }}>{k}</span>
      <span className="tabular-nums font-semibold" style={{ color: 'var(--text-primary)' }}><Priv on={privacyBlur}>{v}</Priv></span>
    </div>
  );
  return (
    <div className="surface-card p-3.5" data-testid="statement-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wide inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
            <CreditCard size={11} /> {due > 0 ? 'Settle this statement' : 'Card balance to pay'}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {util.dateLong(s.from)} – {util.dateLong(s.to)}{(bSum?.card?.cutoffDay || account.closingDay) ? ` · closes on the ${ordinal(bSum?.card?.cutoffDay || account.closingDay)}` : ' · calendar month'}
          </div>
          {due > 0 && toPay > due && (
            <div className="text-[10px] mt-0.5 font-semibold" style={{ color: overdue ? 'var(--negative)' : 'var(--accent)' }}>
              Statement due: <Priv on={privacyBlur}>{`${formatAmt(due)} ${currency}`}</Priv> · Due {util.dateLong(s.nominalDueDate || s.dueDate)}
              {s.datesDiffer ? <> · <span style={{ color: 'var(--bl-warn, var(--accent))' }}>Pay by {util.dateLong(s.effectivePayByDate)}</span></> : null}
            </div>
          )}
        </div>
        <div className="text-[20px] font-bold tabular-nums whitespace-nowrap shrink-0" data-testid="to-pay" style={{ color: overdue ? 'var(--negative)' : 'var(--text-primary)' }}>
          <Priv on={privacyBlur}>{formatAmt(toPay)}</Priv> <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>{currency}</span>
        </div>
      </div>
      {(s.prevDue > 0 || s.prevPaid > 0) && (
        <div className="mt-2 pb-2 border-b flex items-start justify-between gap-2 text-[11px]" data-testid="last-statement" style={{ borderColor: 'var(--border-subtle)' }}>
          <span style={{ color: 'var(--text-secondary)' }}>
            Last statement (closed {util.dateLong(s.prevTo)}) <Priv on={privacyBlur}>{formatAmt(s.prevCharges - s.prevRefunds)}</Priv>, paid <Priv on={privacyBlur}>{formatAmt(s.prevPaid)}</Priv>, due {util.dateLong(s.nominalDueDate || s.dueDate)}{s.datesDiffer ? ` · pay by ${util.dateLong(s.effectivePayByDate)}` : ''}
          </span>
          <span className="tabular-nums font-semibold whitespace-nowrap" style={{ color: due > 0 ? (overdue ? 'var(--negative)' : 'var(--text-primary)') : 'var(--positive)' }}>
            {due > 0 ? <Priv on={privacyBlur}>{formatAmt(due)}</Priv> : 'settled'}
          </span>
        </div>
      )}
      <div className="mt-2 space-y-0.5">
        {line('Card purchases', formatAmt(s.purchases))}
        {(s.installments > 0 || (view.plans || []).length > 0) && line('Installments due', formatAmt(s.installments))}
        {s.fees > 0 && line('Fees', formatAmt(s.fees))}
        {s.refunds > 0 && line('Refunds', `−${formatAmt(s.refunds)}`)}
        {s.payments > 0 && line('Payments', `−${formatAmt(s.payments)}`)}
        {s.carried > 0 && line('Credit from last statement', `−${formatAmt(s.carried)}`)}
        <div className="flex items-center justify-between text-[11px] pt-0.5">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>This cycle so far</span>
          <span className="tabular-nums font-semibold" style={{ color: s.total < 0 ? 'var(--positive)' : 'var(--text-primary)' }}><Priv on={privacyBlur}>{`${s.total < 0 ? '−' : ''}${formatAmt(Math.abs(s.total))}`}</Priv></span>
        </div>
      </div>
      {avail !== null && (
        <div className="mt-2 pt-2 border-t" data-testid="available-credit" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Available credit</span>
            <span className="font-bold tabular-nums" style={{ color: avail < 0 ? 'var(--negative)' : 'var(--text-primary)' }}>
              <Priv on={privacyBlur}>{`${formatAmt(avail)} ${currency}`}</Priv>
            </span>
          </div>
          <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Credit limit <Priv on={privacyBlur}>{formatAmt(bSum?.card?.creditLimit ? billing.fromPiasters(bSum.card.creditLimit) : account.creditLimit)}</Priv>
            {balance < 0
              ? <> + credit <Priv on={privacyBlur}>{formatAmt(-balance)}</Priv></>
              : <> − balance <Priv on={privacyBlur}>{formatAmt(balance)}</Priv></>}
            {held > 0 ? <> − plans left <Priv on={privacyBlur}>{formatAmt(held)}</Priv></> : null}
          </div>
        </div>
      )}
      {balance <= 0 && (
        <div className="text-[10px] mt-1.5" style={{ color: 'var(--positive)' }}>
          Nothing to pay{balance < 0 ? <> · the card is in credit by <Priv on={privacyBlur}>{`${formatAmt(-balance)} ${currency}`}</Priv></> : null}
        </div>
      )}
      {s.pending > 0 && (
        <div className="text-[10px] mt-1.5 inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
          <CalendarClock size={10} /> Includes <Priv on={privacyBlur}>{formatAmt(s.pending)}</Priv> not logged yet (billed at the close)
        </div>
      )}
    </div>
  );
}
