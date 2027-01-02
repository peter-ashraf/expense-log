import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useDragControls } from 'motion/react';
import {
  SlotNumberFlow as NumberFlow,
  appToast as toast,
  scaleDur,
  scaleSpring,
  useAnimSpeed,
} from '../lib/motionConfig';
import {
  X,
  Delete,
  Check,
  Sparkles,
  Calendar,
  MapPin,
  Plus,
  Copy,
  Trash2,
  ArrowLeft,
  Mic,
  ClipboardPaste,
  Layers,
  AlertTriangle,
  Pencil,
} from 'lucide-react';
import { formatAmt, formatEGP, safeEvalMath } from '../lib/helpers';
import {
  billing,
  FUEL_BIG_FILL,
  holdMic,
  installmentCandidates,
  convertFromInstallmentSms,
  parseMessages,
  accountForLast4,
  scheduleMicRelease,
  store,
  suggestNote,
  util,
} from '../lib/bridge';
import { usePaymentSimulator, PaymentSimulatorFields, PaymentSimulatorFooter } from './billing/PaymentSimulatorSheet';
import { getFeeTypeLabel } from '../hooks/useBilling';
import ErrorBoundary from './ErrorBoundary';
import Priv from './Priv';
import CategoryIcon from './CategoryIcon';
import SlidingHighlight from './SlidingHighlight';
import { magicMovePill, sparkleBurst, popElement } from '../lib/quickAnim';
import { isRedesignStyle } from '../lib/styles';
import {
  RedesignEntryHeader,
  RedesignEntryKeypad,
  RedesignEntryDetails,
  RedesignEntryFooter,
} from './RedesignEntryForms';

const SpeechRec =
  typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

const MIC_ERRORS = {
  'not-allowed': 'Microphone access is off for this app. Use your keyboard microphone instead.',
  'service-not-allowed': 'Voice input is unavailable in this web view. Use keyboard dictation instead.',
  'no-speech': 'Did not hear anything. Tap Speak and try again.',
  'audio-capture': 'No microphone was found.',
  network: 'Voice input needs an internet connection.',
};

function useDesktopInput() {
  const q = '(pointer: fine) and (hover: hover)';
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const m = matchMedia(q);
    const h = () => setOn(m.matches);
    h();
    m.addEventListener?.('change', h);
    return () => m.removeEventListener?.('change', h);
  }, []);
  return on;
}

