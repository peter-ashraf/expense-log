import React, { useMemo, useState } from 'react';
import { Plus, Trash2, AlertTriangle, CheckCircle2, CreditCard, Calendar } from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store } from '../../lib/bridge';
import { PageHeader, Section, Row, FieldRow, Toggle, Segmented, Block } from '../SettingsKit';
import Priv from '../Priv';

export function BillingCardsPage({ billingCtx, currency = 'EGP', isReadOnly = false }) {
  const { cards, statements, fmtMoney } = billingCtx;
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [ovStmtKey, setOvStmtKey] = useState(billing.cairoTodayStr().slice(0, 7));
  const [ovPayBy, setOvPayBy] = useState('');

  const startEdit = (card = null) => {
    const base = card || billing.DEFAULT_CARD_CONFIG;
    setEditingId(card ? card.id : 'new');
    setDraft({
      id: card ? card.id : '',
      name: card ? card.name : '',
      accountName: card ? card.accountName : '',
      cutoffDay: String(base.cutoffDay ?? 8),
      dueDay: String(base.dueDay ?? 5),
      dueMonthOffset: String(base.dueMonthOffset ?? 1),
      creditLimit: base.creditLimit ? String(billing.fromPiasters(base.creditLimit)) : '',
      deductUnpostedEppFromLimit: base.deductUnpostedEppFromLimit !== false,
      minPaymentPercent: String(base.minPaymentPercent ?? 5),
      cashAdvanceMinMode: base.cashAdvanceMinMode || 'percent',
      paymentAllocationOrder: base.paymentAllocationOrder || 'cashAdvanceFirst',
      monthlyInterestRate: String(base.monthlyInterestRate ?? 3.99),
      cashAdvanceFeePercent: String(base.cashAdvanceFeePercent ?? 4),
      cashAdvanceFeeMin: String(billing.fromPiasters(base.cashAdvanceFeeMin ?? 4000)),
      eppMinAmount: String(billing.fromPiasters(base.eppMinAmount ?? 50000)),
      eppMinMonths: String(base.eppMinMonths ?? 3),
      eppMaxMonths: String(base.eppMaxMonths ?? 60),
      eppFirstInstallmentOffsetMonths: String(base.eppFirstInstallmentOffsetMonths ?? 1),
      eppEarlySettlementFeePercent: String(base.eppEarlySettlementFeePercent ?? 5),
    });
  };

  const handleSaveCard = () => {
    if (!draft || isReadOnly) return;
    try {
      const nm = draft.name.trim();
      if (!nm) return toast.error('Card name is required.');
      const payload = {
        ...(draft.id ? { id: draft.id } : {}),
        name: nm,
        accountName: draft.accountName.trim() || nm,
        cutoffDay: Number(draft.cutoffDay),
        dueDay: Number(draft.dueDay),
        dueMonthOffset: Number(draft.dueMonthOffset),
        creditLimit: draft.creditLimit.trim() === '' ? null : billing.toPiasters(draft.creditLimit),
        deductUnpostedEppFromLimit: Boolean(draft.deductUnpostedEppFromLimit),
        minPaymentPercent: Number(draft.minPaymentPercent),
        cashAdvanceMinMode: draft.cashAdvanceMinMode,
        paymentAllocationOrder: draft.paymentAllocationOrder,
        monthlyInterestRate: Number(draft.monthlyInterestRate),
        cashAdvanceFeePercent: Number(draft.cashAdvanceFeePercent),
        cashAdvanceFeeMin: billing.toPiasters(draft.cashAdvanceFeeMin),
        eppMinAmount: billing.toPiasters(draft.eppMinAmount),
        eppMinMonths: Number(draft.eppMinMonths),
        eppMaxMonths: Number(draft.eppMaxMonths),
        eppFirstInstallmentOffsetMonths: Number(draft.eppFirstInstallmentOffsetMonths),
        eppEarlySettlementFeePercent: Number(draft.eppEarlySettlementFeePercent),
      };
      store.saveBillingCard(payload);
      toast.success(draft.id ? 'Card billing rules updated' : 'Billing card added');
      setEditingId(null);
      setDraft(null);
    } catch (e) {
      toast.error(e.message || 'Could not save card config');
    }
  };

  const handleSaveEffectiveDate = () => {
    if (!draft?.id || !billing.isValidStatementKey(ovStmtKey) || !billing.isValidIsoDate(ovPayBy)) {
      toast.error('Enter a valid statement key (YYYY-MM) and effective pay-by date.');
      return;
    }
    try {
      store.saveStatementMeta(draft.id, ovStmtKey, { effectivePayByDate: ovPayBy });
      toast.success(`Saved pay-by date for ${ovStmtKey}`);
      setOvPayBy('');
    } catch (e) {
      toast.error(e.message || 'Could not save pay-by date');
    }
  };

  if (editingId && draft) {
    const existingOverrides = draft.id
      ? Object.values(statements || {}).filter((s) => s.cardId === draft.id && s.effectivePayByDate)
      : [];
    return (
      <div className="space-y-4">
        <PageHeader
          title={draft.id ? `Edit ${draft.name}` : 'New billing card'}
          subtitle="Cycle dates, interest, allocation & EPP defaults"
        />
        <Section title="Identity & Limit">
          <FieldRow label="Card name">
            <input className="set-input" style={{ width: 150 }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Platinum Card" />
          </FieldRow>
          <FieldRow label="Account name">
            <input className="set-input" style={{ width: 150 }} value={draft.accountName} onChange={(e) => setDraft({ ...draft, accountName: e.target.value })} placeholder="Matches wallet" />
          </FieldRow>
          <FieldRow label="Credit limit" sub="Optional">
            <input className="set-input" inputMode="decimal" value={draft.creditLimit} onChange={(e) => setDraft({ ...draft, creditLimit: e.target.value })} placeholder="None" />
            <span className="set-unit">{currency}</span>
          </FieldRow>
          <Row
            label="Deduct unposted EPP"
            sub="Subtract remaining installment principal from available credit"
            right={
              <Toggle
                label="Deduct unposted EPP from limit"
                checked={draft.deductUnpostedEppFromLimit}
                onChange={() => setDraft({ ...draft, deductUnpostedEppFromLimit: !draft.deductUnpostedEppFromLimit })}
              />
            }
          />
        </Section>

        <Section title="Statement Cycle">
          <FieldRow label="Cutoff day" sub="1–31">
            <input className="set-input" type="number" min="1" max="31" value={draft.cutoffDay} onChange={(e) => setDraft({ ...draft, cutoffDay: e.target.value })} style={{ width: 72 }} />
          </FieldRow>
          <FieldRow label="Due day" sub="1–31">
            <input className="set-input" type="number" min="1" max="31" value={draft.dueDay} onChange={(e) => setDraft({ ...draft, dueDay: e.target.value })} style={{ width: 72 }} />
          </FieldRow>
          <FieldRow label="Due month offset" sub="Months after close (default 1)">
            <input className="set-input" type="number" min="0" max="2" value={draft.dueMonthOffset} onChange={(e) => setDraft({ ...draft, dueMonthOffset: e.target.value })} style={{ width: 72 }} />
          </FieldRow>
        </Section>

        <Section title="Interest & Payments" footer="cashAdvanceFirst is flagged as assumed / unverified in the Payment Simulator.">
          <FieldRow label="Minimum payment %">
            <input className="set-input" inputMode="decimal" value={draft.minPaymentPercent} onChange={(e) => setDraft({ ...draft, minPaymentPercent: e.target.value })} style={{ width: 72 }} />
            <span className="set-unit">%</span>
          </FieldRow>
          <FieldRow label="Monthly interest %">
            <input className="set-input" inputMode="decimal" value={draft.monthlyInterestRate} onChange={(e) => setDraft({ ...draft, monthlyInterestRate: e.target.value })} style={{ width: 72 }} />
            <span className="set-unit">%</span>
          </FieldRow>
          <Block>
            <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Cash-advance min due mode</div>
            <Segmented
              value={draft.cashAdvanceMinMode}
              onChange={(v) => setDraft({ ...draft, cashAdvanceMinMode: v })}
              options={[
                { id: 'percent', label: 'Percent (CIB default)' },
                { id: 'full', label: 'Full balance' },
              ]}
            />
          </Block>
          <Block>
            <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Payment allocation order</div>
            <Segmented
              value={draft.paymentAllocationOrder}
              onChange={(v) => setDraft({ ...draft, paymentAllocationOrder: v })}
              options={[
                { id: 'cashAdvanceFirst', label: 'Cash adv. first' },
                { id: 'lowestRateFirst', label: 'Lowest rate' },
                { id: 'proportional', label: 'Proportional' },
              ]}
            />
          </Block>
          <FieldRow label="Cash advance fee %">
            <input className="set-input" inputMode="decimal" value={draft.cashAdvanceFeePercent} onChange={(e) => setDraft({ ...draft, cashAdvanceFeePercent: e.target.value })} style={{ width: 72 }} />
            <span className="set-unit">%</span>
          </FieldRow>
          <FieldRow label="Cash advance min fee">
            <input className="set-input" inputMode="decimal" value={draft.cashAdvanceFeeMin} onChange={(e) => setDraft({ ...draft, cashAdvanceFeeMin: e.target.value })} style={{ width: 84 }} />
            <span className="set-unit">{currency}</span>
          </FieldRow>
        </Section>

        <Section title="EPP Defaults">
          <FieldRow label="Minimum EPP amount">
            <input className="set-input" inputMode="decimal" value={draft.eppMinAmount} onChange={(e) => setDraft({ ...draft, eppMinAmount: e.target.value })} style={{ width: 84 }} />
            <span className="set-unit">{currency}</span>
          </FieldRow>
          <FieldRow label="Tenor range (months)">
            <input className="set-input" type="number" value={draft.eppMinMonths} onChange={(e) => setDraft({ ...draft, eppMinMonths: e.target.value })} style={{ width: 58 }} />
            <span className="set-unit">–</span>
            <input className="set-input" type="number" value={draft.eppMaxMonths} onChange={(e) => setDraft({ ...draft, eppMaxMonths: e.target.value })} style={{ width: 58 }} />
          </FieldRow>
          <FieldRow label="First slice offset" sub="+1 = next statement">
            <input className="set-input" type="number" min="0" max="3" value={draft.eppFirstInstallmentOffsetMonths} onChange={(e) => setDraft({ ...draft, eppFirstInstallmentOffsetMonths: e.target.value })} style={{ width: 64 }} />
          </FieldRow>
          <FieldRow label="Early settlement fee %">
            <input className="set-input" inputMode="decimal" value={draft.eppEarlySettlementFeePercent} onChange={(e) => setDraft({ ...draft, eppEarlySettlementFeePercent: e.target.value })} style={{ width: 72 }} />
            <span className="set-unit">%</span>
          </FieldRow>
        </Section>

        {draft.id && (
          <Section title="Statement pay-by override" footer={existingOverrides.length ? `Saved overrides: ${existingOverrides.map((o) => `${o.key} → ${o.effectivePayByDate}`).join(', ')}` : 'Override weekend/holiday pay-by dates per statement.'}>
            <FieldRow label="Statement (YYYY-MM)">
              <input className="set-input" value={ovStmtKey} onChange={(e) => setOvStmtKey(e.target.value)} style={{ width: 110 }} placeholder="2027-01" />
            </FieldRow>
            <FieldRow label="Effective pay-by">
              <input className="set-input" type="date" value={ovPayBy} onChange={(e) => setOvPayBy(e.target.value)} style={{ width: 'min(148px, 44vw)', maxWidth: '100%', minWidth: 0, minInlineSize: 0 }} />
            </FieldRow>
            <Row icon={Calendar} color="#0EA5E9" label="Save pay-by override" onClick={handleSaveEffectiveDate} chevron={false} />
          </Section>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { setEditingId(null); setDraft(null); }}
            className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold border"
            style={{ borderColor: 'var(--bl-border-strong)', color: 'var(--bl-text-2)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isReadOnly}
            onClick={handleSaveCard}
            className="flex-1 py-2.5 rounded-xl text-[13px] font-bold disabled:opacity-45"
            style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
          >
            Save card rules
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cards & billing cycles"
        subtitle="Configure cutoffs, due dates, allocation & EPP defaults."
      />
      <Section title={`Configured cards (${cards.length})`}>
        {cards.map((c) => (
          <Row
            key={c.id}
            icon={CreditCard}
            color="#6366F1"
            label={c.name || c.accountName}
            sub={`Closes ${c.cutoffDay} · Due ${c.dueDay} (+${c.dueMonthOffset}m) · Min ${c.minPaymentPercent}%`}
            onClick={() => startEdit(c)}
          />
        ))}
        {!isReadOnly && (
          <Row
            icon={Plus}
            color="#10B981"
            label="Add billing card"
            onClick={() => startEdit(null)}
            chevron={false}
          />
        )}
      </Section>
    </div>
  );
}

export function BillingFeesPage({ billingCtx, currency = 'EGP', privacyBlur = false, isReadOnly = false }) {
  const { cards, feeTemplates, subDuplicates, fmtMoney } = billingCtx;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [feeType, setFeeType] = useState('smsAlert');
  const [dayOfMonth, setDayOfMonth] = useState('8');
  const [cardId, setCardId] = useState(cards[0]?.id || '');

  const handleAdd = () => {
    if (!name.trim() || billing.toPiasters(amount) <= 0) {
      toast.error('Enter a fee name and positive amount.');
      return;
    }
    try {
      store.saveRecurringFeeTemplate({
        cardId,
        name: name.trim(),
        feeType,
        amountPiasters: billing.toPiasters(amount),
        dayOfMonth: Number(dayOfMonth) || 8,
        enabled: true,
      });
      setName('');
      setAmount('');
      toast.success('Recurring fee template saved');
    } catch (e) {
      toast.error(e.message || 'Could not save template');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Recurring fee templates"
        subtitle="Display-only predictions in Fees & Interest until confirmed."
      />

      {subDuplicates.length > 0 && (
        <div className="bl-card p-3 flex items-start gap-2 text-[11.5px]" style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}>
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>
            Possible duplicate with Subscriptions:{' '}
            {subDuplicates.map((d) => `${d.templateName} ↔ ${d.subscriptionName}`).join(', ')}.
          </span>
        </div>
      )}

      <Section title={`Templates (${feeTemplates.length})`} footer="Templates never overlap with Subscriptions unless matched above.">
        {feeTemplates.length === 0 && (
          <Row label="No templates yet" sub="Add SMS alerts, stamp duty, or annual fees below" />
        )}
        {feeTemplates.map((tpl) => (
          <Row
            key={tpl.id}
            label={tpl.name}
            sub={
              <>
                <Priv on={privacyBlur}>{fmtMoney(tpl.amountPiasters || 0)}</Priv>
                {` · day ${tpl.dayOfMonth} · ${tpl.feeType}`}
              </>
            }
            right={
              !isReadOnly && (
                <button
                  type="button"
                  aria-label={`Delete ${tpl.name}`}
                  onClick={() => store.deleteRecurringFeeTemplate(tpl.id)}
                  className="p-2 rounded-lg"
                  style={{ color: 'var(--bl-danger)' }}
                >
                  <Trash2 size={14} />
                </button>
              )
            }
            chevron={false}
          />
        ))}
      </Section>

      {!isReadOnly && (
        <Section title="Add template">
          <FieldRow label="Name">
            <input className="set-input" style={{ width: 150 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="SMS Alert Fee" />
          </FieldRow>
          <FieldRow label="Amount">
            <input className="set-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="15" />
            <span className="set-unit">{currency}</span>
          </FieldRow>
          <FieldRow label="Day of month">
            <input className="set-input" type="number" min="1" max="31" value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} style={{ width: 68 }} />
          </FieldRow>
          <FieldRow label="Type">
            <select className="set-input" value={feeType} onChange={(e) => setFeeType(e.target.value)} style={{ width: 140 }}>
              {billing.FEE_TYPES.map((ft) => (
                <option key={ft} value={ft}>{ft}</option>
              ))}
            </select>
          </FieldRow>
          {cards.length > 0 && (
            <FieldRow label="Card">
              <select className="set-input" value={cardId} onChange={(e) => setCardId(e.target.value)} style={{ width: 140 }}>
                <option value="">All cards</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>{c.name || c.accountName}</option>
                ))}
              </select>
            </FieldRow>
          )}
          <Row icon={Plus} color="#10B981" label="Add template" onClick={handleAdd} chevron={false} />
        </Section>
      )}
    </div>
  );
}

export function BillingSeedPage({ billingCtx, currency = 'EGP', privacyBlur = false, isReadOnly = false }) {
  const { cards, fmtMoney } = billingCtx;
  const [cardId, setCardId] = useState(cards[0]?.id || '');
  const [seedKey, setSeedKey] = useState(billing.addMonthsKey(billing.cairoTodayStr().slice(0, 7), -1));
  const [seedDate, setSeedDate] = useState('');
  const [seedDueDate, setSeedDueDate] = useState('');
  const [seedEffPayBy, setSeedEffPayBy] = useState('');
  const [seedMinDue, setSeedMinDue] = useState('');
  const [openingBal, setOpeningBal] = useState('');
  const [diffResult, setDiffResult] = useState(null);
  const [confirmed, setConfirmed] = useState(false);

  const selectedCard = useMemo(() => cards.find((c) => c.id === cardId) || null, [cards, cardId]);

  const handlePreview = () => {
    if (!selectedCard) return toast.error('Select a card first.');
    if (!billing.isValidStatementKey(seedKey)) return toast.error('Use YYYY-MM for seed statement.');
    try {
      const res = store.previewStageBSeedSetup({
        cardId: selectedCard.id,
        seedStatementKey: seedKey,
        seedDate: seedDate || null,
        seedDueDate: seedDueDate || null,
        seedEffectivePayByDate: seedEffPayBy || null,
        seedMinimumDue: seedMinDue.trim() === '' ? null : billing.toPiasters(seedMinDue),
        openingBalanceSeed: billing.toPiasters(openingBal),
      });
      setDiffResult(res);
      setConfirmed(false);
    } catch (e) {
      toast.error(e.message || 'Could not preview seed statement');
    }
  };

  const handleApply = () => {
    if (!diffResult || !confirmed || isReadOnly) return;
    try {
      store.applyStageBSeedSetup({
        cardId: selectedCard.id,
        confirmed: true,
        seedStatementKey: seedKey,
        seedDate: seedDate || null,
        seedDueDate: seedDueDate || null,
        seedEffectivePayByDate: seedEffPayBy || null,
        seedMinimumDue: seedMinDue.trim() === '' ? null : billing.toPiasters(seedMinDue),
        openingBalanceSeed: billing.toPiasters(openingBal),
      });
      toast.success(`Stage B seed applied for ${seedKey}`);
      setDiffResult(null);
      setConfirmed(false);
    } catch (e) {
      toast.error(e.message || 'Could not apply seed statement');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Seed statement (Stage B)"
        subtitle="Lock a concrete bank opening statement and preview the before/after diff."
      />
      <Section title="Seed inputs">
        <FieldRow label="Card">
          <select className="set-input" value={cardId} onChange={(e) => { setCardId(e.target.value); setDiffResult(null); }} style={{ width: 150 }}>
            {cards.map((c) => <option key={c.id} value={c.id}>{c.name || c.accountName}</option>)}
          </select>
        </FieldRow>
        <FieldRow label="Seed statement" sub="YYYY-MM">
          <input className="set-input" value={seedKey} onChange={(e) => setSeedKey(e.target.value)} style={{ width: 110 }} placeholder="2026-12" />
        </FieldRow>
        <FieldRow label="Opening balance" sub="Exact bank statement total">
          <input className="set-input" inputMode="decimal" value={openingBal} onChange={(e) => setOpeningBal(e.target.value)} placeholder="0.00" />
          <span className="set-unit">{currency}</span>
        </FieldRow>
        <FieldRow label="Seed closing date" sub="Optional">
          <input className="set-input" type="date" value={seedDate} onChange={(e) => setSeedDate(e.target.value)} style={{ width: 'min(148px, 44vw)', maxWidth: '100%', minWidth: 0, minInlineSize: 0 }} />
        </FieldRow>
        <FieldRow label="Seed nominal due" sub="Optional">
          <input className="set-input" type="date" value={seedDueDate} onChange={(e) => setSeedDueDate(e.target.value)} style={{ width: 'min(148px, 44vw)', maxWidth: '100%', minWidth: 0, minInlineSize: 0 }} />
        </FieldRow>
        <FieldRow label="Effective pay-by" sub="Optional">
          <input className="set-input" type="date" value={seedEffPayBy} onChange={(e) => setSeedEffPayBy(e.target.value)} style={{ width: 'min(148px, 44vw)', maxWidth: '100%', minWidth: 0, minInlineSize: 0 }} />
        </FieldRow>
        <FieldRow label="Seed minimum due" sub="Optional">
          <input className="set-input" inputMode="decimal" value={seedMinDue} onChange={(e) => setSeedMinDue(e.target.value)} placeholder="Auto" />
          <span className="set-unit">{currency}</span>
        </FieldRow>
      </Section>

      <button
        type="button"
        onClick={handlePreview}
        className="w-full py-2.5 rounded-xl text-[13px] font-bold border"
        style={{ borderColor: 'var(--bl-accent)', color: 'var(--bl-accent)', backgroundColor: 'var(--bl-accent-soft)' }}
      >
        Preview before / after diff
      </button>

      {diffResult && (
        <div className="bl-card p-3.5 space-y-2.5 text-[12px]" data-testid="stage-b-diff">
          <div className="font-bold text-[13px]">Before / After Diff</div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl p-2.5" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--bl-text-3)' }}>Before</div>
              <div className="mt-1">Total owed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.before?.totalOwed || 0)}</Priv></b></div>
              <div>Seed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.openingBalanceSeedBefore || 0)}</Priv></b></div>
              <div>Legacy anchor: {diffResult.diff.balanceAnchorBefore ?? 'None'}</div>
            </div>
            <div className="rounded-xl p-2.5" style={{ backgroundColor: 'var(--bl-accent-soft)' }}>
              <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--bl-accent)' }}>After</div>
              <div className="mt-1">Total owed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.after?.totalOwed || 0)}</Priv></b></div>
              <div>Seed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.openingBalanceSeedAfter || 0)}</Priv></b></div>
              <div>Legacy anchor: Cleared</div>
            </div>
          </div>
          <div className="text-[11px]" style={{ color: 'var(--bl-text-2)' }}>
            Historical entries excluded before/on seed boundary: <b>{diffResult.diff.excludedHistoricalCount}</b>
          </div>

          <label className="flex items-start gap-2 text-[11.5px] cursor-pointer pt-1">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
            <span>I confirm locking statement <b>{diffResult.diff.seedStatementKey}</b> as the concrete opening boundary and clearing any legacy balance anchor.</span>
          </label>

          <button
            type="button"
            disabled={!confirmed || isReadOnly}
            onClick={handleApply}
            className="w-full py-2.5 rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
            style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
          >
            <CheckCircle2 size={14} /> Apply Seed Statement
          </button>
        </div>
      )}
    </div>
  );
}
