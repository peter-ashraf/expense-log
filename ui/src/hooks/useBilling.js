import { useCallback, useMemo, useState } from 'react';
import { billing, store } from '../lib/bridge';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtShortDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return '';
  const [, m, d] = String(iso).split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1] || ''}`.trim();
}

export function fmtDueLabel(iso) {
  const s = fmtShortDate(iso);
  return s ? `Due ${s}` : '';
}

export function describeDueDates(stmtOrPeriod, fallbackPeriod = null) {
  const nominalDueDate = stmtOrPeriod?.dueDate || fallbackPeriod?.dueDate || '';
  const effectivePayByDate = stmtOrPeriod?.effectivePayByDate || nominalDueDate;
  const datesDiffer = Boolean(nominalDueDate && effectivePayByDate && effectivePayByDate !== nominalDueDate);
  const dueLabel = nominalDueDate ? `Due ${fmtShortDate(nominalDueDate)}` : '';
  const payByLabel = datesDiffer ? `Pay by ${fmtShortDate(effectivePayByDate)}` : '';
  return { nominalDueDate, effectivePayByDate, datesDiffer, dueLabel, payByLabel };
}

export function fmtMoney(piasters, currency = 'EGP') {
  return billing.formatPiasters(piasters, currency);
}

export function fmtPlainMoney(piasters) {
  return billing.formatPiasters(piasters, '');
}

export function daysUntilIso(fromIso, toIso) {
  if (!billing.isValidIsoDate(fromIso) || !billing.isValidIsoDate(toIso)) return null;
  return billing.daysBetweenIso(fromIso, toIso);
}

export function isPaymentLikeEntry(e, meta) {
  if (meta && meta.txType) return meta.txType === 'payment' && !meta.needsReview;
  return false;
}

const FEE_LABEL_FALLBACKS = {
  interest: 'Interest charged',
  overlimit: 'Over-limit fee',
  fxMarkup: 'FX markup',
  smsAlert: 'SMS alert',
  installmentFee: 'Installment fee',
  other: 'Other fee',
};

export function getFeeTypeLabel(feeType, txType = 'fee') {
  const raw = Array.isArray(billing.FEE_TYPES) ? billing.FEE_TYPES : [];
  if (feeType) {
    const hit = raw.find((f) => f && f.id === feeType);
    if (hit && hit.label) return String(hit.label);
    if (FEE_LABEL_FALLBACKS[feeType]) return FEE_LABEL_FALLBACKS[feeType];
  }
  return txType === 'interest' ? 'Interest charged' : 'Fee';
}

export function useBilling({
  state,
  view,
  account,
  setAccount,
  allEntries = [],
  month,
  currency = 'EGP',
}) {
  const [lockPrompt, setLockPrompt] = useState(null);

  const bv = useMemo(() => {
    try {
      return store.billingView();
    } catch {
      return {
        active: false,
        schemaVersion: 1,
        remoteSchemaVersion: 1,
        cards: [],
        summaries: [],
        byCardId: {},
        byAccountName: {},
        feeTemplates: [],
        statements: {},
        ledgerMeta: {},
        combined: {
          totalOwed: 0,
          closedUnpaidTotal: 0,
          currentCycleNet: 0,
          remainingEppBalance: 0,
          availableCredit: null,
          creditLimit: null,
          hasActiveCashAdvance: false,
          estimatedCashAdvanceInterestPiasters: 0,
          needsReviewCount: 0,
          reminders: [],
        },
      };
    }
  }, [state, view, state?.billing, state?.vbilling, state?.schemaVersion, state?.remoteSchemaVersion]);

  const billingActive = Boolean(bv.active && bv.cards.length > 0);
  const today = billing.cairoTodayStr();

  const selectedCard = useMemo(() => {
    if (!billingActive || !account || account === 'all') return null;
    const key = String(account).toLowerCase();
    return bv.cards.find((c) => String(c.accountName || c.name || '').toLowerCase() === key || c.id === account) || null;
  }, [billingActive, bv.cards, account]);

  const isCashSelected = useMemo(() => {
    if (!account || account === 'all') return false;
    const acc = (view?.accounts || []).find((a) => String(a.name).toLowerCase() === String(account).toLowerCase());
    return Boolean(acc && acc.type === 'cash');
  }, [view?.accounts, account]);

  const isAllCards = account === 'all' || (!selectedCard && !isCashSelected);
  const activeSummary = selectedCard ? bv.byCardId[selectedCard.id] || null : null;

  const selectCard = useCallback((cardIdOrAccount) => {
    if (!cardIdOrAccount || cardIdOrAccount === 'all') {
      setAccount?.('all');
      return;
    }
    const found = bv.cards.find(
      (c) =>
        c.id === cardIdOrAccount ||
        String(c.accountName || c.name || '').toLowerCase() === String(cardIdOrAccount).toLowerCase()
    );
    const next = found ? (found.accountName || found.name) : cardIdOrAccount;
    setAccount?.(next);
  }, [bv.cards, setAccount]);

  const homeModel = useMemo(() => {
    if (!billingActive) return null;

    if (selectedCard && activeSummary) {
      const closedUnpaidList = (activeSummary.closedStatements || [])
        .map((s) => ({ ...s, unpaid: Math.max(0, s.totalDue - s.paidAmount) }))
        .filter((s) => s.unpaid > 0);
      const primaryClosed =
        closedUnpaidList[0] ||
        (activeSummary.closedStatements && activeSummary.closedStatements[activeSummary.closedStatements.length - 1]) ||
        null;
      const cur = activeSummary.currentStatement || null;
      const nominalDue = primaryClosed?.dueDate || '';
      const effDue = primaryClosed?.effectivePayByDate || nominalDue;
      const datesDiffer = closedUnpaidList.length > 1
        ? closedUnpaidList.some((s) => s.dueDate && s.effectivePayByDate && s.effectivePayByDate !== s.dueDate)
        : Boolean(nominalDue && effDue && effDue !== nominalDue);
      const totalDue = closedUnpaidList.length > 0
        ? closedUnpaidList.reduce((acc, s) => acc + Math.max(0, s.totalDue), 0)
        : (primaryClosed ? Math.max(0, primaryClosed.totalDue) : 0);
      const paid = closedUnpaidList.length > 0
        ? closedUnpaidList.reduce((acc, s) => acc + Math.max(0, s.paidAmount), 0)
        : (primaryClosed ? Math.max(0, primaryClosed.paidAmount) : 0);
      const remaining = closedUnpaidList.length > 0
        ? activeSummary.closedUnpaidTotal
        : (primaryClosed ? Math.max(0, primaryClosed.totalDue - primaryClosed.paidAmount) : 0);
      const minimumDue = closedUnpaidList.length > 0
        ? closedUnpaidList.reduce((acc, s) => acc + Math.max(0, s.minimumDue), 0)
        : (primaryClosed ? Math.max(0, primaryClosed.minimumDue) : 0);
      const remainingMin = closedUnpaidList.length > 0
        ? closedUnpaidList.reduce((acc, s) => acc + Math.max(0, Math.min(s.unpaid, s.minimumDue - s.paidAmount)), 0)
        : (primaryClosed ? Math.max(0, Math.min(remaining, primaryClosed.minimumDue - primaryClosed.paidAmount)) : 0);
      const daysLeft = effDue ? daysUntilIso(today, effDue) : null;
      const isOverdue = remaining > 0 && daysLeft !== null && daysLeft < 0;
      const daysUntilClose = cur?.periodEnd ? daysUntilIso(today, cur.periodEnd) : null;

      const curDue = describeDueDates(cur);
      return {
        isAllCards: false,
        card: selectedCard,
        dueNext: {
          statementKey: primaryClosed?.key || '',
          totalDue,
          paid,
          remaining,
          minimumDue,
          remainingMin,
          minimumMet: Boolean(minimumDue > 0 && remainingMin === 0),
          nominalDueDate: nominalDue,
          effectivePayByDate: effDue,
          datesDiffer,
          daysLeft,
          isOverdue,
          isSeed: Boolean(primaryClosed?.isSeed || primaryClosed?.isSeedStatement),
          isAnchor: Boolean(primaryClosed?.isAnchorStatement),
          hasActiveCashAdvance: Boolean(activeSummary.hasActiveCashAdvance),
          estimatedCashAdvanceInterestPiasters: activeSummary.estimatedCashAdvanceInterestPiasters || 0,
          closedCount: closedUnpaidList.length,
          mismatchCount: (activeSummary.cutoffMismatches || []).filter((m) => !m.manualStatementOverride).length,
          isAllCards: false,
          paidRatio:
            totalDue > 0
              ? Math.min(1, Math.max(0, paid / totalDue))
              : primaryClosed
                ? 1
                : 0,
        },
        currentCycle: {
          statementKey: cur?.key || activeSummary.openKey || '',
          net: activeSummary.currentCycleNet || 0,
          isCredit: (activeSummary.currentCycleNet || 0) < 0,
          projectedDueDate: curDue.nominalDueDate,
          projectedNominalDueDate: curDue.nominalDueDate,
          projectedEffectivePayByDate: curDue.effectivePayByDate,
          projectedDatesDiffer: curDue.datesDiffer,
          periodStart: cur?.periodStart || '',
          periodEnd: cur?.periodEnd || '',
          daysUntilClose,
        },
        totalOwed: {
          totalOwed: activeSummary.totalOwed || 0,
          isCredit: (activeSummary.totalOwed || 0) < 0,
          closedUnpaid: activeSummary.closedUnpaidTotal || 0,
          currentCycleNet: activeSummary.currentCycleNet || 0,
          availableCredit: activeSummary.availableCredit,
          creditLimit: selectedCard.creditLimit || null,
          remainingEppBalance: activeSummary.remainingEppBalance || 0,
          deductUnpostedEppFromLimit: Boolean(selectedCard.deductUnpostedEppFromLimit),
        },
      };
    }

    // Combined "All Cards" summary
    let primaryDue = null;
    let totalClosedDue = 0;
    let totalClosedPaid = 0;
    let totalMinDue = 0;
    let totalMinRem = 0;
    let closedCount = 0;
    let earliestEffDue = '';
    let earliestNomDue = '';
    let anySeed = false;
    let earliestClose = '';
    let earliestProjNomDue = '';
    let earliestProjEffDue = '';
    let mismatchCount = 0;

    for (const sum of bv.summaries) {
      mismatchCount += (sum.cutoffMismatches || []).filter((m) => !m.manualStatementOverride).length;
      const closedUnpaidList = (sum.closedStatements || [])
        .map((s) => ({ ...s, unpaid: Math.max(0, s.totalDue - s.paidAmount) }))
        .filter((s) => s.unpaid > 0);
      for (const cs of closedUnpaidList) {
        closedCount++;
        totalClosedDue += Math.max(0, cs.totalDue);
        totalClosedPaid += Math.max(0, cs.paidAmount);
        totalMinDue += Math.max(0, cs.minimumDue);
        totalMinRem += Math.max(0, Math.min(cs.unpaid, cs.minimumDue - cs.paidAmount));
        if (cs.isSeed || cs.isSeedStatement) anySeed = true;
        const csDue = describeDueDates(cs);
        if (!earliestEffDue || (csDue.effectivePayByDate && csDue.effectivePayByDate < earliestEffDue)) {
          earliestEffDue = csDue.effectivePayByDate;
          earliestNomDue = csDue.nominalDueDate || csDue.effectivePayByDate;
          primaryDue = cs;
        }
      }
      const cur = sum.currentStatement;
      if (cur?.periodEnd && (!earliestClose || cur.periodEnd < earliestClose)) {
        earliestClose = cur.periodEnd;
        const curDue = describeDueDates(cur);
        earliestProjNomDue = curDue.nominalDueDate;
        earliestProjEffDue = curDue.effectivePayByDate;
      }
    }

    const earliestDatesDiffer = Boolean(earliestNomDue && earliestEffDue && earliestEffDue !== earliestNomDue);
    const earliestProjDatesDiffer = Boolean(earliestProjNomDue && earliestProjEffDue && earliestProjEffDue !== earliestProjNomDue);
    const remaining = bv.combined.closedUnpaidTotal || 0;
    const daysLeft = earliestEffDue ? daysUntilIso(today, earliestEffDue) : null;
    const daysUntilClose = earliestClose ? daysUntilIso(today, earliestClose) : null;

    return {
      isAllCards: true,
      card: null,
      dueNext: {
        statementKey: primaryDue?.key || '',
        totalDue: totalClosedDue,
        paid: totalClosedPaid,
        remaining,
        minimumDue: totalMinDue,
        remainingMin: totalMinRem,
        minimumMet: Boolean(totalMinDue > 0 && totalMinRem === 0),
        nominalDueDate: earliestNomDue,
        effectivePayByDate: earliestEffDue,
        datesDiffer: earliestDatesDiffer,
        daysLeft,
        isOverdue: remaining > 0 && daysLeft !== null && daysLeft < 0,
        isSeed: anySeed,
        isAnchor: false,
        hasActiveCashAdvance: Boolean(bv.combined.hasActiveCashAdvance),
        estimatedCashAdvanceInterestPiasters: bv.combined.estimatedCashAdvanceInterestPiasters || 0,
        closedCount,
        mismatchCount,
        isAllCards: true,
        paidRatio: totalClosedDue > 0 ? Math.min(1, Math.max(0, totalClosedPaid / totalClosedDue)) : 1,
      },
      currentCycle: {
        statementKey: '',
        net: bv.combined.currentCycleNet || 0,
        isCredit: (bv.combined.currentCycleNet || 0) < 0,
        projectedDueDate: earliestProjNomDue,
        projectedNominalDueDate: earliestProjNomDue,
        projectedEffectivePayByDate: earliestProjEffDue,
        projectedDatesDiffer: earliestProjDatesDiffer,
        periodStart: '',
        periodEnd: earliestClose,
        daysUntilClose,
      },
      totalOwed: {
        totalOwed: bv.combined.totalOwed || 0,
        isCredit: (bv.combined.totalOwed || 0) < 0,
        closedUnpaid: bv.combined.closedUnpaidTotal || 0,
        currentCycleNet: bv.combined.currentCycleNet || 0,
        availableCredit: bv.combined.availableCredit,
        creditLimit: bv.combined.creditLimit,
        remainingEppBalance: bv.combined.remainingEppBalance || 0,
        deductUnpostedEppFromLimit: true,
      },
    };
  }, [billingActive, selectedCard, activeSummary, bv.summaries, bv.combined, today]);

  const enrichEntry = useCallback((tx) => {
    if (!tx) return tx;
    const card = bv.cards.find((c) => String(c.accountName || c.name || '').toLowerCase() === String(tx.account || '').toLowerCase()) || null;
    if (!card) {
      const isInc = tx.type === 'income';
      return {
        ...tx,
        isCardEntry: false,
        billingCard: null,
        meta: null,
        txType: isInc ? 'income' : 'purchase',
        feeType: '',
        feeLabel: '',
        isFeeOrInterest: false,
        isCashAdvance: false,
        isRefund: false,
        isPayment: false,
        isNonPurchase: isInc,
        displayCategory: isInc ? 'Income' : (tx.category || ''),
      };
    }
    const meta = bv.ledgerMeta[tx.id] || null;
    const movedCard = Boolean(meta && meta.cardId && meta.cardId !== card.id);
    const txDate = (meta && !movedCard && billing.isValidIsoDate(meta.transactionDate)) ? meta.transactionDate : tx.date;
    const txType = (meta && meta.txType)
      ? meta.txType
      : tx.rawType === 'Income'
        ? (/payment|سداد/i.test(`${tx.category} ${tx.subCategory || ''} ${tx.title || ''}`) ? 'payment' : 'refund')
        : /-fee$|-settle$/.test(String(tx.id))
          ? 'fee'
          : tx.instPlan
            ? 'installment'
            : 'purchase';
    const needsReview = Boolean(meta && meta.needsReview);
    const isPayment = txType === 'payment' && !needsReview;
    const effDate = (meta && !movedCard && billing.isValidIsoDate(meta.effectiveDate)) ? meta.effectiveDate : txDate;
    const statementKey = isPayment
      ? ((meta && !movedCard && meta.manualStatementOverride && billing.isValidStatementKey(meta.statementKey))
        ? meta.statementKey
        : billing.statementFor(effDate, card, bv.statements).key)
      : (meta && !movedCard && billing.isValidStatementKey(meta.statementKey))
        ? meta.statementKey
        : billing.statementFor(txDate, card, bv.statements).key;
    const sum = bv.byCardId[card.id];
    const stmt = sum?.statements?.find((s) => s.key === statementKey) || null;
    const period = stmt || billing.statementPeriod(statementKey, card);
    const dueInfo = describeDueDates(stmt, period);
    const dueMonth = (dueInfo.nominalDueDate || dueInfo.effectivePayByDate).slice(0, 7);
    const txMonth = txDate ? txDate.slice(0, 7) : '';
    const dueChip = dueMonth && txMonth && dueMonth !== txMonth ? dueInfo.dueLabel : '';
    const payByChip = dueMonth && txMonth && dueMonth !== txMonth ? dueInfo.payByLabel : '';
    const isRefund = txType === 'refund' || (txType === 'payment' && needsReview);
    const isCashAdvance = txType === 'cashAdvance';
    const isFeeOrInterest = txType === 'fee' || txType === 'interest';
    const feeType = meta?.feeType || '';
    const feeLabel = isFeeOrInterest ? getFeeTypeLabel(feeType, txType) : '';
    const isNonPurchase = tx.type === 'income' || isFeeOrInterest || isCashAdvance || isRefund || isPayment;
    const displayCategory = isFeeOrInterest
      ? feeLabel
      : isCashAdvance
        ? 'Cash advance'
        : isPayment
          ? 'Card payment'
          : isRefund
            ? 'Refund'
            : (tx.type === 'income' ? 'Income' : (tx.category || ''));
    const title = tx.title || feeLabel || displayCategory || 'Entry';

    return {
      ...tx,
      title,
      isCardEntry: true,
      billingCard: card,
      meta,
      txType,
      feeType,
      feeLabel,
      txDate,
      statementKey,
      statement: stmt,
      dueDate: dueInfo.effectivePayByDate,
      nominalDueDate: dueInfo.nominalDueDate,
      effectivePayByDate: dueInfo.effectivePayByDate,
      dueDatesDiffer: dueInfo.datesDiffer,
      dueChip,
      payByChip,
      needsReview,
      isRefund,
      isPayment,
      isCashAdvance,
      isFeeOrInterest,
      isNonPurchase,
      displayCategory,
    };
  }, [bv.cards, bv.ledgerMeta, bv.statements, bv.byCardId]);

  const enrichedEntries = useMemo(
    () => (allEntries || []).map(enrichEntry),
    [allEntries, enrichEntry]
  );

  const statementGroups = useMemo(() => {
    if (!billingActive) return [];
    const targetCardIds = selectedCard ? new Set([selectedCard.id]) : new Set(bv.cards.map((c) => c.id));
    const map = new Map();

    for (const tx of enrichedEntries) {
      if (!tx.isCardEntry || !tx.billingCard || !targetCardIds.has(tx.billingCard.id)) continue;
      if (tx.isFeeOrInterest) continue;
      if (isCashSelected) continue;
      const gKey = `${tx.billingCard.id}:${tx.statementKey}`;
      if (!map.has(gKey)) {
        const sum = bv.byCardId[tx.billingCard.id];
        const stmt = sum?.statements?.find((s) => s.key === tx.statementKey) || null;
        const period = stmt || billing.statementPeriod(tx.statementKey, tx.billingCard);
        const dueInfo = describeDueDates(stmt, period);
        const status = stmt
          ? stmt.isSeed
            ? 'Seed'
            : stmt.isOpen
              ? 'Open'
              : stmt.locked
                ? stmt.needsReconciliation
                  ? 'Needs reconciliation'
                  : 'Locked'
                : stmt.needsReconciliation
                  ? 'Needs reconciliation'
                  : Math.max(0, stmt.totalDue - stmt.paidAmount) <= 0
                    ? 'Paid'
                    : stmt.paidAmount > 0
                      ? 'Partially paid'
                      : 'Unpaid'
          : 'Open';
        map.set(gKey, {
          key: gKey,
          cardId: tx.billingCard.id,
          cardName: tx.billingCard.name || tx.billingCard.accountName,
          statementKey: tx.statementKey,
          dueDate: dueInfo.effectivePayByDate,
          nominalDueDate: dueInfo.nominalDueDate,
          effectivePayByDate: dueInfo.effectivePayByDate,
          datesDiffer: dueInfo.datesDiffer,
          dueLabel: dueInfo.dueLabel || tx.statementKey,
          payByLabel: dueInfo.payByLabel,
          periodLabel: `${fmtShortDate(period.periodStart)} – ${fmtShortDate(period.periodEnd)}`,
          status,
          statement: stmt,
          items: [],
        });
      }
      map.get(gKey).items.push(tx);
    }

    return [...map.values()].sort((a, b) => {
      if (b.statementKey !== a.statementKey) return b.statementKey.localeCompare(a.statementKey);
      return a.cardName.localeCompare(b.cardName);
    });
  }, [billingActive, selectedCard, isCashSelected, bv.cards, bv.byCardId, enrichedEntries]);

  const feesLedger = useMemo(() => {
    if (!billingActive) return { predictedFees: [], confirmedFees: [], totalConfirmedPiasters: 0 };
    const sums = selectedCard ? (activeSummary ? [activeSummary] : []) : bv.summaries;
    const predictedFees = [];
    for (const s of sums) {
      for (const pf of s.predictedFees || []) {
        predictedFees.push({ ...pf, cardName: s.card?.name || s.card?.accountName || '' });
      }
    }
    const targetCardIds = new Set(sums.map((s) => s.card?.id).filter(Boolean));
    const confirmedFees = enrichedEntries
      .filter((tx) => tx.isCardEntry && tx.isFeeOrInterest && targetCardIds.has(tx.billingCard?.id))
      .sort((a, b) => String(b.txDate || b.date).localeCompare(String(a.txDate || a.date)));
    const totalConfirmedPiasters = confirmedFees.reduce((acc, tx) => acc + billing.toPiasters(tx.origAmount ?? tx.amount), 0);
    return { predictedFees, confirmedFees, totalConfirmedPiasters };
  }, [billingActive, selectedCard, activeSummary, bv.summaries, enrichedEntries]);

  const insightsCard = selectedCard || bv.cards[0] || null;
  const insightsSummary = insightsCard ? bv.byCardId[insightsCard.id] || null : null;

  const statementBars = useMemo(() => {
    if (!insightsSummary) return [];
    return (insightsSummary.statements || []).map((s) => {
      const dueInfo = describeDueDates(s);
      return {
        ...s,
        card: insightsCard,
        nominalDueDate: dueInfo.nominalDueDate,
        effectivePayByDate: dueInfo.effectivePayByDate,
        datesDiffer: dueInfo.datesDiffer,
        label: dueInfo.dueLabel || s.key,
        payByLabel: dueInfo.payByLabel,
        shortDue: fmtShortDate(dueInfo.nominalDueDate) || s.key,
        unpaid: s.isOpen ? Math.max(0, s.totalDue) : Math.max(0, s.totalDue - s.paidAmount),
      };
    });
  }, [insightsSummary, insightsCard]);

  const calendarSplit = useMemo(() => {
    if (!billingActive || !insightsCard || !month || !/^\d{4}-\d{2}$/.test(month)) return null;
    try {
      const inputs = store.buildBillingInputs(insightsCard.id);
      if (!inputs) return null;
      return billing.computeCalendarVsBillingSplit({
        card: insightsCard,
        transactions: inputs.transactions,
        calendarMonthKey: month,
        statementMeta: bv.statements,
      });
    } catch {
      return null;
    }
  }, [billingActive, insightsCard, month, bv.statements, view]);

  const subDuplicates = useMemo(
    () => billing.detectSubscriptionDuplicates(bv.feeTemplates || [], view?.subs || []),
    [bv.feeTemplates, view?.subs]
  );

  const buildCreditItem = useCallback((tx) => {
    const amtP = billing.toPiasters(tx.origAmount ?? tx.amount);
    const curKey = tx.statementKey || billing.statementFor(tx.txDate || tx.date, tx.billingCard, bv.statements).key;
    return {
      ...tx,
      cardId: tx.billingCard.id,
      cardName: tx.billingCard.name || tx.billingCard.accountName,
      amountPiasters: amtP,
      prevStatementKey: billing.addMonthsKey(curKey, -1),
      nextStatementKey: billing.addMonthsKey(curKey, 1),
      creditHint: billing.detectCreditHint(tx),
      sourceLabel: tx.seller || tx.subCategory || tx.category || (tx.rawType === 'Income' ? 'Credit / Income' : 'Charge'),
    };
  }, [bv.statements]);

  const sortCreditsNewest = (a, b2) => {
    const da = a.txDate || a.date || '';
    const db = b2.txDate || b2.date || '';
    if (db !== da) return db.localeCompare(da);
    return b2.amountPiasters - a.amountPiasters;
  };

  const needsReviewItems = useMemo(() => {
    if (!billingActive) return [];
    return enrichedEntries
      .filter((tx) => tx.isCardEntry && tx.needsReview && tx.billingCard)
      .map(buildCreditItem)
      .sort(sortCreditsNewest);
  }, [billingActive, enrichedEntries, buildCreditItem]);

  const reclassifiableCredits = useMemo(() => {
    if (!billingActive) return [];
    return enrichedEntries
      .filter((tx) => tx.isCardEntry && (tx.isRefund || tx.isPayment) && tx.billingCard)
      .map(buildCreditItem)
      .sort(sortCreditsNewest);
  }, [billingActive, enrichedEntries, buildCreditItem]);

  const sameDayDuplicates = useMemo(() => {
    if (!billingActive) return [];
    try {
      return store.detectSameDayDuplicateCharges(null);
    } catch {
      return [];
    }
  }, [billingActive, view, bv.cards, bv.ledgerMeta, bv.statements]);

  // Explicit locked-statement guard with user-confirmed reopen-and-retry.
  const runWithLockGuard = useCallback((fn, label = 'save this change') => {
    try {
      return { ok: true, result: fn() };
    } catch (err) {
      if (err && err.code === 'STATEMENT_LOCKED' && err.cardId && err.statementKey) {
        const card = bv.cards.find((c) => c.id === err.cardId);
        setLockPrompt({
          cardId: err.cardId,
          cardName: card?.name || card?.accountName || 'Card',
          statementKey: err.statementKey,
          isSeed: Boolean(err.isSeed),
          label,
          message: err.message,
          retryFn: fn,
        });
        return { ok: false, locked: true, error: err };
      }
      throw err;
    }
  }, [bv.cards]);

  const confirmReopenAndRetry = useCallback(() => {
    if (!lockPrompt || lockPrompt.isSeed) return { ok: false };
    const { cardId, statementKey, retryFn } = lockPrompt;
    setLockPrompt(null);
    store.reopenStatement(cardId, statementKey);
    return { ok: true, result: retryFn?.() };
  }, [lockPrompt]);

  const dismissLockPrompt = useCallback(() => setLockPrompt(null), []);

  const dueNextDiagnostics = useMemo(() => {
    if (!billingActive) return [];
    const targetSums = selectedCard && activeSummary ? [activeSummary] : bv.summaries;
    return targetSums
      .map((s) => s?.dueNextDiagnostic || billing.buildDueNextDiagnostic(s))
      .filter(Boolean);
  }, [billingActive, selectedCard, activeSummary, bv.summaries]);

  const logDueNextDiagnostic = useCallback((cardId = null) => {
    const list = cardId
      ? dueNextDiagnostics.filter((d) => d.cardId === cardId)
      : dueNextDiagnostics;
    const text = list.map((d) => billing.formatDueNextDiagnosticLog(d, currency)).join('\n\n');
    if (typeof console !== 'undefined' && text) {
      console.groupCollapsed(`[Billing Audit] Due Next Proof (${list.length} card${list.length === 1 ? '' : 's'})`);
      console.log(text);
      console.groupEnd();
    }
    return text;
  }, [dueNextDiagnostics, currency]);

  return {
    billingActive,
    schemaVersion: bv.schemaVersion,
    remoteSchemaVersion: bv.remoteSchemaVersion,
    cards: bv.cards,
    summaries: bv.summaries,
    byCardId: bv.byCardId,
    byAccountName: bv.byAccountName,
    feeTemplates: bv.feeTemplates,
    statements: bv.statements,
    ledgerMeta: bv.ledgerMeta,
    lastReviewUndo: bv.lastReviewUndo || null,
    combined: bv.combined,
    selectedCard,
    selectedCardId: selectedCard ? selectedCard.id : 'all',
    isAllCards,
    isCashSelected,
    activeSummary,
    selectCard,
    today,
    currency,
    homeModel,
    dueNextDiagnostics,
    logDueNextDiagnostic,
    needsReviewItems,
    needsReviewCount: needsReviewItems.length,
    reclassifiableCredits,
    sameDayDuplicates,
    enrichEntry,
    enrichedEntries,
    statementGroups,
    feesLedger,
    insightsCard,
    insightsSummary,
    statementBars,
    calendarSplit,
    subDuplicates,
    fmtMoney: (p) => fmtMoney(p, currency),
    fmtPlainMoney,
    fmtShortDate,
    fmtDueLabel,
    describeDueDates,
    lockPrompt,
    runWithLockGuard,
    confirmReopenAndRetry,
    dismissLockPrompt,
  };
}
