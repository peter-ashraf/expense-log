import React from 'react';
import { motion } from 'motion/react';
import { SlotNumberFlow as NumberFlow } from '../lib/motionConfig';
import {
  X,
  ArrowLeft,
  Sparkles,
  Calculator,
  Calendar,
  MapPin,
  Plus,
  Copy,
  Trash2,
  Delete,
  Check,
  AlertTriangle,
} from 'lucide-react';
import RedesignSelect from './RedesignSelect';
import SlidingHighlight from './SlidingHighlight';

const KEYPAD_KEYS = [
  '7', '8', '9', '÷',
  '4', '5', '6', '×',
  '1', '2', '3', '-',
  '.', '0', 'back', '+',
];

/**
 * 4 GENUINELY DIFFERENT Entry Sheet Headers (Add & Edit Transaction)
 */
export function RedesignEntryHeader({
  concept,
  mode,
  setMode,
  isEditingLatched,
  showBackButton,
  handleBack,
  txType,
  handleTypeSwitch,
  headerTitle,
  onClose,
  dragControls,
  hideTypeToggle = false,
}) {
  const startDrag = (e) => {
    if (!e.target.closest('button')) dragControls.start(e);
  };

  if (concept === 'atelier') {
    const eyebrow =
      mode === 'calendar'
        ? 'LEDGER VOUCHER · DATE'
        : mode === 'quick'
          ? 'LEDGER VOUCHER · QUICK PARSE'
          : isEditingLatched
            ? 'LEDGER VOUCHER · AMEND ENTRY'
            : 'LEDGER VOUCHER · NEW ENTRY';
    return (
      <div
        onPointerDown={startDrag}
        className="tt-modal-header sheet-top px-5 pt-4 pb-3 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
      >
        <div className="tt-entry-at-masthead">
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--tt-text-3)' }}>
            <span>{eyebrow}</span>
            <div className="flex items-center gap-3">
              {showBackButton && (
                <button type="button" onClick={handleBack} className="underline hover:opacity-80" style={{ color: 'var(--tt-text-2)' }}>
                  ← Back
                </button>
              )}
              {mode === 'details' && (
                <button type="button" onClick={() => setMode('keypad')} className="underline hover:opacity-80" style={{ color: 'var(--tt-accent)' }}>
                  Calc
                </button>
              )}
              {!isEditingLatched && mode !== 'quick' && (
                <button type="button" onClick={() => setMode('quick')} className="underline hover:opacity-80" style={{ color: 'var(--tt-text-2)' }}>
                  Quick
                </button>
              )}
              <button type="button" onClick={onClose} aria-label="Close sheet" className="underline hover:opacity-80" style={{ color: 'var(--tt-text)' }}>
                Close
              </button>
            </div>
          </div>
          <h3 className="tt-serif text-[21px] font-semibold mt-1 leading-tight" style={{ color: 'var(--tt-text)' }}>
            {headerTitle}
          </h3>
        </div>
      </div>
    );
  }

  if (concept === 'sage') {
    return (
      <div
        onPointerDown={startDrag}
        className="tt-modal-header sheet-top px-4 pt-3 pb-3 border-b shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
      >
        <div className="tt-modal-grabber w-10 h-1 rounded-full mx-auto mb-2.5" style={{ backgroundColor: 'var(--tt-border-strong)' }} />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {showBackButton && (
              <button
                type="button"
                onClick={handleBack}
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--tt-surface)', color: 'var(--tt-text)' }}
                aria-label="Back"
              >
                <ArrowLeft size={15} />
              </button>
            )}
            <h3 className="text-[16px] font-extrabold truncate" style={{ color: 'var(--tt-text)' }}>
              {headerTitle}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!hideTypeToggle && (mode === 'details' || mode === 'keypad') && (
              <div className="inline-flex p-0.5 rounded-full border" style={{ backgroundColor: 'var(--tt-surface)', borderColor: 'var(--tt-border)' }}>
                {[{ id: 'expense', label: 'Exp' }, { id: 'income', label: 'Inc' }].map((t) => {
                  const active = txType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleTypeSwitch(t.id)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors"
                      style={{
                        backgroundColor: active ? (t.id === 'income' ? 'var(--tt-ok)' : 'var(--tt-accent)') : 'transparent',
                        color: active ? 'var(--tt-accent-fg)' : 'var(--tt-text-2)',
                      }}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sheet"
              className="w-8 h-8 rounded-full flex items-center justify-center"
              style={{ backgroundColor: 'var(--tt-surface)', color: 'var(--tt-text-2)' }}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (concept === 'slate') {
    const codeTitle =
      mode === 'calendar'
        ? 'TX // DATE'
        : mode === 'quick'
          ? 'TX // QUICK'
          : isEditingLatched
            ? 'TX // EDIT'
            : 'TX // NEW';
    return (
      <div
        onPointerDown={startDrag}
        className="tt-modal-header sheet-top px-4 py-2.5 border-b shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            {showBackButton && (
              <button type="button" onClick={handleBack} className="tt-sl-tab" aria-label="Back">
                ←
              </button>
            )}
            <span className="tt-mono text-[12px] font-extrabold tracking-wider" style={{ color: 'var(--tt-text)' }}>
              {codeTitle}
            </span>
            {!hideTypeToggle && (mode === 'details' || mode === 'keypad') && (
              <div className="inline-flex items-center gap-1 ml-1">
                {[{ id: 'expense', label: 'EXP' }, { id: 'income', label: 'INC' }].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleTypeSwitch(t.id)}
                    className={`tt-sl-tab ${txType === t.id ? 'active' : ''}`}
                    style={
                      txType === t.id && t.id === 'income'
                        ? { backgroundColor: 'var(--tt-ok)', color: '#0B1220' }
                        : undefined
                    }
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {mode !== 'calendar' && (
              <>
                <button
                  type="button"
                  onClick={() => setMode(mode === 'keypad' ? 'details' : 'keypad')}
                  className={`tt-sl-tab ${mode === 'keypad' ? 'active' : ''}`}
                >
                  [CALC]
                </button>
                {!isEditingLatched && (
                  <button
                    type="button"
                    onClick={() => setMode('quick')}
                    className={`tt-sl-tab ${mode === 'quick' ? 'active' : ''}`}
                  >
                    [QUICK]
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sheet"
              className="w-7 h-7 rounded-[6px] border flex items-center justify-center ml-1"
              style={{ borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text-2)' }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Daybreak — unified iOS nav bar
  return (
    <div
      onPointerDown={startDrag}
      className="tt-modal-header sheet-top px-4 pt-2.5 pb-2.5 border-b shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
    >
      <div className="tt-modal-grabber w-10 h-1 rounded-full mx-auto mb-2.5" style={{ backgroundColor: 'var(--tt-border-strong)' }} />
      <div className="grid grid-cols-[88px_1fr_88px] items-center gap-2">
        <div className="flex items-center">
          {showBackButton && (
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1 text-[12px] font-bold px-2.5 py-1 rounded-full active:scale-95 transition-transform"
              style={{ backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text)' }}
            >
              <ArrowLeft size={13} />
              <span>Back</span>
            </button>
          )}
        </div>

        <h3 className="text-[15px] font-bold text-center truncate" style={{ color: 'var(--tt-text)' }}>
          {headerTitle}
        </h3>

        <div className="flex items-center justify-end gap-1.5">
          {!isEditingLatched && mode === 'details' && (
            <button
              type="button"
              onClick={() => setMode('quick')}
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-full"
              style={{ backgroundColor: 'var(--tt-accent-soft)', color: 'var(--tt-accent)' }}
              aria-label="Quick Add"
            >
              <Sparkles size={11} />
              <span>Quick</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center active:scale-90 transition-transform"
            style={{ backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-2)' }}
            aria-label="Close sheet"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 4 GENUINELY DIFFERENT Keypad / Amount Entry Modes
 */
export function RedesignEntryKeypad({
  concept,
  txType,
  handleTypeSwitch,
  expr,
  setExpr,
  evaluatedAmount,
  hasOperator,
  currency,
  isDesktop,
  amountInputRef,
  sanitizeExpr,
  handleAmountEnter,
  handleKeyPress,
  tappedKey,
  setTappedKey,
  prefersReducedMotion,
  convertOffer,
  convertChip,
  hideTypeToggle = false,
}) {
  const isAtelier = concept === 'atelier';
  const isSage = concept === 'sage';
  const isSlate = concept === 'slate';

  const typeSelector = hideTypeToggle ? null : isAtelier ? (
    <div className="tt-at-tabs justify-center" style={{ borderBottom: '1px solid var(--tt-divider)' }}>
      {[
        { id: 'expense', label: 'Outflow' },
        { id: 'income', label: 'Inflow' },
      ].map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => handleTypeSwitch(t.id)}
          className={`tt-at-tab ${txType === t.id ? 'active' : ''}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  ) : isSlate ? (
    <div className="text-center tt-mono text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
      {txType === 'income' ? 'MODE: INFLOW (+)' : 'MODE: OUTFLOW (−)'}
    </div>
  ) : isSage ? null : (
    <SlidingHighlight
      activeKey={txType}
      onSelect={handleTypeSwitch}
      activeTextColor="var(--tt-accent-fg)"
      className="grid grid-cols-2 p-1 rounded-2xl border max-w-[230px] mx-auto"
      style={{ backgroundColor: 'var(--tt-surface-2)', borderColor: 'var(--tt-border)' }}
      pillClassName="rounded-[11px]"
      pillStyle={{ backgroundColor: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-accent)' }}
    >
      {[
        { id: 'expense', label: 'Expense' },
        { id: 'income', label: 'Income' },
      ].map((t) => (
        <button
          key={t.id}
          type="button"
          data-hl={t.id}
          onClick={() => handleTypeSwitch(t.id)}
          className="relative py-1.5 text-[12px] font-bold rounded-[11px] z-10 transition-colors"
          style={{ color: txType === t.id ? 'var(--tt-accent-fg)' : 'var(--tt-text-2)' }}
        >
          {t.label}
        </button>
      ))}
    </SlidingHighlight>
  );

  const amountDisplay = isDesktop ? (
    <div className={isSage ? 'tt-entry-sg-hero text-center' : isSlate ? 'p-3 rounded-[8px] border text-center' : 'py-2 text-center'} style={isSlate ? { borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)' } : undefined}>
      <input
        ref={amountInputRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label="Amount"
        value={expr === '0' ? '' : expr}
        placeholder="0"
        onChange={(e) => setExpr(sanitizeExpr(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleAmountEnter();
          }
        }}
        className={`w-full max-w-[280px] text-center bg-transparent outline-none text-[42px] font-extrabold tabular-nums border-b-2 ${isAtelier ? 'tt-serif' : 'tt-mono'}`}
        style={{
          color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)',
          borderColor: 'var(--tt-border-strong)',
        }}
      />
      <div className={`h-5 mt-1 text-[12px] font-medium tabular-nums ${isSlate ? 'tt-mono' : ''}`} style={{ color: 'var(--tt-text-3)' }}>
        {hasOperator ? `= ${evaluatedAmount} ${currency}` : `${currency} · math supported (900/3)`}
      </div>
    </div>
  ) : (
    <div className={isSage ? 'tt-entry-sg-hero text-center' : isSlate ? 'p-3 rounded-[8px] border text-center' : 'py-2 text-center'} style={isSlate ? { borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)' } : undefined}>
      <div className={`h-5 text-[12px] font-medium tabular-nums ${isSlate ? 'tt-mono' : ''}`} style={{ color: 'var(--tt-text-3)' }}>
        {hasOperator ? expr : 'Enter amount or math (e.g. 900 ÷ 3)'}
      </div>
      <div className="inline-flex items-baseline gap-1.5 mt-1">
        <span
          className={`text-[42px] font-extrabold leading-none tabular-nums ${isAtelier ? 'tt-serif' : 'tt-mono'}`}
          style={{ color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)' }}
        >
          <NumberFlow value={evaluatedAmount} format={{ maximumFractionDigits: 2 }} />
        </span>
        <span className="text-[13px] font-bold" style={{ color: 'var(--tt-text-3)' }}>
          {currency}
        </span>
      </div>
    </div>
  );

  const keyRadius = isAtelier ? '2px' : isSage ? '9999px' : isSlate ? '6px' : '18px';

  return (
    <div className="space-y-3">
      {typeSelector}
      {amountDisplay}
      {convertOffer && <div className="flex justify-center -mt-1">{convertChip(false)}</div>}

      {!isDesktop && (
        <div className="grid grid-cols-4 gap-2 pt-1">
          {KEYPAD_KEYS.map((k) => {
            const isOp = ['÷', '×', '-', '+'].includes(k);
            return (
              <motion.button
                key={k}
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                onClick={() => {
                  if (!prefersReducedMotion) {
                    setTappedKey(k);
                    setTimeout(() => setTappedKey((cur) => (cur === k ? null : cur)), 180);
                  }
                  handleKeyPress(k);
                }}
                className={`h-12 text-[18px] font-bold flex items-center justify-center border transition-colors ${isSlate ? 'tt-mono' : isAtelier ? 'tt-serif' : ''}`}
                style={{
                  borderRadius: keyRadius,
                  backgroundColor: isOp
                    ? 'var(--tt-accent-soft)'
                    : isAtelier
                      ? 'transparent'
                      : 'var(--tt-surface-2)',
                  borderColor:
                    tappedKey === k
                      ? 'var(--tt-accent)'
                      : isAtelier || isSlate
                        ? 'var(--tt-border-strong)'
                        : 'var(--tt-border)',
                  color: isOp ? 'var(--tt-accent)' : 'var(--tt-text)',
                }}
              >
                {k === 'back' ? <Delete size={18} /> : k}
              </motion.button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * 4 GENUINELY DIFFERENT Add/Edit Transaction Detail Forms:
 * - Daybreak: Native iOS Grouped Inset List
 * - Atelier:  Paper Editorial Ledger Voucher (hairline rows, zero boxes, serif amount)
 * - Sage:     Floating Botanical Sanctuary Cards (22px–28px radii, full-pill controls)
 * - Slate:    Pro Financial Terminal 2-Column Grid Console (monospace labels, dropdowns)
 */
export function RedesignEntryDetails({
  concept,
  txType,
  handleTypeSwitch,
  expr,
  setExpr,
  sanitizeExpr,
  evaluatedAmount,
  hasOperator,
  currency,
  amountInputRef,
  setMode,
  catNames,
  category,
  setCategory,
  subList,
  subCategory,
  setSubCategory,
  categories,
  addingCat,
  setAddingCat,
  newCatName,
  setNewCatName,
  handleAddCatSubmit,
  addingSub,
  setAddingSub,
  newSubName,
  setNewSubName,
  handleAddSubSubmit,
  date,
  setDate,
  today,
  yesterday,
  accounts,
  account,
  setAccount,
  seller,
  setSeller,
  note,
  setNote,
  setNoteEdited,
  suggestedReason,
  placeText,
  handlePlaceChange,
  locationRaw,
  setLocationRaw,
  setPlaceText,
  handleUseMyLocation,
  handleSave,
  activeEditTarget,
  onDuplicateTx,
  onDeleteTx,
  onClose,
  confirmDelete,
  setConfirmDelete,
  convertChip,
  showCategories = true,
  hideMerchantAndLocation = false,
  hideTypeToggle = false,
  openCalendar,
}) {
  const triggerCalendar = openCalendar || (() => setMode('calendar'));
  const handleSelectCat = (nextCat) => {
    setCategory(nextCat);
    const subs = categories.map[nextCat] || [];
    setSubCategory(subs[0] || '');
  };

  const triggerDelete = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
    } else {
      onDeleteTx(activeEditTarget);
      onClose();
    }
  };

  const catOptions = catNames.map((c) => ({ value: c, label: c }));
  const subOptions = subList.map((s) => ({ value: s, label: s }));
  const accOptions = accounts.map((a) => ({ value: a.name, label: a.name }));

  // ==========================================================================
  // 2. ATELIER — Editorial Paper Ledger Voucher (hairline rows, zero cards)
  // ==========================================================================
  if (concept === 'atelier') {
    return (
      <form id="entry-details-form" onSubmit={handleSave} className="tt-entry-at-voucher">
        {(!hideTypeToggle || Boolean(convertChip(true))) && (
          <div className="flex items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--tt-divider)' }}>
            {!hideTypeToggle ? (
              <div className="flex items-center gap-4">
                {[{ id: 'expense', label: 'Outflow' }, { id: 'income', label: 'Inflow' }].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleTypeSwitch(t.id)}
                    className={`tt-at-tab ${txType === t.id ? 'active' : ''}`}
                    style={{ paddingBottom: 4 }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            ) : <span />}
            {convertChip(true)}
          </div>
        )}

        {/* Big Georgia serif editable voucher amount */}
        <div className="py-3 border-b" style={{ borderColor: 'var(--tt-text)' }}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--tt-text-3)' }}>
              Amount ({currency})
            </span>
            <button
              type="button"
              onClick={() => setMode('keypad')}
              className="text-[11px] font-semibold underline inline-flex items-center gap-1"
              style={{ color: 'var(--tt-accent)' }}
            >
              <Calculator size={12} /> Keypad
            </button>
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <input
              ref={amountInputRef}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label="Amount"
              value={expr === '0' ? '' : expr}
              placeholder="0.00"
              onChange={(e) => setExpr(sanitizeExpr(e.target.value))}
              className="tt-entry-at-amt-input tt-serif"
              style={{ color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)' }}
            />
            <span className="tt-mono text-[13px] font-bold shrink-0" style={{ color: 'var(--tt-text-3)' }}>
              {currency}
            </span>
          </div>
          {hasOperator && (
            <div className="tt-mono text-[11px] mt-1" style={{ color: 'var(--tt-accent)' }}>
              = {evaluatedAmount} {currency}
            </div>
          )}
        </div>

        {/* Flush hairline ledger rows */}
        {showCategories && (
          <div data-testid="entry-category-section">
            <div className="tt-entry-at-row">
              <span className="tt-entry-at-label">Category</span>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="flex-1 min-w-0">
                  <RedesignSelect
                    value={category}
                    onChange={(e) => handleSelectCat(e.target.value)}
                    options={catOptions}
                    placeholder="Select category"
                    ariaLabel="Category"
                  />
                </div>
                <button type="button" onClick={() => setAddingCat((v) => !v)} className="text-[11px] font-bold underline shrink-0" style={{ color: 'var(--tt-accent)' }}>
                  + New
                </button>
              </div>
            </div>
            {addingCat && (
              <div className="flex gap-2 py-2 border-b" style={{ borderColor: 'var(--tt-divider)' }}>
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New category…"
                  className="flex-1 bg-transparent outline-none text-[14px]"
                  style={{ color: 'var(--tt-text)' }}
                />
                <button type="button" onClick={handleAddCatSubmit} className="text-[11px] font-bold uppercase underline" style={{ color: 'var(--tt-accent)' }}>
                  Add
                </button>
              </div>
            )}

            <div className="tt-entry-at-row">
              <span className="tt-entry-at-label">Sub-cat</span>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="flex-1 min-w-0">
                  <RedesignSelect
                    value={subCategory}
                    onChange={(e) => setSubCategory(e.target.value)}
                    options={subOptions}
                    placeholder="Select sub-category"
                    ariaLabel="Sub-category"
                  />
                </div>
                <button type="button" onClick={() => setAddingSub((v) => !v)} className="text-[11px] font-bold underline shrink-0" style={{ color: 'var(--tt-accent)' }}>
                  + New
                </button>
              </div>
            </div>
            {addingSub && (
              <div className="flex gap-2 py-2 border-b" style={{ borderColor: 'var(--tt-divider)' }}>
                <input
                  type="text"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="Custom sub-category…"
                  className="flex-1 bg-transparent outline-none text-[14px]"
                  style={{ color: 'var(--tt-text)' }}
                />
                <button type="button" onClick={handleAddSubSubmit} className="text-[11px] font-bold uppercase underline" style={{ color: 'var(--tt-accent)' }}>
                  Add
                </button>
              </div>
            )}
          </div>
        )}

        <div className="tt-entry-at-row">
          <span className="tt-entry-at-label">Date</span>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            {[
              { label: 'Today', val: today },
              { label: 'Yesterday', val: yesterday },
            ].map((d) => (
              <button
                key={d.val}
                type="button"
                onClick={() => setDate(d.val)}
                className={`tt-at-tab ${date === d.val ? 'active' : ''}`}
                style={{ padding: '2px 0', fontSize: 11 }}
              >
                {d.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="details-date-btn"
              onClick={triggerCalendar}
              className={`tt-at-tab ${date !== today && date !== yesterday ? 'active' : ''}`}
              style={{ padding: '2px 0', fontSize: 11 }}
            >
              {date}
            </button>
          </div>
        </div>

        {accounts.length > 1 && (
          <div className="tt-entry-at-row">
            <span className="tt-entry-at-label">Account</span>
            <div className="flex items-center gap-3 flex-wrap justify-end">
              {accounts.map((acc) => (
                <button
                  key={acc.name}
                  type="button"
                  onClick={() => setAccount(acc.name)}
                  className={`tt-at-tab ${account === acc.name ? 'active' : ''}`}
                  style={{ padding: '2px 0', fontSize: 11 }}
                >
                  {acc.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {!hideMerchantAndLocation && (
          <div className="tt-entry-at-row">
            <span className="tt-entry-at-label">Merchant</span>
            <input
              type="text"
              value={seller}
              onChange={(e) => setSeller(e.target.value)}
              placeholder="e.g. Cilantro, Mobil"
              className="flex-1 min-w-0 bg-transparent outline-none text-[14.5px] tt-serif"
              style={{ color: 'var(--tt-text)' }}
            />
          </div>
        )}

        <div className="tt-entry-at-row">
          <span className="tt-entry-at-label">Memo</span>
          <div className="flex-1 min-w-0">
            <input
              type="text"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setNoteEdited(true);
              }}
              placeholder="Optional note"
              className="w-full bg-transparent outline-none text-[14.5px] tt-serif"
              style={{ color: 'var(--tt-text)' }}
            />
            {suggestedReason && (
              <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--tt-accent)' }}>
                Suggested ({suggestedReason})
              </div>
            )}
          </div>
        </div>

        {!hideMerchantAndLocation && (
          <div className="tt-entry-at-row">
            <span className="tt-entry-at-label">Location</span>
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <input
                type="text"
                value={placeText}
                onChange={(e) => handlePlaceChange(e.target.value)}
                placeholder="Place name"
                className="flex-1 min-w-0 bg-transparent outline-none text-[14px]"
                style={{ color: 'var(--tt-text)' }}
              />
              <button type="button" onClick={handleUseMyLocation} className="text-[11px] font-bold underline shrink-0" style={{ color: locationRaw ? 'var(--tt-accent)' : 'var(--tt-text-2)' }}>
                {locationRaw ? 'Pinned' : 'GPS'}
              </button>
              {(locationRaw || placeText) && (
                <button type="button" onClick={() => { setLocationRaw(''); setPlaceText(''); }} className="text-[11px] underline shrink-0" style={{ color: 'var(--tt-text-3)' }}>
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {activeEditTarget && (
          <div className="grid grid-cols-2 gap-2.5 pt-3">
            <button
              type="button"
              onClick={() => { onDuplicateTx(activeEditTarget); onClose(); }}
              className="py-2.5 border text-[11.5px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              style={{ borderRadius: 2, borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text)' }}
            >
              <Copy size={13} /> Duplicate Entry
            </button>
            <button
              type="button"
              onClick={triggerDelete}
              className="py-2.5 border text-[11.5px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              style={{
                borderRadius: 2,
                borderColor: confirmDelete ? '#DC2626' : 'var(--tt-danger)',
                backgroundColor: confirmDelete ? '#DC2626' : 'transparent',
                color: confirmDelete ? '#FFFFFF' : 'var(--tt-danger)',
              }}
            >
              <Trash2 size={13} /> {confirmDelete ? 'Confirm Void?' : 'Void Entry'}
            </button>
          </div>
        )}
      </form>
    );
  }

  // ==========================================================================
  // 3. SAGE — Floating Organic Botanical Cards (22px–28px radii, full-pill chips)
  // ==========================================================================
  if (concept === 'sage') {
    return (
      <form id="entry-details-form" onSubmit={handleSave} className="space-y-3">
        {/* Centered Amount Sanctuary Capsule */}
        <div className="tt-entry-sg-hero flex flex-col items-center gap-2 text-center">
          <div className="text-[10.5px] font-bold uppercase tracking-widest" style={{ color: 'var(--tt-text-3)' }}>
            {hideMerchantAndLocation ? 'Fee / Interest Amount' : txType === 'income' ? 'Incoming Amount' : 'Spending Amount'}
          </div>
          <div className="flex items-baseline justify-center gap-1.5 w-full">
            <input
              ref={amountInputRef}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label="Amount"
              value={expr === '0' ? '' : expr}
              placeholder="0"
              onChange={(e) => setExpr(sanitizeExpr(e.target.value))}
              className="w-[190px] text-center bg-transparent outline-none tt-mono text-[38px] font-extrabold leading-none"
              style={{ color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)', height: 'auto', minHeight: 0, border: 0 }}
            />
            <span className="text-[14px] font-bold" style={{ color: 'var(--tt-text-3)' }}>{currency}</span>
          </div>
          {hasOperator && (
            <div className="tt-mono text-[11.5px]" style={{ color: 'var(--tt-accent)' }}>
              = {evaluatedAmount} {currency}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode('keypad')}
              className="tt-sg-stat-pill"
            >
              <Calculator size={12} /> Keypad
            </button>
            {convertChip(true)}
          </div>
        </div>

        {/* Card 1: Category & Tag */}
        {showCategories && (
          <div data-testid="entry-category-section" className="tt-entry-sg-card space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>Category</span>
                {!category && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(245,158,11,0.14)', color: '#F59E0B' }}>
                    <AlertTriangle size={10} /> Required
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {catNames.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => handleSelectCat(cat)}
                      className="px-3 py-1.5 rounded-full text-[12px] font-bold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                        color: active ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                      }}
                    >
                      {cat}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setAddingCat((v) => !v)}
                  className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-full text-[11.5px] font-bold border"
                  style={{ borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text-2)' }}
                >
                  <Plus size={11} /> New
                </button>
              </div>
              {addingCat && (
                <div className="flex gap-1.5 mt-2">
                  <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category…" className="flex-1 px-3 border text-[14px]" style={{ borderColor: 'var(--tt-border)', color: 'var(--tt-text)' }} />
                  <button type="button" onClick={handleAddCatSubmit} className="px-4 rounded-full text-[12px] font-bold" style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>Add</button>
                </div>
              )}
            </div>

            <div className="pt-2 border-t" style={{ borderColor: 'var(--tt-divider)' }}>
              <span className="text-[11px] font-bold uppercase tracking-wider block mb-1.5" style={{ color: 'var(--tt-text-3)' }}>Sub-category</span>
              <div className="flex flex-wrap gap-1.5">
                {subList.map((sub) => {
                  const active = subCategory === sub;
                  return (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setSubCategory(sub)}
                      className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold"
                      style={{
                        backgroundColor: active ? 'var(--tt-accent-soft)' : 'var(--tt-surface-2)',
                        color: active ? 'var(--tt-accent)' : 'var(--tt-text-2)',
                      }}
                    >
                      {sub}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setAddingSub((v) => !v)}
                  className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full text-[11px] font-bold border"
                  style={{ borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text-2)' }}
                >
                  <Plus size={11} /> New
                </button>
              </div>
              {addingSub && (
                <div className="flex gap-1.5 mt-2">
                  <input type="text" value={newSubName} onChange={(e) => setNewSubName(e.target.value)} placeholder="Custom sub-category…" className="flex-1 px-3 border text-[14px]" style={{ borderColor: 'var(--tt-border)', color: 'var(--tt-text)' }} />
                  <button type="button" onClick={handleAddSubSubmit} className="px-4 rounded-full text-[12px] font-bold" style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>Add</button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Card 2: When & Where */}
        <div className="tt-entry-sg-card space-y-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider block mb-1.5" style={{ color: 'var(--tt-text-3)' }}>When</span>
            <div className="flex flex-wrap gap-1.5">
              {[{ label: 'Today', val: today }, { label: 'Yesterday', val: yesterday }].map((d) => (
                <button
                  key={d.val}
                  type="button"
                  onClick={() => setDate(d.val)}
                  className="px-3.5 py-1.5 rounded-full text-[12px] font-bold"
                  style={{
                    backgroundColor: date === d.val ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                    color: date === d.val ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                  }}
                >
                  {d.label}
                </button>
              ))}
              <button
                type="button"
                data-testid="details-date-btn"
                onClick={triggerCalendar}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-[12px] font-bold"
                style={{
                  backgroundColor: date !== today && date !== yesterday ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                  color: date !== today && date !== yesterday ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                }}
              >
                <Calendar size={12} /> {date}
              </button>
            </div>
          </div>

          {accounts.length > 1 && (
            <div className="pt-2 border-t" style={{ borderColor: 'var(--tt-divider)' }}>
              <span className="text-[11px] font-bold uppercase tracking-wider block mb-1.5" style={{ color: 'var(--tt-text-3)' }}>Wallet</span>
              <div className="flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const active = account === acc.name;
                  return (
                    <button
                      key={acc.name}
                      type="button"
                      onClick={() => setAccount(acc.name)}
                      className="px-3.5 py-1.5 rounded-full text-[12px] font-bold"
                      style={{
                        backgroundColor: active ? acc.color : 'var(--tt-surface-2)',
                        color: active ? '#FFFFFF' : 'var(--tt-text)',
                      }}
                    >
                      {acc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!hideMerchantAndLocation && (
            <div className="pt-2 border-t" style={{ borderColor: 'var(--tt-divider)' }}>
              <span className="text-[11px] font-bold uppercase tracking-wider block mb-1.5" style={{ color: 'var(--tt-text-3)' }}>Location</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={placeText}
                  onChange={(e) => handlePlaceChange(e.target.value)}
                  placeholder="Place name (optional)"
                  className="flex-1 min-w-0 px-3 border text-[14px]"
                  style={{ color: 'var(--tt-text)' }}
                />
                <button
                  type="button"
                  onClick={handleUseMyLocation}
                  className="h-[40px] px-3.5 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1 shrink-0"
                  style={{
                    backgroundColor: locationRaw ? 'var(--tt-accent-soft)' : 'var(--tt-surface-2)',
                    color: locationRaw ? 'var(--tt-accent)' : 'var(--tt-text)',
                  }}
                >
                  <MapPin size={12} /> {locationRaw ? 'Pinned' : 'GPS'}
                </button>
                {(locationRaw || placeText) && (
                  <button type="button" onClick={() => { setLocationRaw(''); setPlaceText(''); }} aria-label="Clear location" className="w-[40px] h-[40px] rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Card 3: Merchant & Note */}
        <div className="tt-entry-sg-card space-y-2.5">
          {!hideMerchantAndLocation && (
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: 'var(--tt-text-3)' }}>Merchant</label>
              <input type="text" value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="e.g. Cilantro, Mobil" className="w-full px-3 border text-[14px]" style={{ color: 'var(--tt-text)' }} />
            </div>
          )}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider block mb-1" style={{ color: 'var(--tt-text-3)' }}>Note</label>
            <input type="text" value={note} onChange={(e) => { setNote(e.target.value); setNoteEdited(true); }} placeholder="Optional note" className="w-full px-3 border text-[14px]" style={{ color: 'var(--tt-text)' }} />
            {suggestedReason && <div className="text-[11px] mt-1" style={{ color: 'var(--tt-accent)' }}>Suggested ({suggestedReason})</div>}
          </div>
        </div>

        {activeEditTarget && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { onDuplicateTx(activeEditTarget); onClose(); }} className="py-2.5 rounded-full text-[12px] font-bold inline-flex items-center justify-center gap-1.5" style={{ backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text)' }}>
              <Copy size={13} /> Duplicate
            </button>
            <button type="button" onClick={triggerDelete} className="py-2.5 rounded-full text-[12px] font-bold inline-flex items-center justify-center gap-1.5" style={{ backgroundColor: confirmDelete ? '#DC2626' : 'var(--tt-danger-soft)', color: confirmDelete ? '#FFFFFF' : 'var(--tt-danger)' }}>
              <Trash2 size={13} /> {confirmDelete ? 'Confirm?' : 'Delete'}
            </button>
          </div>
        )}
      </form>
    );
  }

  // ==========================================================================
  // 4. SLATE — Pro Financial Terminal 2-Column Grid Console
  // ==========================================================================
  if (concept === 'slate') {
    return (
      <form id="entry-details-form" onSubmit={handleSave} className="space-y-3">
        <div className="tt-entry-sl-grid">
          {/* Row 1: Amount | Date */}
          <div className="tt-entry-sl-field">
            <div className="flex items-center justify-between">
              <span className="tt-entry-sl-label">AMOUNT ({currency})</span>
              {convertChip(true)}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={amountInputRef}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label="Amount"
                value={expr === '0' ? '' : expr}
                placeholder="0.00"
                onChange={(e) => setExpr(sanitizeExpr(e.target.value))}
                className="flex-1 min-w-0 px-2.5 border tt-mono text-[15px] font-extrabold"
                style={{ color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)' }}
              />
              <button
                type="button"
                onClick={() => setMode('keypad')}
                aria-label="Open keypad"
                className="h-[40px] px-2.5 rounded-[8px] border shrink-0 flex items-center justify-center"
                style={{ borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-2)' }}
              >
                <Calculator size={15} />
              </button>
            </div>
            {hasOperator && <span className="tt-mono text-[10.5px]" style={{ color: 'var(--tt-accent)' }}>= {evaluatedAmount} {currency}</span>}
          </div>

          <div className="tt-entry-sl-field">
            <span className="tt-entry-sl-label">DATE</span>
            <div className="flex items-center gap-1">
              {[
                { label: 'TODAY', val: today },
                { label: 'YEST', val: yesterday },
              ].map((d) => (
                <button
                  key={d.val}
                  type="button"
                  onClick={() => setDate(d.val)}
                  className={`h-[40px] px-2.5 rounded-[8px] border tt-mono text-[10.5px] font-bold ${date === d.val ? '' : ''}`}
                  style={{
                    backgroundColor: date === d.val ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                    borderColor: date === d.val ? 'var(--tt-accent)' : 'var(--tt-border-strong)',
                    color: date === d.val ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                  }}
                >
                  {d.label}
                </button>
              ))}
              <button
                type="button"
                data-testid="details-date-btn"
                onClick={triggerCalendar}
                className="h-[40px] flex-1 min-w-0 px-2 rounded-[8px] border tt-mono text-[11px] font-bold inline-flex items-center justify-center gap-1 truncate"
                style={{
                  backgroundColor: date !== today && date !== yesterday ? 'var(--tt-accent)' : 'var(--tt-surface)',
                  borderColor: date !== today && date !== yesterday ? 'var(--tt-accent)' : 'var(--tt-border-strong)',
                  color: date !== today && date !== yesterday ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                }}
              >
                <Calendar size={12} /> {date.slice(5)}
              </button>
            </div>
          </div>

          {/* Row 2: Category | Sub-category (purchases only) */}
          {showCategories && (
            <div data-testid="entry-category-section" className="contents">
              <div className="tt-entry-sl-field">
                <span className="tt-entry-sl-label">CATEGORY</span>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 min-w-0">
                    <RedesignSelect
                      value={category}
                      onChange={(e) => handleSelectCat(e.target.value)}
                      options={catOptions}
                      placeholder="Select…"
                      ariaLabel="Category"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddingCat((v) => !v)}
                    aria-label="Add category"
                    className="h-[40px] w-[40px] rounded-[8px] border shrink-0 flex items-center justify-center"
                    style={{ borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)' }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {addingCat && (
                  <div className="flex gap-1.5 mt-1">
                    <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category" className="flex-1 min-w-0 px-2.5 border text-[13px]" />
                    <button type="button" onClick={handleAddCatSubmit} className="px-3 rounded-[6px] tt-mono text-[10.5px] font-bold" style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>ADD</button>
                  </div>
                )}
              </div>

              <div className="tt-entry-sl-field">
                <span className="tt-entry-sl-label">SUB-CATEGORY</span>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 min-w-0">
                    <RedesignSelect
                      value={subCategory}
                      onChange={(e) => setSubCategory(e.target.value)}
                      options={subOptions}
                      placeholder="Select…"
                      ariaLabel="Sub-category"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddingSub((v) => !v)}
                    aria-label="Add sub-category"
                    className="h-[40px] w-[40px] rounded-[8px] border shrink-0 flex items-center justify-center"
                    style={{ borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)' }}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {addingSub && (
                  <div className="flex gap-1.5 mt-1">
                    <input type="text" value={newSubName} onChange={(e) => setNewSubName(e.target.value)} placeholder="New sub-cat" className="flex-1 min-w-0 px-2.5 border text-[13px]" />
                    <button type="button" onClick={handleAddSubSubmit} className="px-3 rounded-[6px] tt-mono text-[10.5px] font-bold" style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>ADD</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Row 3: Account | Merchant */}
          {accounts.length > 1 && (
            <div className={`tt-entry-sl-field ${hideMerchantAndLocation ? 'sm:col-span-2' : ''}`}>
              <span className="tt-entry-sl-label">ACCOUNT</span>
              <RedesignSelect
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                options={accOptions}
                dropUp
                ariaLabel="Account"
              />
            </div>
          )}

          {!hideMerchantAndLocation && (
            <div className={`tt-entry-sl-field ${accounts.length <= 1 ? 'sm:col-span-2' : ''}`}>
              <span className="tt-entry-sl-label">MERCHANT</span>
              <input
                type="text"
                value={seller}
                onChange={(e) => setSeller(e.target.value)}
                placeholder="e.g. Mobil, Cilantro"
                className="w-full px-2.5 border tt-mono text-[13px]"
                style={{ color: 'var(--tt-text)' }}
              />
            </div>
          )}

          {/* Row 4: Note | Location */}
          <div className={`tt-entry-sl-field ${hideMerchantAndLocation ? 'sm:col-span-2' : ''}`}>
            <span className="tt-entry-sl-label">NOTE</span>
            <input
              type="text"
              value={note}
              onChange={(e) => { setNote(e.target.value); setNoteEdited(true); }}
              placeholder="Optional memo"
              className="w-full px-2.5 border text-[13px]"
              style={{ color: 'var(--tt-text)' }}
            />
            {suggestedReason && <span className="tt-mono text-[10px]" style={{ color: 'var(--tt-accent)' }}>SUG: {suggestedReason}</span>}
          </div>

          {!hideMerchantAndLocation && (
            <div className="tt-entry-sl-field">
              <span className="tt-entry-sl-label">LOCATION</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={placeText}
                  onChange={(e) => handlePlaceChange(e.target.value)}
                  placeholder="Place"
                  className="flex-1 min-w-0 px-2.5 border text-[13px]"
                  style={{ color: 'var(--tt-text)' }}
                />
                <button
                  type="button"
                  onClick={handleUseMyLocation}
                  className="h-[40px] px-2.5 rounded-[8px] border tt-mono text-[10.5px] font-bold shrink-0"
                  style={{
                    backgroundColor: locationRaw ? 'var(--tt-accent-soft)' : 'var(--tt-surface-2)',
                    borderColor: locationRaw ? 'var(--tt-accent)' : 'var(--tt-border-strong)',
                    color: locationRaw ? 'var(--tt-accent)' : 'var(--tt-text)',
                  }}
                >
                  {locationRaw ? 'PIN' : 'GPS'}
                </button>
                {(locationRaw || placeText) && (
                  <button type="button" onClick={() => { setLocationRaw(''); setPlaceText(''); }} aria-label="Clear location" className="h-[40px] w-[36px] rounded-[8px] border shrink-0 flex items-center justify-center" style={{ borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)' }}>
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {activeEditTarget && (
          <div className="flex items-center gap-2 pt-1">
            <button type="button" onClick={() => { onDuplicateTx(activeEditTarget); onClose(); }} className="px-3 py-2 rounded-[6px] border tt-mono text-[11px] font-bold inline-flex items-center gap-1.5" style={{ borderColor: 'var(--tt-border-strong)', backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text)' }}>
              <Copy size={12} /> [DUPLICATE]
            </button>
            <button type="button" onClick={triggerDelete} className="px-3 py-2 rounded-[6px] border tt-mono text-[11px] font-bold inline-flex items-center gap-1.5" style={{ borderColor: confirmDelete ? '#DC2626' : 'var(--tt-danger)', backgroundColor: confirmDelete ? '#DC2626' : 'var(--tt-danger-soft)', color: confirmDelete ? '#FFFFFF' : 'var(--tt-danger)' }}>
              <Trash2 size={12} /> {confirmDelete ? '[CONFIRM?]' : '[DELETE]'}
            </button>
          </div>
        )}
      </form>
    );
  }

  // ==========================================================================
  // 1. DAYBREAK — Native iOS Grouped Inset List
  // ==========================================================================
  return (
    <form id="entry-details-form" onSubmit={handleSave} className="space-y-3">
      {/* Top Amount Card */}
      <div className="tt-entry-db-group p-3.5 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMode('keypad')}
          className="inline-flex items-baseline gap-1.5 text-left active:scale-95 transition-transform"
        >
          <span className="tt-mono text-[28px] font-extrabold tabular-nums" style={{ color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)' }}>
            <NumberFlow value={evaluatedAmount} format={{ maximumFractionDigits: 2 }} />
          </span>
          <span className="text-[11.5px] font-bold" style={{ color: 'var(--tt-text-3)' }}>
            {currency} · Edit
          </span>
        </button>

        {(!hideTypeToggle || Boolean(convertChip(true))) && (
          <div className="flex items-center gap-1.5">
            {convertChip(true)}
            {!hideTypeToggle && (
              <button
                type="button"
                onClick={() => handleTypeSwitch(txType === 'expense' ? 'income' : 'expense')}
                className="px-3 py-1.5 rounded-full text-[11.5px] font-bold"
                style={{
                  backgroundColor: txType === 'income' ? 'var(--tt-ok-soft)' : 'var(--tt-surface-2)',
                  color: txType === 'income' ? 'var(--tt-ok)' : 'var(--tt-text)',
                }}
              >
                {txType === 'income' ? 'Income' : 'Expense'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inset Group 1: Classification */}
      {(showCategories || accounts.length > 1) && (
        <div className="tt-entry-db-group">
          {showCategories && (
            <div data-testid="entry-category-section">
              <div className="p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>Category</span>
                  {!category && <span className="text-[10.5px] font-semibold" style={{ color: '#F59E0B' }}>Select one</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {catNames.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectCat(cat)}
                        className="px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                          color: active ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                        }}
                      >
                        {cat}
                      </button>
                    );
                  })}
                  <button type="button" onClick={() => setAddingCat((v) => !v)} className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold border" style={{ borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text-2)' }}>
                    <Plus size={11} /> New
                  </button>
                </div>
                {addingCat && (
                  <div className="flex gap-1.5">
                    <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category…" className="flex-1 px-3 border text-[14px]" />
                    <button type="button" onClick={handleAddCatSubmit} className="px-3.5 rounded-xl text-[12px] font-bold" style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>Add</button>
                  </div>
                )}
              </div>

              <div className="p-3 border-t space-y-2" style={{ borderColor: 'var(--tt-divider)' }}>
                <span className="text-[11px] font-bold uppercase tracking-wider block" style={{ color: 'var(--tt-text-3)' }}>Sub-category</span>
                <div className="flex flex-wrap gap-1.5">
                  {subList.map((sub) => {
                    const active = subCategory === sub;
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setSubCategory(sub)}
                        className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold"
                        style={{
                          backgroundColor: active ? 'var(--tt-accent-soft)' : 'var(--tt-surface-2)',
                          color: active ? 'var(--tt-accent)' : 'var(--tt-text-2)',
                        }}
                      >
                        {sub}
                      </button>
                    );
                  })}
                  <button type="button" onClick={() => setAddingSub((v) => !v)} className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full text-[11px] font-bold border" style={{ borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text-2)' }}>
                    <Plus size={11} /> New
                  </button>
                </div>
                {addingSub && (
                  <div className="flex gap-1.5">
                    <input type="text" value={newSubName} onChange={(e) => setNewSubName(e.target.value)} placeholder="Custom sub-category…" className="flex-1 px-3 border text-[14px]" />
                    <button type="button" onClick={handleAddSubSubmit} className="px-3.5 rounded-xl text-[12px] font-bold" style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>Add</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {accounts.length > 1 && (
            <div className={`p-3 space-y-2 ${showCategories ? 'border-t' : ''}`} style={{ borderColor: 'var(--tt-divider)' }}>
              <span className="text-[11px] font-bold uppercase tracking-wider block" style={{ color: 'var(--tt-text-3)' }}>Account</span>
              <div className="flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const active = account === acc.name;
                  return (
                    <button
                      key={acc.name}
                      type="button"
                      onClick={() => setAccount(acc.name)}
                      className="py-1.5 px-3 rounded-xl text-[11.5px] font-bold"
                      style={{
                        backgroundColor: active ? acc.color : 'var(--tt-surface-2)',
                        color: active ? '#FFFFFF' : 'var(--tt-text)',
                      }}
                    >
                      {acc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Inset Group 2: Details iOS Rows */}
      <div className="tt-entry-db-group">
        <div className="tt-entry-db-row">
          <span className="tt-entry-db-label">Date</span>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {[{ label: 'Today', val: today }, { label: 'Yesterday', val: yesterday }].map((d) => (
              <button
                key={d.val}
                type="button"
                onClick={() => setDate(d.val)}
                className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold"
                style={{
                  backgroundColor: date === d.val ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                  color: date === d.val ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
                }}
              >
                {d.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="details-date-btn"
              onClick={triggerCalendar}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold"
              style={{
                backgroundColor: date !== today && date !== yesterday ? 'var(--tt-accent)' : 'var(--tt-surface-2)',
                color: date !== today && date !== yesterday ? 'var(--tt-accent-fg)' : 'var(--tt-text)',
              }}
            >
              <Calendar size={11} /> {date}
            </button>
          </div>
        </div>

        {!hideMerchantAndLocation && (
          <div className="tt-entry-db-row">
            <label className="tt-entry-db-label">Seller</label>
            <input type="text" value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="e.g. Mobil, Cilantro" className="flex-1 min-w-0 text-right bg-transparent outline-none text-[14px]" style={{ border: 0, height: 'auto', minHeight: 0, color: 'var(--tt-text)' }} />
          </div>
        )}

        <div className="tt-entry-db-row">
          <label className="tt-entry-db-label">Note</label>
          <div className="flex-1 min-w-0 text-right">
            <input type="text" value={note} onChange={(e) => { setNote(e.target.value); setNoteEdited(true); }} placeholder="Optional" className="w-full text-right bg-transparent outline-none text-[14px]" style={{ border: 0, height: 'auto', minHeight: 0, color: 'var(--tt-text)' }} />
            {suggestedReason && <div className="text-[10.5px]" style={{ color: 'var(--tt-accent)' }}>Suggested ({suggestedReason})</div>}
          </div>
        </div>

        {!hideMerchantAndLocation && (
          <div className="tt-entry-db-row">
            <span className="tt-entry-db-label inline-flex items-center gap-1"><MapPin size={12} /> Place</span>
            <div className="flex items-center gap-1.5 flex-1 min-w-0 justify-end">
              <input type="text" value={placeText} onChange={(e) => handlePlaceChange(e.target.value)} placeholder="Optional" className="flex-1 min-w-0 text-right bg-transparent outline-none text-[14px]" style={{ border: 0, height: 'auto', minHeight: 0, color: 'var(--tt-text)' }} />
              <button type="button" onClick={handleUseMyLocation} className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0" style={{ backgroundColor: locationRaw ? 'var(--tt-accent-soft)' : 'var(--tt-surface-2)', color: locationRaw ? 'var(--tt-accent)' : 'var(--tt-text)' }}>
                {locationRaw ? 'Pinned' : 'GPS'}
              </button>
              {(locationRaw || placeText) && (
                <button type="button" onClick={() => { setLocationRaw(''); setPlaceText(''); }} aria-label="Clear location" className="w-6 h-6 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Inset Group 3: Edit Actions */}
      {activeEditTarget && (
        <div className="tt-entry-db-group grid grid-cols-2 divide-x" style={{ borderColor: 'var(--tt-divider)' }}>
          <button type="button" onClick={() => { onDuplicateTx(activeEditTarget); onClose(); }} className="py-3 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5" style={{ color: 'var(--tt-accent)' }}>
            <Copy size={14} /> Duplicate
          </button>
          <button type="button" onClick={triggerDelete} className="py-3 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5" style={{ color: confirmDelete ? '#FFFFFF' : 'var(--tt-danger)', backgroundColor: confirmDelete ? '#DC2626' : 'transparent' }}>
            <Trash2 size={14} /> {confirmDelete ? 'Confirm?' : 'Delete'}
          </button>
        </div>
      )}
    </form>
  );
}

/**
 * 4 GENUINELY DIFFERENT Entry Sheet Footers
 */
export function RedesignEntryFooter({
  concept,
  mode,
  setMode,
  isEditingLatched,
  evaluatedAmount,
  txType,
  category,
  subCategory,
  currency,
  primaryLabel,
  handleDetailsPrimary,
  readySelectedRows,
  missingCatIndices,
  addSelectedBtnRef,
  onQuickCommit,
  setEditingQuickIdx,
  requiresCategory = txType === 'expense',
}) {
  const isReady = evaluatedAmount > 0 && (!requiresCategory || Boolean(category && subCategory));
  const missingParts = [];
  if (evaluatedAmount <= 0) missingParts.push('AMOUNT');
  if (requiresCategory && (!category || !subCategory)) missingParts.push('CATEGORY');

  if (concept === 'atelier') {
    const label = isEditingLatched ? 'Update Ledger' : mode === 'details' ? 'Post to Ledger' : primaryLabel;
    return (
      <div
        className="tt-modal-footer sheet-foot px-5 pt-3 shrink-0 flex items-center justify-between gap-3"
        style={{ borderTop: '2px solid var(--tt-text)', paddingBottom: 'max(16px, var(--safe-b, env(safe-area-inset-bottom)))' }}
      >
        {mode === 'keypad' && (
          <>
            {!isEditingLatched ? (
              <button type="button" onClick={() => setMode('quick')} className="text-[11.5px] font-bold uppercase tracking-wider underline" style={{ color: 'var(--tt-text-2)' }}>
                Quick Paste
              </button>
            ) : <span />}
            <button type="button" onClick={() => setMode('details')} className="px-5 py-2.5 text-[12px] font-bold uppercase tracking-wider" style={{ borderRadius: 2, backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>
              Continue →
            </button>
          </>
        )}
        {mode === 'details' && (
          <>
            {!isEditingLatched ? (
              <button type="button" onClick={() => { setEditingQuickIdx(null); setMode('quick'); }} className="text-[11.5px] font-bold uppercase tracking-wider underline" style={{ color: 'var(--tt-text-2)' }}>
                Quick Paste
              </button>
            ) : (
              <span className="tt-mono text-[11px]" style={{ color: 'var(--tt-text-3)' }}>
                {evaluatedAmount > 0 ? `${evaluatedAmount} ${currency}` : '—'}
              </span>
            )}
            <button type="button" onClick={handleDetailsPrimary} className="px-6 py-2.5 text-[12px] font-bold uppercase tracking-wider" style={{ borderRadius: 2, backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>
              {label}
            </button>
          </>
        )}
        {mode === 'quick' && (
          <>
            <button type="button" onClick={() => setMode('keypad')} className="text-[11.5px] font-bold uppercase tracking-wider underline" style={{ color: 'var(--tt-text-2)' }}>
              Keypad
            </button>
            <button
              ref={addSelectedBtnRef}
              type="button"
              disabled={readySelectedRows.length === 0 && missingCatIndices.length === 0}
              onClick={onQuickCommit}
              className="px-5 py-2.5 text-[12px] font-bold uppercase tracking-wider disabled:opacity-40"
              style={{ borderRadius: 2, backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}
            >
              Post Selected ({readySelectedRows.length})
            </button>
          </>
        )}
      </div>
    );
  }

  if (concept === 'slate') {
    const label =
      mode === 'keypad'
        ? '[DETAILS →]'
        : mode === 'quick'
          ? `[COMMIT ${readySelectedRows.length}]`
          : isEditingLatched
            ? '[UPDATE TX]'
            : '[COMMIT TX]';
    const statusText =
      mode === 'quick'
        ? `${readySelectedRows.length} READY`
        : isReady
          ? `READY · ${evaluatedAmount} ${currency}`
          : `MISSING: ${missingParts.join(' / ')}`;
    return (
      <div
        className="tt-modal-footer sheet-foot px-4 pt-2.5 border-t shrink-0 flex items-center justify-between gap-3"
        style={{ paddingBottom: 'max(14px, var(--safe-b, env(safe-area-inset-bottom)))' }}
      >
        <span className="tt-entry-sl-status tt-mono truncate" style={{ color: isReady || mode === 'quick' ? 'var(--tt-ok)' : 'var(--tt-warn)' }}>
          {statusText}
        </span>
        <button
          ref={mode === 'quick' ? addSelectedBtnRef : undefined}
          type="button"
          disabled={mode === 'quick' && readySelectedRows.length === 0 && missingCatIndices.length === 0}
          onClick={mode === 'keypad' ? () => setMode('details') : mode === 'quick' ? onQuickCommit : handleDetailsPrimary}
          className="px-4 py-2 rounded-[6px] tt-mono text-[11.5px] font-extrabold shrink-0 disabled:opacity-40"
          style={{ backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}
        >
          {label}
        </button>
      </div>
    );
  }

  const isSage = concept === 'sage';
  const btnRadius = isSage ? '9999px' : '16px';

  return (
    <div
      className={`tt-modal-footer sheet-foot px-4 pt-2.5 border-t shrink-0 grid gap-2 ${
        mode === 'details' && isEditingLatched ? 'grid-cols-1' : 'grid-cols-4'
      }`}
      style={{ paddingBottom: 'max(16px, var(--safe-b, env(safe-area-inset-bottom)))' }}
    >
      {mode === 'keypad' && (
        <>
          <button type="button" onClick={() => setMode('details')} className="col-span-3 py-3 text-[14px] font-bold flex items-center justify-center gap-1.5" style={{ borderRadius: btnRadius, backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>
            <Check size={16} strokeWidth={2.8} /> Continue to Details
          </button>
          {!isEditingLatched && (
            <button type="button" onClick={() => setMode('quick')} className="col-span-1 py-3 px-1 text-[12px] font-bold border flex items-center justify-center gap-1" style={{ borderRadius: btnRadius, backgroundColor: 'var(--tt-surface-2)', borderColor: 'var(--tt-border)', color: 'var(--tt-text)' }}>
              <Sparkles size={13} style={{ color: 'var(--tt-accent)' }} /> Quick
            </button>
          )}
        </>
      )}
      {mode === 'details' && (
        <>
          <button type="button" onClick={handleDetailsPrimary} className={`${isEditingLatched ? 'col-span-1' : 'col-span-3'} py-3 text-[14px] font-bold`} style={{ borderRadius: btnRadius, backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>
            {primaryLabel}
          </button>
          {!isEditingLatched && (
            <button type="button" onClick={() => { setEditingQuickIdx(null); setMode('quick'); }} className="col-span-1 py-3 px-1 text-[12px] font-bold border flex items-center justify-center gap-1" style={{ borderRadius: btnRadius, backgroundColor: 'var(--tt-surface-2)', borderColor: 'var(--tt-border)', color: 'var(--tt-text)' }}>
              <Sparkles size={13} style={{ color: 'var(--tt-accent)' }} /> Quick
            </button>
          )}
        </>
      )}
      {mode === 'quick' && (
        <>
          <button ref={addSelectedBtnRef} type="button" disabled={readySelectedRows.length === 0 && missingCatIndices.length === 0} onClick={onQuickCommit} className="col-span-3 py-3 text-[14px] font-bold disabled:opacity-40" style={{ borderRadius: btnRadius, backgroundColor: 'var(--tt-accent)', color: 'var(--tt-accent-fg)' }}>
            Add Selected ({readySelectedRows.length})
          </button>
          <button type="button" onClick={() => setMode('keypad')} className="col-span-1 py-3 px-1 text-[12px] font-bold border flex items-center justify-center" style={{ borderRadius: btnRadius, backgroundColor: 'var(--tt-surface-2)', borderColor: 'var(--tt-border)', color: 'var(--tt-text)' }}>
            Keypad
          </button>
        </>
      )}
    </div>
  );
}