export default function EntrySheet({
  concept,
  open,
  onClose,
  editingTx,
  initialQuickText = '',
  initialQuickMsgs = [],
  onDismissSmsIds,
  activeAccount,
  accounts = [],
  categories = { order: [], map: {} },
  allEntries = [],
  fuelCutoff = FUEL_BIG_FILL,
  fuelVehicles = [],
  fuelVehiclesKey = '',
  currency = 'EGP',
  locCapture = true,
  voiceLang = 'ar-EG',
  onSaveTx,
  onAddMultipleTx,
  onDuplicateTx,
  onDeleteTx,
  installmentsOn = false,
  instThreshold = 5000,
  onConvertInstallments,
  billingCtx = null,
  presetBillingType = '',
  privacyBlur = false,
}) {
  const dragControls = useDragControls();
  const { speedNum, prefersReducedMotion } = useAnimSpeed();
  const [tappedKey, setTappedKey] = useState(null);
  const recRef = useRef(null);
  const quickCatBtnRefs = useRef({});
  const addSelectedBtnRef = useRef(null);

  const [mode, setMode] = useState('keypad'); // 'keypad' | 'details' | 'calendar' | 'quick'
  const [billingType, setBillingType] = useState('purchase'); // 'purchase' | 'payment' | 'refund' | 'fee' | 'cashAdvance'
  const [billingFeeType, setBillingFeeType] = useState('other');
  const [editStatementKey, setEditStatementKey] = useState('');
  const [editManualOverride, setEditManualOverride] = useState(false);
  const editOrigDateAccRef = useRef({ date: '', account: '' });
  const [isEditingLatched, setIsEditingLatched] = useState(false);
  const [latchedEditingTx, setLatchedEditingTx] = useState(null);

  const today = billingCtx?.billingActive ? billing.cairoTodayStr() : util.todayStr();
  const yesterday = billingCtx?.billingActive ? billing.shiftIsoDate(today, -1) : util.shiftDate(today, -1);

  const [txType, setTxType] = useState('expense');
  const [expr, setExpr] = useState('0');
  const [category, setCategory] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [account, setAccount] = useState('');
  const [date, setDate] = useState(today);
  const [seller, setSeller] = useState('');
  const [placeText, setPlaceText] = useState('');
  const [locationRaw, setLocationRaw] = useState('');
  const [note, setNote] = useState('');
  const [noteEdited, setNoteEdited] = useState(false);
  const [suggestedReason, setSuggestedReason] = useState('');

  const [addingCat, setAddingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [addingSub, setAddingSub] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Quick Add state
  const [quickText, setQuickText] = useState('');
  const [selectedQuickIdx, setSelectedQuickIdx] = useState([]);
  const [editingQuickIdx, setEditingQuickIdx] = useState(null);
  const [quickEdits, setQuickEdits] = useState({});
  const [expandedCatIdx, setExpandedCatIdx] = useState(null);
  const [inlineCatPick, setInlineCatPick] = useState('');
  const [missingCatModalOpen, setMissingCatModalOpen] = useState(false);
  const [listening, setListening] = useState(false);

  // Calendar month & return mode
  const [calMonth, setCalMonth] = useState(today.slice(0, 7));
  const [calendarReturnMode, setCalendarReturnMode] = useState('details');
  const initSigRef = useRef('');

  const openCalendar = (returnTo = 'details') => {
    setCalendarReturnMode(returnTo);
    if (date && /^\d{4}-\d{2}/.test(date)) setCalMonth(date.slice(0, 7));
    else setCalMonth(today.slice(0, 7));
    setMode('calendar');
  };

  const stopMic = () => {
    if (recRef.current) {
      try { recRef.current.stop(); } catch { /* ignore */ }
      recRef.current = null;
    }
    setListening(false);
    scheduleMicRelease();
  };

  useEffect(() => {
    if (!open) {
      initSigRef.current = '';
      stopMic();
      return;
    }
    const sig = `${editingTx?.id || 'new'}::${initialQuickText ? 'quick' : ''}::${presetBillingType || ''}`;
    if (initSigRef.current === sig) return;
    initSigRef.current = sig;

    setConfirmDelete(false);
    setAddingCat(false);
    setNewCatName('');
    setAddingSub(false);
    setNewSubName('');
    setSuggestedReason('');
    const defCat = categories.order[0] || '';
    const defSub = (categories.map[defCat] || [])[0] || '';
    const isAllCardsOpen = Boolean(
      billingCtx?.billingActive &&
      !editingTx &&
      !initialQuickText &&
      (activeAccount === 'all' || billingCtx.selectedCardId === 'all')
    );
    const defAcc = isAllCardsOpen
      ? ''
      : activeAccount && activeAccount !== 'all' && accounts.some((a) => a.name === activeAccount)
        ? activeAccount
        : billingCtx?.selectedCard?.accountName && accounts.some((a) => a.name === billingCtx.selectedCard.accountName)
          ? billingCtx.selectedCard.accountName
          : accounts[0]?.name || '';
    const initCat = defCat;
    const initSub = defSub;

    const liveMeta = editingTx
      ? (billingCtx?.ledgerMeta?.[editingTx.id] || editingTx.meta || null)
      : null;
    const initTxType = editingTx ? (editingTx.type === 'income' ? 'income' : 'expense') : (presetBillingType === 'refund' ? 'income' : 'expense');
    const rawEditBillingType = editingTx
      ? (liveMeta?.txType || editingTx.txType || (editingTx.type === 'income' ? 'refund' : 'purchase'))
      : (presetBillingType || 'purchase');
    const initEditBillingType = rawEditBillingType === 'interest' ? 'fee' : rawEditBillingType;
    const initFeeType = liveMeta?.feeType || editingTx?.meta?.feeType || (rawEditBillingType === 'interest' ? 'interest' : 'other');
    const initEditDate = (editingTx && editingTx.date) || today;
    const initEditAcc = (editingTx && editingTx.account) || defAcc;
    const initEditCard = billingCtx?.billingActive && editingTx
      ? billingCtx.cards.find((c) => c.accountName === initEditAcc || c.name === initEditAcc) || null
      : null;
    let initStmtKey = '';
    if (liveMeta?.statementKey && billing.isValidStatementKey(liveMeta.statementKey)) {
      initStmtKey = liveMeta.statementKey;
    } else if (initEditCard && billing.isValidIsoDate(initEditDate)) {
      try {
        initStmtKey = billing.statementFor(initEditDate, initEditCard, billingCtx?.statements).key;
      } catch {
        initStmtKey = '';
      }
    }

    setIsEditingLatched(Boolean(editingTx));
    setLatchedEditingTx(editingTx || null);
    setEditingQuickIdx(null);
    setQuickEdits({});
    setExpandedCatIdx(null);
    setInlineCatPick('');
    setMissingCatModalOpen(false);
    setBillingType(initEditBillingType);
    setBillingFeeType(initFeeType);
    setEditStatementKey(initStmtKey);
    setEditManualOverride(Boolean(liveMeta?.manualStatementOverride));
    editOrigDateAccRef.current = { date: initEditDate, account: initEditAcc };

    if (editingTx) {
      setMode('details');
      setTxType(initTxType);
      setExpr(String(editingTx.origAmount ?? editingTx.amount));
      setCategory(editingTx.category || '');
      setSubCategory(editingTx.subCategory || editingTx.sub || '');
      setAccount(initEditAcc);
      setDate(initEditDate);
      setCalMonth(initEditDate.slice(0, 7));
      const initSeller = String(editingTx.seller || '').trim();
      const initDesc = String(editingTx.note || editingTx.description || '').trim();
      const noteMatchesSeller = Boolean(initSeller && initDesc && initSeller.toLowerCase() === initDesc.toLowerCase());
      setSeller(initSeller);
      const parsedL = util.parseLoc(editingTx.locationRaw);
      setPlaceText(parsedL?.place || '');
      setLocationRaw(editingTx.locationRaw || '');
      setNote(noteMatchesSeller ? '' : initDesc);
      setNoteEdited(!noteMatchesSeller && Boolean(initDesc));
    } else if (initialQuickText) {
      setMode('quick');
      setTxType('expense');
      setExpr('0');
      setCategory(defCat);
      setSubCategory(defSub);
      setAccount(defAcc);
      setDate(today);
      setCalMonth(today.slice(0, 7));
      setSeller('');
      setPlaceText('');
      setLocationRaw('');
      setNote('');
      setNoteEdited(false);
      setQuickText(initialQuickText);
    } else {
      setMode(concept === 'atelier' || concept === 'slate' ? 'details' : 'keypad');
      setTxType(presetBillingType === 'refund' ? 'income' : 'expense');
      setExpr('0');
      setCategory(initCat);
      setSubCategory(initSub);
      setAccount(defAcc);
      setDate(today);
      setCalMonth(today.slice(0, 7));
      setSeller('');
      setPlaceText('');
      setLocationRaw('');
      setNote('');
      setNoteEdited(false);
      setQuickText('');
    }
  }, [open, editingTx, initialQuickText, presetBillingType]);

  const evaluatedAmount = useMemo(() => safeEvalMath(expr), [expr]);
  const hasOperator = /[+\-×÷*/]/.test(expr.slice(1));

  const activeSimCardId = useMemo(() => {
    if (!billingCtx?.billingActive) return 'all';
    const accCard = billingCtx.cards.find((c) => c.accountName === account || c.name === account);
    if (accCard) return accCard.id;
    return billingCtx.selectedCardId && billingCtx.selectedCardId !== 'all' ? billingCtx.selectedCardId : 'all';
  }, [billingCtx?.billingActive, billingCtx?.cards, billingCtx?.selectedCardId, account]);

  const paySimState = usePaymentSimulator({
    billingCtx: billingCtx || { cards: [], byCardId: {}, fmtMoney: (p) => String(billing.fromPiasters(p)), runWithLockGuard: (fn) => { fn(); return { ok: true }; } },
    initialCardId: activeSimCardId,
    onSuccess: onClose,
  });

  useEffect(() => {
    if (open && !isEditingLatched && billingType === 'payment') {
      paySimState.reset(activeSimCardId, evaluatedAmount > 0 ? String(evaluatedAmount) : '', date);
    }
  }, [open, billingType === 'payment']);

  const editCard = useMemo(() => {
    if (!billingCtx?.billingActive || !account) return null;
    return billingCtx.cards.find((c) => c.accountName === account || c.name === account) || null;
  }, [billingCtx?.billingActive, billingCtx?.cards, account]);

  const editAutoStmtKey = useMemo(() => {
    if (!editCard || !billing.isValidIsoDate(date)) return '';
    try {
      return billing.statementFor(date, editCard, billingCtx?.statements).key;
    } catch {
      return '';
    }
  }, [editCard, date, billingCtx?.statements]);

  useEffect(() => {
    if (!open || !isEditingLatched) return;
    const prev = editOrigDateAccRef.current;
    if (prev.date !== date || prev.account !== account) {
      editOrigDateAccRef.current = { date, account };
      setEditManualOverride(false);
      setEditStatementKey(editAutoStmtKey);
    }
  }, [open, isEditingLatched, date, account, editAutoStmtKey]);

  const activeEditStmtKey = editStatementKey || editAutoStmtKey;
  const editCreditTxType = billingType === 'payment' ? 'payment' : 'refund';
  const isEditingCardIncome = Boolean(
    billingCtx?.billingActive && isEditingLatched && mode === 'details' && txType === 'income' && editCard
  );
  const editHint = useMemo(() => {
    if (!isEditingCardIncome) return null;
    return billing.detectCreditHint({ description: note, seller, category, subCategory });
  }, [isEditingCardIncome, note, seller, category, subCategory]);

  const editTargetId = (editingTx || latchedEditingTx)?.id || '';
  const editPreview = useMemo(() => {
    if (!isEditingCardIncome || !editTargetId) return null;
    try {
      return store.previewReviewResolution(editTargetId, {
        txType: editCreditTxType,
        statementKey: activeEditStmtKey || undefined,
        manualStatementOverride: editManualOverride,
        transactionDate: date,
        effectiveDate: editCreditTxType === 'payment' ? date : '',
        amount: evaluatedAmount,
        needsReview: false,
      });
    } catch {
      return null;
    }
  }, [isEditingCardIncome, editTargetId, editCreditTxType, activeEditStmtKey, editManualOverride, date, evaluatedAmount, billingCtx?.ledgerMeta]);

  const isFeeEntry = Boolean(billingCtx?.billingActive && (billingType === 'fee' || billingType === 'interest'));
  const isCashAdvanceEntry = Boolean(billingCtx?.billingActive && billingType === 'cashAdvance');
  const isPaymentEntry = Boolean(billingCtx?.billingActive && billingType === 'payment');
  const isPurchaseEntry = txType === 'expense' && !isFeeEntry && !isCashAdvanceEntry && !isPaymentEntry;
  const cardOnlyBilling = Boolean(billingCtx?.billingActive && ['refund', 'fee', 'cashAdvance'].includes(billingType));
  const detailsAccounts = useMemo(
    () => (cardOnlyBilling ? accounts.filter((a) => a.type !== 'cash') : accounts),
    [cardOnlyBilling, accounts]
  );

  const feeOptions = useMemo(() => {
    const FEE_LABELS = {
      interest: 'Interest charged',
      latePayment: 'Late payment fee',
      overLimit: 'Over-limit fee',
      overlimit: 'Over-limit fee',
      annualFee: 'Annual / renewal fee',
      fxFee: 'FX fee',
      fxMarkup: 'FX markup',
      solidarityInsurance: 'Solidarity insurance',
      stampDuty: 'Stamp duty',
      statementFee: 'Statement / SMS fee',
      smsAlert: 'SMS alert',
      cashAdvanceFee: 'Cash-advance fee',
      eppFee: 'EPP fee / interest',
      installmentFee: 'Installment fee',
      eppEarlySettlementFee: 'EPP early-settlement fee',
      other: 'Other fee',
    };
    const rawFeeTypes = Array.isArray(billing.FEE_TYPES) ? billing.FEE_TYPES : [];
    const out = [];
    const seen = new Set();
    for (const ft of rawFeeTypes) {
      const id = typeof ft === 'string' ? ft : (ft && ft.id ? String(ft.id) : 'other');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const label = (ft && typeof ft === 'object' && ft.label) ? String(ft.label) : (FEE_LABELS[id] || id);
      out.push({ id, label });
    }
    return out;
  }, []);

  // Real smart note suggestion (fuel by vehicle + merchant history via quick.js)
  useEffect(() => {
    if (!open || noteEdited || isEditingLatched || !isPurchaseEntry) {
      setSuggestedReason('');
      return;
    }
    const rawHistory = allEntries.map((e) => e.raw || {
      type: e.type === 'income' ? 'Income' : 'Expense',
      seller: e.seller,
      amount: e.amount,
      sub: e.subCategory,
      description: e.note,
    });
    const sug = suggestNote(
      { seller, amount: evaluatedAmount, sub: subCategory, fuelCutoff, fuelVehicles },
      rawHistory
    );
    if (sug) {
      setNote(sug.note);
      setSuggestedReason(sug.why || '');
    } else {
      setSuggestedReason('');
    }
  }, [open, noteEdited, isEditingLatched, isPurchaseEntry, subCategory, seller, evaluatedAmount, fuelCutoff, fuelVehiclesKey, allEntries]);

  const catNames = categories.order || [];
  const subList = (category && categories.map[category]) || [];

  const handleTypeSwitch = (nextType) => {
    setTxType(nextType);
    if (billingCtx?.billingActive) {
      if (nextType === 'income') {
        setBillingType((prev) => (prev === 'payment' ? 'payment' : 'refund'));
      } else if (nextType === 'expense') {
        setBillingType((prev) => (prev === 'refund' || prev === 'payment' ? 'purchase' : prev));
      }
    }
    if (nextType === 'expense' && !isFeeEntry && !isCashAdvanceEntry && !category && catNames.length) {
      setCategory(catNames[0]);
      setSubCategory((categories.map[catNames[0]] || [])[0] || '');
    }
  };

  const handleKeyPress = (key) => {
    util.haptic(6);
    if (key === 'back') {
      setExpr((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
      return;
    }
    if (['+', '-', '×', '÷'].includes(key)) {
      setExpr((prev) => {
        if (['+', '-', '×', '÷'].includes(prev.slice(-1))) {
          return prev.slice(0, -1) + key;
        }
        return prev + key;
      });
      return;
    }
    if (key === '.') {
      const parts = expr.split(/[+\-×÷]/);
      if (parts[parts.length - 1].includes('.')) return;
      setExpr((prev) => prev + '.');
      return;
    }
    setExpr((prev) => (prev === '0' ? key : prev + key));
  };

  // Desktop: real keyboard instead of the on-screen keypad.
  const sanitizeExpr = (raw) => {
    let v = String(raw).replace(/\*|x/gi, '×').replace(/\//g, '÷').replace(/[^0-9.+\-×÷]/g, '');
    // collapse repeated operators (keep the last) and repeated dots within a number
    v = v.replace(/[+\-×÷]{2,}/g, (m) => m.slice(-1));
    v = v.split(/([+\-×÷])/).map((t) => (/^[0-9.]*$/.test(t) ? t.replace(/\.(?=.*\.)/g, '') : t)).join('');
    return v === '' ? '0' : v.replace(/^0+(?=\d)/, '');
  };

  const handleAmountEnter = () => {
    if (evaluatedAmount <= 0) return;
    if (isPurchaseEntry && (!category || !subCategory)) {
      setMode('details');
      return;
    }
    handleSave();
  };

  const handleUseMyLocation = async () => {
    util.resetGeoDenied();
    toast('Finding your location…');
    const fix = await util.currentLoc(10000);
    if (!fix) {
      toast.error('Could not get your location');
      return;
    }
    const combined = util.fmtLoc({ ...fix, place: placeText.trim() });
    setLocationRaw(combined);
    util.haptic(8);
    toast.success('Location attached');
  };

  const handlePlaceChange = (val) => {
    setPlaceText(val);
    const cur = util.parseLoc(locationRaw);
    setLocationRaw(
      util.fmtLoc({
        place: val,
        ...(cur && Number.isFinite(cur.lat) ? { lat: cur.lat, lon: cur.lon } : {}),
      })
    );
  };

  const handleSave = (e, opts = {}) => {
    if (e && e.preventDefault) e.preventDefault();
    if (evaluatedAmount <= 0) {
      toast.error(`Amount must be greater than 0 ${currency}`);
      return;
    }
    if (isPurchaseEntry && (!category || !subCategory)) {
      toast.error('Pick a category and sub-category');
      return;
    }
    const targetTx = editingTx || latchedEditingTx;
    const isInc = txType === 'income';
    const finalLoc = locationRaw || (placeText.trim() ? util.fmtLoc({ place: placeText.trim() }) : '');
    if (billingCtx?.billingActive && !targetTx) {
      if (!account) {
        toast.error('Select a card or wallet first');
        return false;
      }
      const pickedAcc = accounts.find((a) => a.name === account);
      if (['refund', 'fee', 'cashAdvance'].includes(billingType) && pickedAcc?.type === 'cash') {
        toast.error('Select a credit card for this transaction');
        return false;
      }
    }
    // a card expense bigger than what is left of the card's credit limit: warn, never block (only with a limit set)
    const accNow = accounts.find((a) => a.name === (account || accounts[0]?.name));
    if (!isInc && accNow && accNow.type !== 'cash' && Number(accNow.creditLimit) > 0 && accNow.creditAvail !== null && accNow.creditAvail !== undefined) {
      const prev = targetTx && targetTx.account === accNow.name && targetTx.type === 'expense' && !targetTx.converted ? Number(targetTx.origAmount ?? targetTx.amount) || 0 : 0;
      const extra = Math.round(evaluatedAmount * 100) / 100 - prev;
      if (extra > 0 && extra > accNow.creditAvail) {
        toast.warning(`Over the credit limit: ${accNow.name} has ${Math.max(0, accNow.creditAvail).toLocaleString('en-US')} ${currency} of credit left`, { duration: 6000 });
      }
    }
    const feeLabel = isFeeEntry
      ? getFeeTypeLabel(billingFeeType, billingFeeType === 'interest' ? 'interest' : 'fee')
      : '';
    const billingOpts = billingCtx?.billingActive && accNow && accNow.type !== 'cash'
      ? (isEditingLatched && isInc
          ? {
              ...(accNow.billingCardId ? { cardId: accNow.billingCardId } : {}),
              txType: billingType === 'payment' ? 'payment' : 'refund',
              ...(activeEditStmtKey ? { statementKey: activeEditStmtKey } : {}),
              manualStatementOverride: editManualOverride,
              transactionDate: date,
              effectiveDate: billingType === 'payment' ? date : '',
              needsReview: false,
            }
          : {
              ...(accNow.billingCardId ? { cardId: accNow.billingCardId } : {}),
              txType:
                isFeeEntry
                  ? (billingFeeType === 'interest' ? 'interest' : 'fee')
                  : isCashAdvanceEntry
                    ? 'cashAdvance'
                    : isPaymentEntry
                      ? 'payment'
                      : isInc
                        ? 'refund'
                        : 'purchase',
              ...(isFeeEntry ? { feeType: billingFeeType } : {}),
              transactionDate: date,
              ...(isPaymentEntry ? { effectiveDate: date } : {}),
            })
      : undefined;
    const saved = onSaveTx({
      convertAfter: Boolean(opts.convertAfter),
      id: targetTx?.id,
      type: isInc ? 'Income' : 'Expense',
      amount: Math.round(evaluatedAmount * 100) / 100,
      account: account || accounts[0]?.name || '',
      category: isInc ? 'Income' : (isPurchaseEntry ? category : ''),
      sub: isInc ? 'Income' : (isPurchaseEntry ? subCategory : ''),
      seller: isFeeEntry ? undefined : (seller.trim() || undefined),
      date,
      description: note.trim() || (isFeeEntry ? feeLabel : (seller.trim() || (isCashAdvanceEntry ? 'Cash advance' : ''))),
      location: isFeeEntry ? undefined : (finalLoc || undefined),
      shouldAutoLocate:
        !isFeeEntry &&
        !targetTx &&
        !finalLoc &&
        locCapture &&
        !util.isNonPhysicalOrOnlineEntry(
          { type: isInc ? 'Income' : 'Expense', category, sub: subCategory, seller: seller.trim(), description: note.trim() || seller.trim() },
          billingOpts
        ),
      feeLabel,
      billingOpts,
    });
    if (saved !== false) onClose();
  };

  // "Convert to installments": a card Expense from the installment threshold up (new entries), or any card expense being
  // edited (prominent from the threshold up). A new entry is saved first, then the convert sheet opens for it.
  const activeEditTarget = editingTx || (isEditingLatched ? latchedEditingTx : null);
  const convertOffer = (() => {
    if (!installmentsOn || !onConvertInstallments || txType !== 'expense' || !isPurchaseEntry) return null;
    const t = activeEditTarget;
    if (t) {
      const accObj = accounts.find((a) => a.name === t.account);
      if (t.type !== 'expense' || t.instPlan || !accObj || accObj.type === 'cash') return null;
      const amt = t.origAmount ?? t.amount;
      return { edit: true, big: amt >= instThreshold || Boolean(t.converted), converted: Boolean(t.converted) };
    }
    const accObj = accounts.find((a) => a.name === (account || accounts[0]?.name));
    if (!accObj || accObj.type === 'cash' || !(evaluatedAmount >= instThreshold)) return null;
    return { edit: false, big: true, converted: false };
  })();
  const handleConvertTap = () => {
    if (!convertOffer) return;
    if (convertOffer.edit) { onConvertInstallments(activeEditTarget); return; }
    if (!category || !subCategory) {
      setMode('details');
      toast('Pick a category, then tap Convert to installments');
      return;
    }
    handleSave(null, { convertAfter: true });
  };
  const convertChip = (compact) => convertOffer && (
    <button
      type="button"
      data-testid={convertOffer.edit ? 'convert-installments' : 'convert-installments-new'}
      onClick={handleConvertTap}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full border font-bold active:scale-95 transition-transform ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-[12px]'} ${convertOffer.big ? '' : 'opacity-80'}`}
      style={{
        backgroundColor: convertOffer.big ? 'var(--accent-soft)' : 'var(--bg-pill)',
        borderColor: convertOffer.big ? 'var(--accent)' : 'var(--border-subtle)',
        color: convertOffer.big ? 'var(--accent)' : 'var(--text-secondary)',
      }}
    >
      <Layers size={compact ? 12 : 13} />
      <span>{convertOffer.converted ? 'Installment plan' : convertOffer.edit ? 'Installments' : 'Convert to installments'}</span>
    </button>
  );

  const handleAddCatSubmit = () => {
    const err = store.nameError(newCatName, catNames, ['Income', 'Categories']);
    if (err) {
      toast.error(err);
      return;
    }
    const added = store.addCategory(newCatName);
    setCategory(added);
    setSubCategory('');
    setNewCatName('');
    setAddingCat(false);
    toast.success(`Added category "${added}"`);
  };

  const handleAddSubSubmit = () => {
    if (!category) return;
    const err = store.nameError(newSubName, subList);
    if (err) {
      toast.error(err);
      return;
    }
    const added = store.addSub(category, newSubName);
    setSubCategory(added);
    setNewSubName('');
    setAddingSub(false);
    toast.success(`Added "${added}"`);
  };

  // Calendar grid generation
  const calendarDays = useMemo(() => {
    const [y, m] = calMonth.split('-').map(Number);
    const firstWeekday = new Date(y, m - 1, 1).getDay();
    const totalDays = new Date(y, m, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      cells.push(`${calMonth}-${String(d).padStart(2, '0')}`);
    }
    return {
      label: new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      cells,
    };
  }, [calMonth]);

  const shiftCal = (delta) => {
    const [y, m] = calMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    setCalMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
  };

  // REAL Quick Add parsing via js/quick.js
  const parsedQuickItems = useMemo(() => {
    if (!quickText.trim()) return [];
    const rawHistory = allEntries.map((e) => e.raw || {
      date: e.date,
      type: e.type === 'income' ? 'Income' : 'Expense',
      amount: e.amount,
      category: e.category,
      sub: e.subCategory,
      seller: e.seller,
      description: e.note,
    });
    return parseMessages(quickText, {
      today,
      categories,
      accounts,
      history: rawHistory,
      fuelCutoff,
      fuelVehicles,
    });
  }, [quickText, today, categories, accounts, allEntries, fuelCutoff, fuelVehiclesKey]);

  const quickKey = (item, idx) => `${item?.raw || ''}::${idx}`;

  const effectiveQuickItems = useMemo(
    () =>
      parsedQuickItems.map((item, idx) => {
        const patch = quickEdits[quickKey(item, idx)];
        return patch ? { ...item, ...patch } : item;
      }),
    [parsedQuickItems, quickEdits]
  );

  useEffect(() => {
    setSelectedQuickIdx(
      parsedQuickItems
        .map((r, i) => (r.ready ? i : -1))
        .filter((i) => i >= 0)
    );
  }, [parsedQuickItems]);

  const canQuickAddRow = (r) =>
    Boolean(r.amount) && (r.currency === 'EGP' || !r.currency || r.currency === currency) && (r.type === 'Income' || (r.category && r.sub));

  const readySelectedRows = selectedQuickIdx
    .map((i) => effectiveQuickItems[i])
    .filter((r) => r && canQuickAddRow(r));

  const missingCatIndices = effectiveQuickItems
    .map((r, i) => (!r.installment && r.amount && (r.currency === 'EGP' || !r.currency || r.currency === currency) && r.type !== 'Income' && (!r.category || !r.sub) ? i : -1))
    .filter((i) => i >= 0);

  const dismissSmsForRows = (rowsOrAll) => {
    if (!onDismissSmsIds || !initialQuickMsgs.length) return;
    const ids =
      rowsOrAll === 'all'
        ? initialQuickMsgs.map((m) => m.id)
        : initialQuickMsgs
            .filter((m) => rowsOrAll.some((r) => r.raw && m.text.includes(r.raw)))
            .map((m) => m.id);
    if (ids.length) onDismissSmsIds(ids);
  };

  const toQuickPayload = (r, allowBlank = false) => {
    const defAcc = accounts[0]?.name || '';
    const isInc = r.type === 'Income';
    return {
      date: r.date || today,
      description: r.description || r.seller || '',
      seller: r.seller || '',
      amount: r.amount,
      type: r.type || 'Expense',
      category: isInc ? 'Income' : r.category || (allowBlank ? '' : ''),
      sub: isInc ? 'Income' : r.sub || (allowBlank ? '' : ''),
      account: r.account || defAcc,
      location: (r.source === 'sms' || util.isNonPhysicalOrOnlineEntry(r)) ? '' : (r.location || ''),
    };
  };

  const commitQuickRows = (rows, { allowBlank = false, dismissAll = false } = {}) => {
    if (!rows.length) return;
    onAddMultipleTx(rows.map((r) => toQuickPayload(r, allowBlank)));
    const totalNonInst = effectiveQuickItems.filter((r) => !r.installment).length;
    const closingAll = dismissAll || rows.length >= totalNonInst;
    dismissSmsForRows(closingAll ? 'all' : rows);
    if (closingAll) {
      onClose();
      return;
    }
    setQuickText((prev) => {
      let next = prev;
      for (const r of rows) {
        if (r.raw) next = next.replace(r.raw, '');
      }
      return next.replace(/\n{3,}/g, '\n\n').trim();
    });
    setQuickEdits({});
    setExpandedCatIdx(null);
  };

  const applyInlineCategory = (idx, cat, sub, fromEl = null) => {
    const item = effectiveQuickItems[idx];
    if (!item) return;
    setQuickEdits((prev) => ({
      ...prev,
      [quickKey(item, idx)]: { ...(prev[quickKey(item, idx)] || {}), category: cat, sub },
    }));
    setSelectedQuickIdx((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
    setExpandedCatIdx(null);
    setInlineCatPick('');
    const targetBtn = quickCatBtnRefs.current[idx];
    if (fromEl && targetBtn) {
      magicMovePill(fromEl, targetBtn, `${cat} › ${sub}`).then(() => {
        sparkleBurst(targetBtn, 9);
        popElement(addSelectedBtnRef.current);
      });
    } else {
      popElement(addSelectedBtnRef.current);
    }
  };

  const handlePasteQuick = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt || !txt.trim()) {
        toast.info('Clipboard is empty');
        return;
      }
      setQuickText((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n\n${txt.trim()}` : txt.trim()));
    } catch {
      toast.error('Long-press inside the box and tap Paste');
    }
  };

  const handleMic = async () => {
    if (!SpeechRec) return;
    if (listening) {
      stopMic();
      return;
    }
    setListening(true);
    await holdMic();
    try {
      const r = new SpeechRec();
      r.lang = voiceLang;
      r.interimResults = true;
      r.continuous = false;
      const base = quickText.trim() ? `${quickText.replace(/\s+$/, '')} ` : '';
      r.onresult = (ev) => {
        let t = '';
        for (let i = 0; i < ev.results.length; i++) {
          t += (i ? ' ' : '') + ev.results[i][0].transcript.trim();
        }
        setQuickText(base + t);
      };
      r.onerror = (ev) => {
        toast.error(MIC_ERRORS[ev.error] || 'Voice input stopped');
        setListening(false);
      };
      r.onend = () => {
        recRef.current = null;
        setListening(false);
        scheduleMicRelease();
      };
      recRef.current = r;
      r.start();
      util.haptic(8);
    } catch {
      setListening(false);
      toast.error(MIC_ERRORS['service-not-allowed']);
    }
  };

  const isDesktop = useDesktopInput();
  const amountInputRef = useRef(null);
  const keyStateRef = useRef({});
  keyStateRef.current = { mode, handleSave, handleAmountEnter, onClose };

  const isRedesign = isRedesignStyle(concept);

  useEffect(() => {
    if (open && isDesktop && (mode === 'keypad' || (isRedesign && mode === 'details' && !editingTx && (concept === 'atelier' || concept === 'slate' || concept === 'sage')))) {
      const t = setTimeout(() => amountInputRef.current?.focus({ preventScroll: true }), 60);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, isDesktop, mode, isRedesign, editingTx, concept]);

  useEffect(() => {
    if (!open || !isDesktop) return undefined;
    const onKey = (e) => {
      const st = keyStateRef.current;
      const el = document.activeElement;
      const typing =
        el && (el.tagName === 'TEXTAREA' || el.isContentEditable ||
          (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'submit'].includes(el.type)));
      if (e.key === 'Escape') {
        if (typing && el !== amountInputRef.current && el.tagName !== 'INPUT') return;
        e.preventDefault();
        st.onClose();
        return;
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && st.mode === 'details') {
        e.preventDefault();
        st.handleSave();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' && el && el.tagName === 'BUTTON') return;
      if (e.key === 'Enter' && st.mode === 'details') {
        e.preventDefault();
        st.handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isDesktop]);

  const headerTitle =
    mode === 'calendar'
      ? 'Select Date'
      : mode === 'quick'
        ? 'Quick Add'
        : isEditingLatched
          ? 'Edit Transaction'
          : 'New Transaction';

  const showBackButton = mode === 'calendar' || (mode === 'details' && !isEditingLatched);
  const handleBack = () => {
    if (mode === 'calendar') setMode(calendarReturnMode);
    else if (mode === 'details' && editingQuickIdx !== null) {
      setEditingQuickIdx(null);
      setMode('quick');
    } else if (mode === 'details' && !isEditingLatched) setMode('keypad');
  };


  return (
    <AnimatePresence>
      {open && (
        <div className="tt-modal-overlay fixed inset-0 z-50 flex flex-col justify-end items-center pointer-events-auto">
          {/* Sibling 1: Scrim */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.34, ease: [0.32, 0.72, 0, 1] }}
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Sibling 2: Solid Sheet slides up/down cleanly inside centered column */}
          <motion.div
            initial={{ y: '105%' }}
            animate={{ y: 0 }}
            exit={{ y: '105%' }}
            transition={
              prefersReducedMotion
                ? { duration: 0.15 }
                : scaleSpring({ type: 'spring', stiffness: 380, damping: 30 }, speedNum)
            }
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.14, bottom: 0.75 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 95 || info.velocity.y > 420) onClose();
            }}
            onClick={(e) => e.stopPropagation()}
            className={`tt-modal-sheet bl-fixed-sheet ${isRedesign && concept === 'slate' ? 'is-slate-entry' : ''} relative z-10 w-full max-w-[480px] rounded-t-[30px] border-t shadow-2xl`}
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
            }}
          >
            {/* Drag Handle + Header (ONLY top strip initiates drag) */}
            {isRedesign ? (
              <RedesignEntryHeader
                concept={concept}
                mode={mode}
                setMode={setMode}
                isEditingLatched={isEditingLatched}
                showBackButton={showBackButton}
                handleBack={handleBack}
                txType={txType}
                handleTypeSwitch={handleTypeSwitch}
                headerTitle={headerTitle}
                onClose={onClose}
                dragControls={dragControls}
                hideTypeToggle={isFeeEntry || isCashAdvanceEntry}
              />
            ) : (
            <div
              onPointerDown={(e) => {
                if (!e.target.closest('button')) dragControls.start(e);
              }}
              className="tt-modal-header sheet-top px-4 pt-2.5 pb-2.5 border-b shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="tt-modal-grabber w-10 h-1 rounded-full mx-auto mb-2.5"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
              <div className="grid grid-cols-[72px_1fr_72px] items-center gap-2">
                <div className="flex items-center">
                  {showBackButton && (
                    <button
                      type="button"
                      onClick={handleBack}
                      className="inline-flex items-center gap-1 text-[12px] font-bold px-2.5 py-1 rounded-full active:scale-95 transition-transform"
                      style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}
                    >
                      <ArrowLeft size={13} />
                      <span>Back</span>
                    </button>
                  )}
                </div>

                <h3
                  className="font-display text-[15px] font-bold text-center truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {headerTitle}
                </h3>

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-7 h-7 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                    style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                    aria-label="Close sheet"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            </div>
            )}

            {/* Body */}
            <div
              className={`tt-modal-body bl-fixed-sheet-body scroll-fade-y scroll-fade-compact px-4 py-3 ${
                mode === 'calendar' ? 'pb-[max(20px,var(--safe-b,env(safe-area-inset-bottom)))]' : ''
              }`}
            >
              {billingCtx?.billingActive && !isEditingLatched && mode !== 'quick' && mode !== 'calendar' && (() => {
                const billingTypes = [
                  { id: 'purchase', label: 'Purchase' },
                  { id: 'payment', label: 'Payment' },
                  { id: 'refund', label: 'Refund' },
                  { id: 'fee', label: 'Fee / Interest' },
                  { id: 'cashAdvance', label: 'Cash Advance' },
                ];
                const handleSelectBillingType = (id) => {
                  setBillingType(id);
                  if (id === 'refund') {
                    setTxType('income');
                  } else if (id === 'purchase' || id === 'fee' || id === 'cashAdvance') {
                    setTxType('expense');
                    if (id === 'purchase' && !category && catNames.length) {
                      setCategory(catNames[0]);
                      setSubCategory((categories.map[catNames[0]] || [])[0] || '');
                    }
                  }
                };
                const pickedAccObj = accounts.find((a) => a.name === account);
                const cardOnly = ['refund', 'fee', 'cashAdvance'].includes(billingType);
                const eligibleAccounts = cardOnly ? accounts.filter((a) => a.type !== 'cash') : accounts;
                const needsCardPick =
                  billingType !== 'payment' &&
                  (!account || (cardOnly && pickedAccObj?.type === 'cash'));
                const showCardPicker =
                  billingType !== 'payment' &&
                  (needsCardPick || ((activeAccount === 'all' || billingCtx.selectedCardId === 'all') && eligibleAccounts.length > 0));
                const activeCard =
                  billingCtx.cards.find((c) => c.accountName === account || c.name === account) ||
                  billingCtx.cards[0] ||
                  null;
                const caFeeP =
                  billingType === 'cashAdvance' && evaluatedAmount > 0 && activeCard
                    ? billing.computeCashAdvanceFee(billing.toPiasters(evaluatedAmount), activeCard)
                    : 0;

                return (
                  <div className="space-y-2.5 mb-3">
                    <div
                      className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                      data-testid="entry-billing-type-bar"
                    >
                      {billingTypes.map((bt) => {
                        const active = billingType === bt.id;
                        return (
                          <button
                            key={bt.id}
                            type="button"
                            data-testid={`entry-btype-${bt.id}`}
                            onClick={() => handleSelectBillingType(bt.id)}
                            className="shrink-0 px-2.5 py-1.5 rounded-full text-[11.5px] font-bold border transition-colors active:scale-95"
                            style={{
                              backgroundColor: active ? 'var(--bl-accent, var(--accent))' : 'var(--bg-pill)',
                              borderColor: active ? 'var(--bl-accent, var(--accent))' : 'var(--border-subtle)',
                              color: active ? 'var(--bl-accent-fg, var(--accent-fg))' : 'var(--text-secondary)',
                            }}
                          >
                            {bt.label}
                          </button>
                        );
                      })}
                    </div>

                    <ErrorBoundary
                      compact
                      title="Could not display this form tab"
                      resetKeys={[billingType, mode, open]}
                      onClose={onClose}
                    >
                      {billingType === 'payment' && (
                        <PaymentSimulatorFields
                          simState={paySimState}
                          billingCtx={billingCtx}
                          currency={currency}
                          privacyBlur={privacyBlur}
                          onChangeDate={(nextDate) => {
                            if (nextDate && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                              setDate(nextDate);
                              setCalMonth(nextDate.slice(0, 7));
                            }
                          }}
                          onChangeAmount={(nextAmt) => {
                            if (nextAmt != null && nextAmt !== '') setExpr(sanitizeExpr(nextAmt));
                          }}
                        />
                      )}

                      {showCardPicker && (
                        <div
                          className="rounded-xl p-2.5 border space-y-1.5"
                          data-testid="entry-card-picker"
                          style={{
                            backgroundColor: needsCardPick ? 'var(--bl-warn-soft, rgba(245,158,11,0.12))' : 'var(--bg-card)',
                            borderColor: needsCardPick ? 'var(--bl-warn, #D97706)' : 'var(--border-subtle)',
                          }}
                        >
                          <div className="text-[11px] font-bold" style={{ color: needsCardPick ? 'var(--bl-warn, #D97706)' : 'var(--text-secondary)' }}>
                            {!account ? 'Pick a card first' : cardOnly ? 'Select a credit card for this entry' : 'Card / wallet'}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {eligibleAccounts.map((acc) => {
                              const active = account === acc.name;
                              return (
                                <button
                                  key={acc.name}
                                  type="button"
                                  onClick={() => setAccount(acc.name)}
                                  className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                                  style={{
                                    backgroundColor: active ? 'var(--bl-accent, var(--accent))' : 'var(--bg-sheet)',
                                    borderColor: active ? 'var(--bl-accent, var(--accent))' : 'var(--border-strong)',
                                    color: active ? 'var(--bl-accent-fg, var(--accent-fg))' : 'var(--text-primary)',
                                  }}
                                >
                                  {acc.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {billingType === 'refund' && (
                        <div
                          className="rounded-xl px-3 py-2 text-[11.5px] leading-snug"
                          style={{ backgroundColor: 'var(--bl-accent-soft, var(--accent-soft))', color: 'var(--bl-text, var(--text-primary))' }}
                        >
                          Balance credit (not a payment) — reduces your open cycle balance, never satisfies minimum due.
                        </div>
                      )}

                      {billingType === 'fee' && (
                        <div className="flex flex-wrap gap-1.5" data-testid="entry-fee-type-picker">
                          {feeOptions.map((ft) => {
                            const active = billingFeeType === ft.id;
                            return (
                              <button
                                key={ft.id}
                                type="button"
                                data-testid={`fee-pill-${ft.id}`}
                                onClick={() => {
                                  setBillingFeeType(ft.id);
                                  if (!noteEdited) setNote(ft.label);
                                }}
                                className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                                style={{
                                  backgroundColor: active ? 'var(--bl-accent-soft, var(--accent-soft))' : 'var(--bg-card)',
                                  borderColor: active ? 'var(--bl-accent, var(--accent))' : 'var(--border-subtle)',
                                  color: active ? 'var(--bl-accent, var(--accent))' : 'var(--text-secondary)',
                                }}
                              >
                                {ft.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {billingType === 'cashAdvance' && (
                        <div
                          className="rounded-xl px-3 py-2 text-[11.5px] leading-snug space-y-0.5"
                          style={{ backgroundColor: 'var(--bl-warn-soft, rgba(245,158,11,0.12))', color: 'var(--bl-text, var(--text-primary))' }}
                        >
                          <div className="font-bold flex items-center gap-1" style={{ color: 'var(--bl-warn, #D97706)' }}>
                            <AlertTriangle size={12} /> Cash advance fee &amp; daily interest
                          </div>
                          <div>
                            Est. fee: <b className="bl-num"><Priv on={privacyBlur}>{billingCtx.fmtMoney(caFeeP)}</Priv></b> ({activeCard?.cashAdvanceFeePercent ?? 4}% / min{' '}
                            <Priv on={privacyBlur}>{billingCtx.fmtMoney(activeCard?.cashAdvanceFeeMin ?? 4000)}</Priv>)
                          </div>
                          <div style={{ color: 'var(--text-secondary)' }}>
                            {activeCard?.monthlyInterestRate ?? 3.99}%/mo accrues daily from posting date — no grace period.
                          </div>
                        </div>
                      )}
                    </ErrorBoundary>
                  </div>
                );
              })()}

              {/* Keypad Date Bar — lets users pick a date BEFORE Continue to Details on every non-payment tab */}
              {mode === 'keypad' && !(billingCtx?.billingActive && !isEditingLatched && billingType === 'payment') && (
                <div
                  data-testid="keypad-date-bar"
                  className="mb-2.5 flex items-center justify-between gap-2 flex-wrap px-2.5 py-1.5 rounded-2xl border"
                  style={{
                    backgroundColor: 'var(--tt-surface-2, var(--bg-pill))',
                    borderColor: 'var(--tt-border, var(--border-subtle))',
                  }}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider shrink-0" style={{ color: 'var(--tt-text-3, var(--text-secondary))' }}>
                    Date
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {[
                      { label: 'Today', val: today, testId: 'keypad-date-today' },
                      { label: 'Yesterday', val: yesterday, testId: 'keypad-date-yesterday' },
                    ].map((d) => {
                      const active = date === d.val;
                      return (
                        <button
                          key={d.val}
                          type="button"
                          data-testid={d.testId}
                          onClick={() => {
                            setDate(d.val);
                            setCalMonth(d.val.slice(0, 7));
                          }}
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                          style={{
                            backgroundColor: active ? 'var(--tt-accent, var(--accent))' : 'var(--tt-surface, var(--bg-card))',
                            color: active ? 'var(--tt-accent-fg, var(--accent-fg))' : 'var(--tt-text, var(--text-primary))',
                          }}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      data-testid="keypad-date-btn"
                      onClick={() => openCalendar('keypad')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold"
                      style={{
                        backgroundColor: date !== today && date !== yesterday ? 'var(--tt-accent, var(--accent))' : 'var(--tt-surface, var(--bg-card))',
                        color: date !== today && date !== yesterday ? 'var(--tt-accent-fg, var(--accent-fg))' : 'var(--tt-text, var(--text-primary))',
                      }}
                    >
                      <Calendar size={11} />
                      <span>{date}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODE 1: KEYPAD */}
              {mode === 'keypad' && !(billingCtx?.billingActive && !isEditingLatched && billingType === 'payment') && isRedesign && (
                <RedesignEntryKeypad
                  concept={concept}
                  txType={txType}
                  handleTypeSwitch={handleTypeSwitch}
                  expr={expr}
                  setExpr={setExpr}
                  evaluatedAmount={evaluatedAmount}
                  hasOperator={hasOperator}
                  currency={currency}
                  isDesktop={isDesktop}
                  amountInputRef={amountInputRef}
                  sanitizeExpr={sanitizeExpr}
                  handleAmountEnter={handleAmountEnter}
                  handleKeyPress={handleKeyPress}
                  tappedKey={tappedKey}
                  setTappedKey={setTappedKey}
                  prefersReducedMotion={prefersReducedMotion}
                  convertOffer={convertOffer}
                  convertChip={convertChip}
                  hideTypeToggle={isFeeEntry || isCashAdvanceEntry}
                />
              )}
              {mode === 'keypad' && !(billingCtx?.billingActive && !isEditingLatched && billingType === 'payment') && !isRedesign && (
                <div className="space-y-3">
                  {!(isFeeEntry || isCashAdvanceEntry) && (
                    <SlidingHighlight
                    activeKey={txType}
                    onSelect={handleTypeSwitch}
                    activeTextColor="var(--accent-fg)"
                    className="grid grid-cols-2 p-1 rounded-2xl border max-w-[230px] mx-auto"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    pillClassName="rounded-[11px]"
                    pillStyle={{
                      backgroundColor: txType === 'income' ? 'var(--positive)' : 'var(--accent)',
                    }}
                  >
                    {[
                      { id: 'expense', label: 'Expense' },
                      { id: 'income', label: 'Income' },
                    ].map((t) => {
                      const active = txType === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          data-hl={t.id}
                          onClick={() => handleTypeSwitch(t.id)}
                          className="relative py-1.5 text-[12px] font-bold rounded-[11px] z-10 transition-colors"
                          style={{ color: active ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </SlidingHighlight>
                  )}

                  {isDesktop && (
                    <div className="py-2 text-center">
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
                        className="w-full max-w-[280px] text-center bg-transparent outline-none font-display text-[42px] font-extrabold tabular-nums border-b-2"
                        style={{
                          color: txType === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                          borderColor: 'var(--border-strong)',
                        }}
                      />
                      <div className="h-5 mt-1 text-[13px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {hasOperator ? `= ${evaluatedAmount} ${currency}` : `${currency} · type amount or math (900/3), Enter to save`}
                      </div>
                    </div>
                  )}
                  {!isDesktop && (
                  <div className="py-2 text-center">
                    <div className="h-5 text-[13px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {hasOperator ? expr : 'Enter amount or math (e.g. 900 ÷ 3)'}
                    </div>
                    <div className="inline-flex items-baseline gap-1.5 mt-1 px-4 py-1 rounded-2xl">
                      <span
                        className="font-display text-[42px] font-extrabold leading-none tabular-nums"
                        style={{
                          color: txType === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                        }}
                      >
                        <NumberFlow value={evaluatedAmount} format={{ maximumFractionDigits: 2 }} />
                      </span>
                      <span className="text-[14px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                        {currency}
                      </span>
                    </div>
                  </div>

                  )}

                  {convertOffer && <div className="flex justify-center -mt-1">{convertChip(false)}</div>}

                  {/* Tactile Calculator Keypad (touch devices only) */}
                  {!isDesktop && (
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {[
                      '7', '8', '9', '÷',
                      '4', '5', '6', '×',
                      '1', '2', '3', '-',
                      '.', '0', 'back', '+',
                    ].map((k) => {
                      const isOp = ['÷', '×', '-', '+'].includes(k);
                      return (
                        <motion.button
                          key={k}
                          type="button"
                          whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                          onClick={() => {
                            if (!prefersReducedMotion) {
                              setTappedKey(k);
                              setTimeout(() => setTappedKey((cur) => (cur === k ? null : cur)), 180);
                            }
                            handleKeyPress(k);
                          }}
                          className="h-12 rounded-2xl text-[18px] font-bold flex items-center justify-center border transition-colors"
                          style={{
                            backgroundColor: isOp ? 'var(--accent-soft)' : 'var(--bg-card)',
                            borderColor:
                              tappedKey === k
                                ? 'var(--accent)'
                                : 'var(--border-subtle)',
                            boxShadow:
                              tappedKey === k
                                ? '0 0 0 2px color-mix(in srgb, var(--accent) 28%, transparent)'
                                : undefined,
                            color: isOp ? 'var(--accent)' : 'var(--text-primary)',
                          }}
                        >
                          {k === 'back' ? <Delete size={18} /> : k}
                        </motion.button>
                      );
                    })}
                  </div>
                  )}
                </div>
              )}

              {/* MODE 2: DETAILS */}
              {isEditingCardIncome && (
                <div
                  data-testid="edit-card-income-panel"
                  className="mb-3 rounded-2xl border p-3 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--bl-surface-2, var(--bg-card))',
                    borderColor: 'var(--bl-border-strong, var(--border-subtle))',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-text-3, var(--text-muted))' }}>
                      Credit card type
                    </span>
                    <div className="inline-flex rounded-full p-0.5 border" style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--bl-border, var(--border-subtle))' }}>
                      <button
                        type="button"
                        data-testid="edit-txtype-refund"
                        aria-pressed={editCreditTxType === 'refund'}
                        onClick={() => setBillingType('refund')}
                        className="px-3 py-1 rounded-full text-[11px] font-bold transition-colors"
                        style={{
                          backgroundColor: editCreditTxType === 'refund' ? 'var(--bl-accent, var(--accent))' : 'transparent',
                          color: editCreditTxType === 'refund' ? 'var(--bl-accent-fg, var(--accent-fg))' : 'var(--bl-text-2, var(--text-secondary))',
                        }}
                      >
                        Refund
                      </button>
                      <button
                        type="button"
                        data-testid="edit-txtype-payment"
                        aria-pressed={editCreditTxType === 'payment'}
                        onClick={() => setBillingType('payment')}
                        className="px-3 py-1 rounded-full text-[11px] font-bold transition-colors"
                        style={{
                          backgroundColor: editCreditTxType === 'payment' ? 'var(--bl-ok, #10B981)' : 'transparent',
                          color: editCreditTxType === 'payment' ? '#ffffff' : 'var(--bl-text-2, var(--text-secondary))',
                        }}
                      >
                        Card payment
                      </button>
                    </div>
                  </div>

                  {editHint && editHint !== editCreditTxType && (
                    <div
                      data-testid="edit-credit-hint-warning"
                      className="rounded-xl px-2.5 py-2 text-[11px] flex items-center justify-between gap-2 border"
                      style={{
                        backgroundColor: 'var(--bl-warn-soft, rgba(245,158,11,0.12))',
                        borderColor: 'var(--bl-warn, #D97706)',
                        color: 'var(--bl-warn, #D97706)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <AlertTriangle size={12} className="shrink-0" />
                        <span>Looks like a <b>{editHint === 'payment' ? 'card payment' : 'refund'}</b>.</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setBillingType(editHint)}
                        className="px-2.5 py-1 rounded-full text-[10.5px] font-bold shrink-0"
                        style={{ backgroundColor: 'var(--bl-warn, #D97706)', color: '#111827' }}
                      >
                        Switch
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-[11px] min-w-0" style={{ color: 'var(--bl-text-2, var(--text-secondary))' }}>
                      Statement:{' '}
                      <b className="bl-num" style={{ color: 'var(--bl-text, var(--text-primary))' }}>
                        {activeEditStmtKey || '—'}
                      </b>
                      <span className="ml-1 text-[10px]" style={{ color: 'var(--bl-text-3, var(--text-muted))' }}>
                        ({editManualOverride ? 'manual' : 'auto'})
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-testid="edit-stmt-prev"
                        disabled={!activeEditStmtKey}
                        onClick={() => {
                          if (!activeEditStmtKey) return;
                          setEditStatementKey(billing.addMonthsKey(activeEditStmtKey, -1));
                          setEditManualOverride(true);
                        }}
                        className="px-2 py-1 rounded-full text-[10.5px] font-bold border disabled:opacity-40"
                        style={{ borderColor: 'var(--bl-border-strong, var(--border-strong))', backgroundColor: 'var(--bg-sheet)', color: 'var(--bl-text, var(--text-primary))' }}
                      >
                        Prev
                      </button>
                      {editManualOverride && (
                        <button
                          type="button"
                          data-testid="edit-stmt-auto"
                          onClick={() => {
                            setEditManualOverride(false);
                            setEditStatementKey(editAutoStmtKey);
                          }}
                          className="px-2 py-1 rounded-full text-[10.5px] font-bold border"
                          style={{ borderColor: 'var(--bl-accent, var(--accent))', backgroundColor: 'var(--bl-accent-soft, var(--accent-soft))', color: 'var(--bl-accent, var(--accent))' }}
                        >
                          Auto
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="edit-stmt-next"
                        disabled={!activeEditStmtKey}
                        onClick={() => {
                          if (!activeEditStmtKey) return;
                          setEditStatementKey(billing.addMonthsKey(activeEditStmtKey, 1));
                          setEditManualOverride(true);
                        }}
                        className="px-2 py-1 rounded-full text-[10.5px] font-bold border disabled:opacity-40"
                        style={{ borderColor: 'var(--bl-border-strong, var(--border-strong))', backgroundColor: 'var(--bg-sheet)', color: 'var(--bl-text, var(--text-primary))' }}
                      >
                        Next
                      </button>
                    </div>
                  </div>

                  {editPreview && editPreview.cards && editPreview.cards[0] && (() => {
                    const cp = editPreview.cards[0];
                    const hasLock = (editPreview.lockedItems || []).length > 0;
                    const delta = cp.delta?.dueNext || 0;
                    return (
                      <div
                        data-testid="edit-due-next-preview"
                        className="rounded-xl px-2.5 py-2 text-[11px] flex items-center justify-between gap-2 border"
                        style={{
                          backgroundColor: hasLock ? 'var(--bl-warn-soft, rgba(245,158,11,0.12))' : 'var(--bg-sheet)',
                          borderColor: hasLock ? 'var(--bl-warn, #D97706)' : 'var(--bl-border, var(--border-subtle))',
                        }}
                      >
                        <div className="min-w-0">
                          <div style={{ color: 'var(--bl-text-3, var(--text-muted))' }}>Due Next preview</div>
                          <div className="bl-num font-bold">
                            <Priv on={privacyBlur} mask="••••">{billingCtx.fmtMoney(cp.before.dueNext)}</Priv>
                            {' → '}
                            <Priv on={privacyBlur} mask="••••">{billingCtx.fmtMoney(cp.after.dueNext)}</Priv>
                          </div>
                          {hasLock && (
                            <div className="text-[10px] font-semibold mt-0.5" style={{ color: 'var(--bl-warn, #D97706)' }}>
                              Statement {editPreview.lockedItems[0].statementKey} is locked — saving will prompt to re-open.
                            </div>
                          )}
                        </div>
                        <span
                          className="bl-num text-[11px] font-extrabold px-2 py-0.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: delta < 0 ? 'rgba(16,185,129,0.14)' : delta > 0 ? 'rgba(245,158,11,0.14)' : 'var(--bg-pill)',
                            color: delta < 0 ? 'var(--bl-ok, #10B981)' : delta > 0 ? 'var(--bl-warn, #D97706)' : 'var(--bl-text-2, var(--text-secondary))',
                          }}
                        >
                          <Priv on={privacyBlur} mask="•••">
                            {delta === 0 ? 'No change' : `${delta > 0 ? '+' : '−'}${billingCtx.fmtMoney(Math.abs(delta))}`}
                          </Priv>
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              {billingCtx?.billingActive && isEditingLatched && mode === 'details' && isFeeEntry && (
                <div
                  data-testid="edit-fee-type-panel"
                  className="mb-3 rounded-2xl border p-3 space-y-2"
                  style={{
                    backgroundColor: 'var(--bl-surface-2, var(--bg-card))',
                    borderColor: 'var(--bl-border-strong, var(--border-subtle))',
                  }}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-text-3, var(--text-muted))' }}>
                    Fee / Interest type
                  </div>
                  <div className="flex flex-wrap gap-1.5" data-testid="entry-fee-type-picker">
                    {feeOptions.map((ft) => {
                      const active = billingFeeType === ft.id;
                      return (
                        <button
                          key={ft.id}
                          type="button"
                          data-testid={`fee-pill-${ft.id}`}
                          onClick={() => {
                            setBillingFeeType(ft.id);
                            if (!noteEdited) setNote(ft.label);
                          }}
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                          style={{
                            backgroundColor: active ? 'var(--bl-accent-soft, var(--accent-soft))' : 'var(--bg-sheet)',
                            borderColor: active ? 'var(--bl-accent, var(--accent))' : 'var(--border-subtle)',
                            color: active ? 'var(--bl-accent, var(--accent))' : 'var(--text-secondary)',
                          }}
                        >
                          {ft.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {mode === 'details' && !(billingCtx?.billingActive && !isEditingLatched && billingType === 'payment') && isRedesign && (
                <RedesignEntryDetails
                  concept={concept}
                  txType={txType}
                  handleTypeSwitch={handleTypeSwitch}
                  expr={expr}
                  setExpr={setExpr}
                  sanitizeExpr={sanitizeExpr}
                  evaluatedAmount={evaluatedAmount}
                  hasOperator={hasOperator}
                  currency={currency}
                  amountInputRef={amountInputRef}
                  setMode={setMode}
                  catNames={catNames}
                  category={category}
                  setCategory={setCategory}
                  subList={subList}
                  subCategory={subCategory}
                  setSubCategory={setSubCategory}
                  categories={categories}
                  addingCat={addingCat}
                  setAddingCat={setAddingCat}
                  newCatName={newCatName}
                  setNewCatName={setNewCatName}
                  handleAddCatSubmit={handleAddCatSubmit}
                  addingSub={addingSub}
                  setAddingSub={setAddingSub}
                  newSubName={newSubName}
                  setNewSubName={setNewSubName}
                  handleAddSubSubmit={handleAddSubSubmit}
                  date={date}
                  setDate={setDate}
                  today={today}
                  yesterday={yesterday}
                  accounts={detailsAccounts}
                  account={account}
                  setAccount={setAccount}
                  seller={seller}
                  setSeller={setSeller}
                  note={note}
                  setNote={setNote}
                  setNoteEdited={setNoteEdited}
                  suggestedReason={suggestedReason}
                  placeText={placeText}
                  handlePlaceChange={handlePlaceChange}
                  locationRaw={locationRaw}
                  setLocationRaw={setLocationRaw}
                  setPlaceText={setPlaceText}
                  handleUseMyLocation={handleUseMyLocation}
                  handleSave={handleSave}
                  activeEditTarget={activeEditTarget}
                  onDuplicateTx={onDuplicateTx}
                  onDeleteTx={onDeleteTx}
                  onClose={onClose}
                  confirmDelete={confirmDelete}
                  setConfirmDelete={setConfirmDelete}
                  convertChip={convertChip}
                  showCategories={isPurchaseEntry}
                  hideMerchantAndLocation={isFeeEntry}
                  hideTypeToggle={isFeeEntry || isCashAdvanceEntry}
                  openCalendar={() => openCalendar('details')}
                />
              )}
              {mode === 'details' && !(billingCtx?.billingActive && !isEditingLatched && billingType === 'payment') && !isRedesign && (
                <form id="entry-details-form" onSubmit={handleSave} className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('keypad')}
                      className="inline-flex items-baseline gap-1.5 px-3.5 py-2 rounded-2xl border active:scale-95 transition-transform"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                    >
                      <span
                        className="font-display text-[24px] font-extrabold tabular-nums"
                        style={{ color: txType === 'income' ? 'var(--positive)' : 'var(--text-primary)' }}
                      >
                        <NumberFlow value={evaluatedAmount} format={{ maximumFractionDigits: 2 }} />
                      </span>
                      <span className="text-[11px] font-bold" style={{ color: 'var(--text-muted)' }}>
                        {currency} · Tap to edit
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                    {convertChip(true)}
                    {!(isFeeEntry || isCashAdvanceEntry) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleTypeSwitch(txType === 'expense' ? 'income' : 'expense')
                        }
                        className="px-3 py-1.5 rounded-full text-[11px] font-bold border"
                        style={{
                          backgroundColor:
                            txType === 'income' ? 'rgba(16,185,129,0.16)' : 'var(--bg-pill)',
                          borderColor: 'var(--border-subtle)',
                          color: txType === 'income' ? 'var(--positive)' : 'var(--text-primary)',
                        }}
                      >
                        {txType === 'income' ? 'Income' : 'Expense'}
                      </button>
                    )}
                    </div>
                  </div>

                  {/* Category & Sub-category (Purchases only) */}
                  {isPurchaseEntry && (
                    <div data-testid="entry-category-section" className="space-y-3.5">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                            Category
                          </span>
                          {!category && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: 'rgba(245, 158, 11, 0.14)', color: 'var(--warning, #F59E0B)' }}
                            >
                              <AlertTriangle size={10} />
                              Missing category — tap one below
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
                                onClick={() => {
                                  setCategory(cat);
                                  const subs = categories.map[cat] || [];
                                  setSubCategory(subs[0] || '');
                                }}
                                className="px-3 py-1.5 rounded-full text-[12px] font-semibold border transition-colors"
                                style={{
                                  backgroundColor: active ? 'var(--accent)' : 'var(--bg-pill)',
                                  borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                                  color: active ? 'var(--accent-fg)' : 'var(--text-primary)',
                                }}
                              >
                                {cat}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => setAddingCat((v) => !v)}
                            className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold border"
                            style={{
                              backgroundColor: 'var(--bg-pill)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Plus size={11} />
                            <span>New</span>
                          </button>
                        </div>
                        {addingCat && (
                          <div className="flex gap-1.5 mt-2">
                            <input
                              type="text"
                              value={newCatName}
                              onChange={(e) => setNewCatName(e.target.value)}
                              placeholder="New category name…"
                              className="flex-1 px-3 py-1.5 rounded-xl border bg-transparent text-[16px] outline-none"
                              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                            />
                            <button
                              type="button"
                              onClick={handleAddCatSubmit}
                              className="px-3 py-1.5 rounded-xl text-[12px] font-bold"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                            >
                              Add
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                          Sub-category
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {subList.map((sub) => {
                            const active = subCategory === sub;
                            return (
                              <button
                                key={sub}
                                type="button"
                                onClick={() => setSubCategory(sub)}
                                className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                                style={{
                                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-card)',
                                  borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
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
                            style={{
                              backgroundColor: 'var(--bg-pill)',
                              borderColor: 'var(--border-strong)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Plus size={11} />
                            <span>New</span>
                          </button>
                        </div>

                        {addingSub && (
                          <div className="flex gap-1.5 mt-2">
                            <input
                              type="text"
                              value={newSubName}
                              onChange={(e) => setNewSubName(e.target.value)}
                              placeholder="Custom sub-category…"
                              className="flex-1 px-3 py-1.5 rounded-xl border bg-transparent text-[16px] outline-none"
                              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                            />
                            <button
                              type="button"
                              onClick={handleAddSubSubmit}
                              className="px-3 py-1.5 rounded-xl text-[12px] font-bold"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                            >
                              Add
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Date Pills + Calendar Trigger */}
                  <div>
                    <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      Date
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'Today', val: today },
                        { label: 'Yesterday', val: yesterday },
                      ].map((d) => {
                        const active = date === d.val;
                        return (
                          <button
                            key={d.val}
                            type="button"
                            onClick={() => setDate(d.val)}
                            className="px-3 py-1.5 rounded-full text-[12px] font-semibold border"
                            style={{
                              backgroundColor: active ? 'var(--accent)' : 'var(--bg-pill)',
                              borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                              color: active ? 'var(--accent-fg)' : 'var(--text-primary)',
                            }}
                          >
                            {d.label}
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        data-testid="details-date-btn"
                        onClick={() => openCalendar('details')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12px] font-semibold border"
                        style={{
                          backgroundColor:
                            date !== today && date !== yesterday ? 'var(--accent)' : 'var(--bg-pill)',
                          borderColor: 'var(--border-subtle)',
                          color:
                            date !== today && date !== yesterday
                              ? 'var(--accent-fg)'
                              : 'var(--text-primary)',
                        }}
                      >
                        <Calendar size={12} />
                        <span>{date}</span>
                      </button>
                    </div>
                  </div>

                  {/* Account Chips */}
                  {detailsAccounts.length > 1 && (
                    <div>
                      <div className="text-[11px] font-bold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        Account
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {detailsAccounts.map((acc) => {
                          const active = account === acc.name;
                          return (
                            <button
                              key={acc.name}
                              type="button"
                              onClick={() => setAccount(acc.name)}
                              className="py-2 px-3 rounded-xl text-[11px] font-bold border truncate"
                              style={{
                                backgroundColor: active ? acc.color : 'var(--bg-pill)',
                                borderColor: active ? acc.color : 'var(--border-subtle)',
                                color: active ? '#FFFFFF' : 'var(--text-primary)',
                              }}
                            >
                              {acc.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Seller & Note */}
                  <div className={`grid gap-2 ${isFeeEntry ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {!isFeeEntry && (
                      <div>
                        <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                          Seller
                        </label>
                        <input
                          type="text"
                          value={seller}
                          onChange={(e) => setSeller(e.target.value)}
                          placeholder="e.g. Mobil, Cilantro"
                          className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                        />
                      </div>
                    )}
                    <div>
                      <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Note
                      </label>
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => {
                          setNote(e.target.value);
                          setNoteEdited(true);
                        }}
                        placeholder="Optional note"
                        className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      />
                    </div>
                  </div>
                  {suggestedReason && (
                    <div className="text-[11px]" style={{ color: 'var(--accent)' }}>
                      Suggested note ({suggestedReason})
                    </div>
                  )}

                  {/* Purchase Location Row */}
                  {!isFeeEntry && (
                    <div>
                      <div className="text-[11px] font-bold mb-1.5 flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                        <MapPin size={11} />
                        <span>Location</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={placeText}
                          onChange={(e) => handlePlaceChange(e.target.value)}
                          placeholder="Place name (optional)"
                          className="flex-1 min-w-0 px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                        />
                        <button
                          type="button"
                          onClick={handleUseMyLocation}
                          className="px-2.5 py-2 rounded-xl text-[11px] font-bold border shrink-0 inline-flex items-center gap-1"
                          style={{
                            backgroundColor: locationRaw ? 'var(--accent-soft)' : 'var(--bg-pill)',
                            borderColor: locationRaw ? 'var(--accent)' : 'var(--border-subtle)',
                            color: locationRaw ? 'var(--accent)' : 'var(--text-primary)',
                          }}
                        >
                          <MapPin size={12} />
                          <span>{locationRaw ? 'Pinned' : 'Use GPS'}</span>
                        </button>
                        {(locationRaw || placeText) && (
                          <button
                            type="button"
                            onClick={() => {
                              setLocationRaw('');
                              setPlaceText('');
                            }}
                            aria-label="Remove location"
                            className="p-2 rounded-xl border shrink-0"
                            style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Edit Mode: Duplicate & 2-Tap Delete */}
                  {activeEditTarget && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDuplicateTx(activeEditTarget);
                          onClose();
                        }}
                        className="py-2.5 rounded-xl text-[12px] font-bold border inline-flex items-center justify-center gap-1"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Copy size={13} />
                        <span>Duplicate</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (!confirmDelete) {
                            setConfirmDelete(true);
                            setTimeout(() => setConfirmDelete(false), 3000);
                          } else {
                            onDeleteTx(activeEditTarget);
                            onClose();
                          }
                        }}
                        className="py-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center gap-1 text-white"
                        style={{ backgroundColor: confirmDelete ? '#DC2626' : '#F43F5E' }}
                      >
                        <Trash2 size={13} />
                        <span>{confirmDelete ? 'Confirm Delete?' : 'Delete'}</span>
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* MODE 3: CALENDAR PICKER */}
              {mode === 'calendar' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      data-testid="calendar-prev-month"
                      onClick={() => shiftCal(-1)}
                      className="px-3 py-1 rounded-full text-[12px] font-semibold"
                      style={{ backgroundColor: 'var(--bg-pill)' }}
                    >
                      ‹ Prev
                    </button>
                    <span className="font-display text-[15px] font-bold">{calendarDays.label}</span>
                    <button
                      type="button"
                      data-testid="calendar-next-month"
                      onClick={() => shiftCal(1)}
                      className="px-3 py-1 rounded-full text-[12px] font-semibold"
                      style={{ backgroundColor: 'var(--bg-pill)' }}
                    >
                      Next ›
                    </button>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold" style={{ color: 'var(--text-muted)' }}>
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => (
                      <div key={w} className="py-1">{w}</div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {calendarDays.cells.map((iso, idx) => {
                      if (!iso) return <div key={`empty-${idx}`} />;
                      const selected = date === iso;
                      const dayNum = Number(iso.slice(8, 10));
                      return (
                        <button
                          key={iso}
                          type="button"
                          data-testid={`calendar-day-${iso}`}
                          onClick={() => {
                            setDate(iso);
                            setCalMonth(iso.slice(0, 7));
                            setMode(calendarReturnMode);
                          }}
                          className="h-10 rounded-xl text-[13px] font-bold transition-colors"
                          style={{
                            backgroundColor: selected ? 'var(--accent)' : 'var(--bg-pill)',
                            color: selected ? 'var(--accent-fg)' : 'var(--text-primary)',
                          }}
                        >
                          {dayNum}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MODE 4: REAL QUICK ADD (quick.js parseMessages) */}
              {mode === 'quick' && (
                <div className="space-y-3">
                  <textarea
                    rows={3}
                    value={quickText}
                    onChange={(e) => setQuickText(e.target.value)}
                    placeholder="Paste bank SMS, Arabic note (قهوة بخمسين وتاكسي بتمانين كاش), or type items…"
                    className="w-full p-3 rounded-2xl border bg-transparent text-[16px] outline-none resize-none"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  />

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePasteQuick}
                      className="px-3 py-1.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1.5"
                      style={{
                        backgroundColor: 'var(--bg-pill)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <ClipboardPaste size={12} />
                      <span>Paste</span>
                    </button>
                    {SpeechRec && (
                      <button
                        type="button"
                        onClick={handleMic}
                        className="px-3 py-1.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1.5"
                        style={{
                          backgroundColor: listening ? 'var(--accent)' : 'var(--bg-pill)',
                          borderColor: listening ? 'var(--accent)' : 'var(--border-subtle)',
                          color: listening ? 'var(--accent-fg)' : 'var(--text-primary)',
                        }}
                      >
                        <Mic size={12} />
                        <span>{listening ? 'Listening…' : 'Speak'}</span>
                      </button>
                    )}
                  </div>

                  {/* Parsed Preview Cards */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Parsed Preview ({effectiveQuickItems.length})
                    </div>
                    {effectiveQuickItems.length === 0 ? (
                      <div className="p-4 rounded-2xl border text-center text-[12px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                        Paste a bank SMS or type something like &ldquo;coffee 45&rdquo;.
                      </div>
                    ) : (
                      effectiveQuickItems.map((item, idx) => {
                        if (item.installment) {
                          return (
                            <InstallmentSmsCard
                              key={`${item.raw}-${idx}`}
                              info={item.installment}
                              today={today}
                              accounts={accounts}
                              categories={categories}
                              currency={currency}
                              onDone={() => {
                                dismissSmsForRows([item]);
                                setQuickText((t) => t.replace(item.raw, '').trim());
                              }}
                            />
                          );
                        }
                        const checked = selectedQuickIdx.includes(idx);
                        const can = canQuickAddRow(item);
                        const isExpanded = expandedCatIdx === idx;
                        const activeInlineCat = inlineCatPick || item.category || '';
                        const activeInlineSubs = activeInlineCat ? categories.map[activeInlineCat] || [] : [];
                        const openRowInDetails = () => {
                          setEditingQuickIdx(idx);
                          setExpandedCatIdx(null);
                          setTxType(item.type === 'Income' ? 'income' : 'expense');
                          setExpr(String(item.amount || 0));
                          setCategory(item.category || '');
                          setSubCategory(item.sub || '');
                          setAccount(item.account || account);
                          setDate(item.date || today);
                          setSeller(item.seller || '');
                          setNote(item.description || '');
                          setNoteEdited(true);
                          setLocationRaw(item.location || '');
                          setMode('details');
                        };
                        return (
                          <div
                            key={`${item.raw}-${idx}`}
                            className="p-2.5 rounded-2xl border space-y-2"
                            style={{
                              backgroundColor: 'var(--bg-card)',
                              borderColor: !can && item.type !== 'Income' ? 'rgba(245, 158, 11, 0.45)' : 'var(--border-subtle)',
                            }}
                          >
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                disabled={!can}
                                onClick={() =>
                                  setSelectedQuickIdx((prev) =>
                                    prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                                  )
                                }
                                className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0 disabled:opacity-35"
                                style={{
                                  backgroundColor: checked ? 'var(--accent)' : 'transparent',
                                  borderColor: checked ? 'var(--accent)' : 'var(--border-strong)',
                                  color: '#fff',
                                }}
                                aria-label="Toggle row"
                              >
                                {checked && <Check size={12} strokeWidth={3} />}
                              </button>

                              <CategoryIcon category={item.type === 'Income' ? 'Income' : item.category} />

                              <div className="flex-1 min-w-0">
                                <button
                                  type="button"
                                  onClick={openRowInDetails}
                                  className="w-full text-left text-[13px] font-bold truncate"
                                >
                                  {item.description || item.seller || 'Transaction'}
                                </button>
                                <div className="flex items-center gap-1 text-[11px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                                  {item.type === 'Income' ? (
                                    <span>Income</span>
                                  ) : (
                                    <button
                                      ref={(el) => {
                                        if (el) quickCatBtnRefs.current[idx] = el;
                                        else delete quickCatBtnRefs.current[idx];
                                      }}
                                      type="button"
                                      onClick={() => {
                                        if (isExpanded) {
                                          setExpandedCatIdx(null);
                                          setInlineCatPick('');
                                        } else {
                                          setExpandedCatIdx(idx);
                                          setInlineCatPick(item.category || '');
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline"
                                      style={{
                                        color: item.category && item.sub ? 'var(--accent)' : 'var(--warning, #F59E0B)',
                                      }}
                                    >
                                      {!item.category || !item.sub ? (
                                        <>
                                          <AlertTriangle size={11} />
                                          <span>Tap to pick category</span>
                                        </>
                                      ) : (
                                        <span>{item.category} › {item.sub}</span>
                                      )}
                                    </button>
                                  )}
                                  <span className="truncate">
                                    · {item.account}
                                    {item.dup ? (item.type === 'Expense' ? ' · Same day & amount — tap to keep both' : ' · Possible duplicate') : ''}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <div className="text-[14px] font-extrabold tabular-nums">
                                  {formatAmt(item.amount)} {item.currency || currency}
                                </div>
                                <button
                                  type="button"
                                  onClick={openRowInDetails}
                                  aria-label="Edit details"
                                  className="w-7 h-7 rounded-full flex items-center justify-center border"
                                  style={{
                                    backgroundColor: 'var(--bg-pill)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  <Pencil size={12} />
                                </button>
                              </div>
                            </div>

                            {/* Fast inline category & sub-category picker */}
                            {item.type !== 'Income' && (
                              <div className={`quick-accordion ${isExpanded ? 'open' : ''}`}>
                                <div className="quick-accordion-inner">
                                  <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                                    <div className="flex flex-wrap gap-1.5">
                                      {(categories.order || []).map((cat) => {
                                        const active = activeInlineCat === cat;
                                        return (
                                          <button
                                            key={cat}
                                            type="button"
                                            onClick={(e) => {
                                              const subs = categories.map[cat] || [];
                                              if (subs.length <= 1) {
                                                applyInlineCategory(idx, cat, subs[0] || cat, e.currentTarget);
                                              } else {
                                                setInlineCatPick(cat);
                                              }
                                            }}
                                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors"
                                            style={{
                                              backgroundColor: active ? 'var(--accent)' : 'var(--bg-pill)',
                                              borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                                              color: active ? 'var(--accent-fg)' : 'var(--text-primary)',
                                            }}
                                          >
                                            {cat}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {activeInlineCat && activeInlineSubs.length > 1 && (
                                      <div className="flex flex-wrap gap-1.5 pl-1">
                                        {activeInlineSubs.map((sub) => {
                                          const activeSub = item.category === activeInlineCat && item.sub === sub;
                                          return (
                                            <button
                                              key={sub}
                                              type="button"
                                              onClick={(e) => applyInlineCategory(idx, activeInlineCat, sub, e.currentTarget)}
                                              className="px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors"
                                              style={{
                                                backgroundColor: activeSub ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                                                borderColor: activeSub ? 'var(--accent)' : 'var(--border-strong)',
                                                color: activeSub ? 'var(--accent)' : 'var(--text-primary)',
                                              }}
                                            >
                                              {sub}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Fixed Bottom Bar — always visible outside scrollable body */}
            {mode !== 'calendar' && billingCtx?.billingActive && !isEditingLatched && billingType === 'payment' && mode !== 'quick' && (
              <PaymentSimulatorFooter
                simState={paySimState}
                billingCtx={billingCtx}
                privacyBlur={privacyBlur}
                onCancel={onClose}
              />
            )}

            {/* Sticky Bottom Bar — 4-col grid aligns Quick Add directly under operator column */}
            {mode !== 'calendar' && !(billingCtx?.billingActive && !isEditingLatched && billingType === 'payment' && mode !== 'quick') && (() => {
              const isFromQuick = editingQuickIdx !== null;
              const currentReady =
                evaluatedAmount > 0 && (!isPurchaseEntry || Boolean(category && subCategory));
              const nonInstItems = effectiveQuickItems.filter((r) => !r.installment);
              const otherReady = effectiveQuickItems
                .filter((r, i) => i !== editingQuickIdx && !r.installment)
                .every((r) => canQuickAddRow(r));
              const canSaveAllFromDetails =
                isFromQuick && nonInstItems.length > 1 && currentReady && otherReady;

              const buildCurrentDetailsRow = () => {
                const orig = effectiveQuickItems[editingQuickIdx] || {};
                const finalLoc =
                  locationRaw || (placeText.trim() ? util.fmtLoc({ place: placeText.trim() }) : '');
                return {
                  ...orig,
                  type: txType === 'income' ? 'Income' : 'Expense',
                  amount: Math.round(evaluatedAmount * 100) / 100,
                  category: txType === 'income' ? 'Income' : category,
                  sub: txType === 'income' ? 'Income' : subCategory,
                  account: account || orig.account || accounts[0]?.name || '',
                  date,
                  seller: seller.trim(),
                  description: note.trim() || seller.trim() || orig.description || '',
                  location: finalLoc || '',
                };
              };

              const handleDetailsPrimary = () => {
                if (canSaveAllFromDetails) {
                  const updated = buildCurrentDetailsRow();
                  const allRows = effectiveQuickItems
                    .map((r, i) => (i === editingQuickIdx ? updated : r))
                    .filter((r) => !r.installment);
                  commitQuickRows(allRows, { dismissAll: true });
                  return;
                }
                if (isFromQuick && nonInstItems.length > 1) {
                  const orig = effectiveQuickItems[editingQuickIdx];
                  const updated = buildCurrentDetailsRow();
                  if (orig) {
                    setQuickEdits((prev) => ({
                      ...prev,
                      [quickKey(orig, editingQuickIdx)]: updated,
                    }));
                    if (canQuickAddRow(updated)) {
                      setSelectedQuickIdx((prev) =>
                        prev.includes(editingQuickIdx) ? prev : [...prev, editingQuickIdx]
                      );
                    }
                  }
                  setEditingQuickIdx(null);
                  setMode('quick');
                  return;
                }
                handleSave();
              };

              const primaryLabel = isEditingLatched
                ? 'Save Changes'
                : canSaveAllFromDetails
                  ? `Save All (${nonInstItems.length})`
                  : isFromQuick && nonInstItems.length > 1
                    ? 'Apply & Back'
                    : 'Save Transaction';

              const onQuickCommit = () => {
                if (missingCatIndices.length > 0) {
                  setMissingCatModalOpen(true);
                  return;
                }
                commitQuickRows(readySelectedRows);
              };

              if (isRedesign) {
                return (
                  <RedesignEntryFooter
                    concept={concept}
                    mode={mode}
                    setMode={setMode}
                    isEditingLatched={isEditingLatched}
                    evaluatedAmount={evaluatedAmount}
                    txType={txType}
                    category={category}
                    subCategory={subCategory}
                    currency={currency}
                    primaryLabel={primaryLabel}
                    handleDetailsPrimary={handleDetailsPrimary}
                    readySelectedRows={readySelectedRows}
                    missingCatIndices={missingCatIndices}
                    addSelectedBtnRef={addSelectedBtnRef}
                    onQuickCommit={onQuickCommit}
                    setEditingQuickIdx={setEditingQuickIdx}
                    requiresCategory={isPurchaseEntry}
                  />
                );
              }

              return (
              <div
                className={`sheet-foot px-4 pt-2.5 border-t shrink-0 grid gap-2 ${
                  mode === 'details' && isEditingLatched ? 'grid-cols-1' : 'grid-cols-4'
                }`}
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-sheet)',
                  paddingBottom: 'max(16px, var(--safe-b, env(safe-area-inset-bottom)))',
                }}
              >
                {mode === 'keypad' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMode('details')}
                      className="col-span-3 py-3.5 rounded-2xl text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-lg active:scale-[0.98] transition-transform"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      <Check size={16} strokeWidth={2.8} />
                      <span>Continue to Details</span>
                    </button>
                    {!isEditingLatched && (
                      <button
                        type="button"
                        onClick={() => setMode('quick')}
                        aria-label="Quick Add"
                        className="col-span-1 py-3.5 px-1 rounded-2xl text-[12px] font-bold border flex items-center justify-center gap-1 active:scale-[0.97] transition-transform"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Sparkles size={14} style={{ color: 'var(--accent)' }} />
                        <span>Quick</span>
                      </button>
                    )}
                  </>
                )}

                {mode === 'details' && (
                  <>
                    <button
                      type="button"
                      onClick={handleDetailsPrimary}
                      className={`${
                        isEditingLatched ? 'col-span-1' : 'col-span-3'
                      } py-3.5 rounded-2xl text-[14px] font-bold shadow-lg active:scale-[0.98] transition-transform`}
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      {primaryLabel}
                    </button>
                    {!isEditingLatched && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQuickIdx(null);
                          setMode('quick');
                        }}
                        aria-label="Quick Add"
                        className="col-span-1 py-3.5 px-1 rounded-2xl text-[12px] font-bold border flex items-center justify-center gap-1 active:scale-[0.97] transition-transform"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Sparkles size={14} style={{ color: 'var(--accent)' }} />
                        <span>Quick</span>
                      </button>
                    )}
                  </>
                )}

                {mode === 'quick' && (
                  <>
                    <button
                      ref={addSelectedBtnRef}
                      type="button"
                      disabled={readySelectedRows.length === 0 && missingCatIndices.length === 0}
                      onClick={onQuickCommit}
                      className="col-span-3 py-3.5 rounded-2xl text-[14px] font-bold shadow-lg disabled:opacity-40 active:scale-[0.98] transition-transform"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      Add Selected ({readySelectedRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('keypad')}
                      className="col-span-1 py-3.5 px-1 rounded-2xl text-[12px] font-bold border flex items-center justify-center active:scale-[0.97] transition-transform"
                      style={{
                        backgroundColor: 'var(--bg-pill)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Keypad
                    </button>
                  </>
                )}
              </div>
              );
            })()}

            {/* Warning modal when Quick Add has items missing a category */}
            {missingCatModalOpen && (
              <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                <div
                  className="w-full max-w-sm rounded-3xl border p-4 space-y-3 shadow-2xl"
                  style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'rgba(245, 158, 11, 0.14)', color: 'var(--warning, #F59E0B)' }}
                    >
                      <AlertTriangle size={18} />
                    </div>
                    <div>
                      <div className="text-[14px] font-bold" style={{ color: 'var(--text-primary)' }}>
                        {missingCatIndices.length} {missingCatIndices.length === 1 ? 'entry has' : 'entries have'} no category
                      </div>
                      <p className="text-[12px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        Pick categories now, save everything with a blank category (marked with a warning), or discard unrecognized items.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMissingCatModalOpen(false);
                        setExpandedCatIdx(missingCatIndices[0]);
                        setInlineCatPick('');
                      }}
                      className="w-full py-2.5 px-3 rounded-2xl text-[13px] font-bold"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      Pick Categories Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const missingRows = missingCatIndices.map((i) => effectiveQuickItems[i]).filter(Boolean);
                        const combined = [...readySelectedRows, ...missingRows];
                        setMissingCatModalOpen(false);
                        commitQuickRows(combined, { allowBlank: true, dismissAll: true });
                      }}
                      className="w-full py-2.5 px-3 rounded-2xl text-[13px] font-semibold border"
                      style={{
                        backgroundColor: 'var(--bg-pill)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Save All with Blank Category ({readySelectedRows.length + missingCatIndices.length})
                    </button>
                    {readySelectedRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMissingCatModalOpen(false);
                          commitQuickRows(readySelectedRows, { dismissAll: true });
                        }}
                        className="w-full py-2.5 px-3 rounded-2xl text-[13px] font-semibold border"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Save Selected ({readySelectedRows.length}) &amp; Discard Unrecognized
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMissingCatModalOpen(false)}
                      className="w-full py-2 rounded-2xl text-[12px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Back
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

// A bank "installment approved" SMS in Quick Add: it is never logged as an entry. Pick the logged card expense it
// converts (or log the purchase and convert it in one go when it was never logged).
function InstallmentSmsCard({ info, today, accounts, categories, currency, onDone }) {
  const cands = installmentCandidates(info, today);
  const undoToast = (id) =>
    toast.success(`Converted ${info.merchant} to ${info.months} installments`, {
      duration: 8000,
      action: { label: 'Undo', onClick: () => { try { store.deleteInstallment(id); } catch { /* gone */ } } },
    });
  const convert = (entry) => {
    try { undoToast(convertFromInstallmentSms(info, entry)); onDone(); } catch (e) { toast.error(e.message || 'Could not convert'); }
  };
  const logAndConvert = () => {
    const live = (accounts || []).filter((a) => !a.archived);
    const acc = accountForLast4(live, info.last4) || live.find((a) => a.type === 'card') || live[0];
    const [y, m, d] = today.split('-');
    const guess = parseMessages(`Purchase of EGP ${info.principal} at ${info.merchant} on ${d}/${m}/${y}`, { today, categories, accounts, history: [] })[0] || {};
    const cat = guess.category || categories.order[0] || '';
    const sub = guess.sub || (categories.map[cat] || [])[0] || '';
    try {
      const data = { date: today, description: info.merchant, seller: info.merchant, amount: info.principal, type: 'Expense', category: cat, sub, account: acc ? acc.name : '' };
      const id = store.addEntry(data);
      convert({ id, ...data });
    } catch (e) { toast.error(e.message || 'Could not log it'); }
  };
  return (
    <div className="p-2.5 rounded-2xl border space-y-2" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center gap-2.5">
        <Layers size={16} />
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-bold truncate">Installments · {info.merchant}</div>
          <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
            {info.months} × {formatAmt(info.monthly || info.principal / info.months)}
            {info.firstDate ? ` from ${info.firstDate}` : ''}{info.last4 ? ` · card ${info.last4}` : ''}
          </div>
        </div>
        <div className="text-[14px] font-extrabold tabular-nums shrink-0">{formatAmt(info.principal)} {info.currency || currency}</div>
      </div>
      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {cands.length ? 'Not a new expense. Pick the purchase it converts:' : 'No matching card purchase in the last 30 days.'}
      </div>
      {cands.map((e) => (
        <button key={e.id} type="button" onClick={() => convert(e)}
          className="w-full p-2 rounded-xl border text-left text-[12px] flex justify-between gap-2"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}>
          <span className="truncate">{e.date} · {e.seller || e.description} · {e.account}</span>
          <span className="font-bold shrink-0">Convert</span>
        </button>
      ))}
      <button type="button" onClick={logAndConvert}
        className="w-full p-2 rounded-xl text-[12px] font-bold"
        style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}>
        Log the purchase and convert it
      </button>
    </div>
  );
}
