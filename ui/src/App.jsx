import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  DynamicIslandToaster,
  appToast as toast,
  scaleDur,
  scaleSpring,
  useAnimSpeed,
} from './lib/motionConfig';
import {
  budgetForAccount,
  FUEL_BIG_FILL,
  hexMixColor,
  initAppRuntime,
  installmentsOn as instOnFor,
  instThreshold as instThresholdFor,
  mapAccountUi,
  mapEntryToUi,
  mapSubToUi,
  markSmsDone,
  scopedMonth,
  store,
  subStateOf,
  syncNow,
  syncStatusBarTheme,
  toStoreRating,
  useExpenseStore,
  util,
  VLINK_KEY,
} from './lib/bridge';
import OnboardingView from './components/OnboardingView';
import TopBar from './components/TopBar';
import BottomNav from './components/BottomNav';
import HomeView from './components/HomeView';
import ActivityView from './components/ActivityView';
import InsightsView from './components/InsightsView';
import SettingsView from './components/SettingsView';
import EntrySheet from './components/EntrySheet';
import HeroFlipModal from './components/HeroFlipModal';
import { InstallmentSheet } from './components/Installments';
import { isRedesignStyle, normalizeStyle } from './lib/styles';
import { initGlobalScrollFades, refreshAllScrollFades } from './lib/scrollFade';
import { useBilling } from './hooks/useBilling';
import PreviewBanner from './components/billing/PreviewBanner';
import PaymentSimulatorSheet from './components/billing/PaymentSimulatorSheet';
import DueNextDiagnosticSheet from './components/billing/DueNextDiagnosticSheet';
import NeedsReviewSheet from './components/billing/NeedsReviewSheet';
import LockedStatementModal from './components/billing/LockedStatementModal';
import ErrorBoundary from './components/ErrorBoundary';

const TAB_ORDER = { home: 0, activity: 1, insights: 2, settings: 3 };

function buildDepthVariants(speedNum) {
  return {
    enter: ({ dir, reduced }) =>
      reduced ? { opacity: 0 } : { opacity: 0, x: dir * 40, scale: dir > 0 ? 0.96 : 1.03 },
    center: {
      opacity: 1,
      x: 0,
      scale: 1,
      pointerEvents: 'auto',
      transition: scaleSpring({ type: 'spring', stiffness: 340, damping: 32 }, speedNum),
      transitionEnd: { transform: 'none' },
    },
    exit: ({ dir, reduced }) => ({
      opacity: 0,
      x: reduced ? 0 : -dir * 26,
      scale: reduced ? 1 : dir > 0 ? 0.95 : 1.02,
      pointerEvents: 'none',
      transition: { duration: scaleDur(0.18, speedNum), ease: [0.4, 0, 1, 1] },
    }),
  };
}

function resolveTheme(mode, sysTheme) {
  if (mode === 'light' || mode === 'dark') return mode;
  return sysTheme;
}

function getSystemTheme() {
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function getCachedPrefs() {
  try {
    const st = localStorage.getItem('el_style') || 'daybreak';
    const style = normalizeStyle(st);
    const tSet = localStorage.getItem('el_theme_set') === '1';
    const rawT = tSet ? localStorage.getItem('el_theme') : 'dark';
    const theme = rawT === 'light' || rawT === 'dark' || rawT === 'system' ? rawT : 'dark';
    const glass = localStorage.getItem('el_glass') !== '0';
    return { style, theme, glass };
  } catch {
    return { style: 'daybreak', theme: 'dark', glass: true };
  }
}

export default function App() {
  const { state, view, settings, isConnected, isDemo, isViewer, isReadOnly, isHydrated, currency } = useExpenseStore();

  const [systemTheme, setSystemTheme] = useState(getSystemTheme);
  const [userName, setUserNameState] = useState(() => {
    try { return localStorage.getItem('el_user_name') || ''; } catch { return ''; }
  });
  const setUserName = (val) => {
    setUserNameState(val);
    try { localStorage.setItem('el_user_name', val); } catch { /* ignore */ }
  };
  const [activeTab, setActiveTab] = useState('home');
  const [settingsPage, setSettingsPage] = useState('home');
  const [account, setAccount] = useState(() => {
    try { return localStorage.getItem('el_acc') || 'all'; } catch { return 'all'; }
  });
  const [month, setMonth] = useState('');
  const [passDeckOpen, setPassDeckOpen] = useState(false);
  const [hasSwipedHint, setHasSwipedHintState] = useState(() => {
    try { return localStorage.getItem('el_swipe_hint_done') === '1'; } catch { return false; }
  });
  const setHasSwipedHint = (v) => {
    setHasSwipedHintState(v);
    try { localStorage.setItem('el_swipe_hint_done', v ? '1' : '0'); } catch { /* private mode: just this session */ }
  };

  // Activity cross-filters
  const [actSearch, setActSearch] = useState('');
  const [actCatFilter, setActCatFilter] = useState('All');
  const [actPlaceFilter, setActPlaceFilter] = useState('');

  // Sheets & Modals
  const [sheetOpen, setSheetOpen] = useState(false);
  const [entryPresetType, setEntryPresetType] = useState('');
  const [paySimState, setPaySimState] = useState({ open: false, cardId: null });
  const [auditState, setAuditState] = useState({ open: false, cardId: null });
  const [reviewState, setReviewState] = useState({ open: false, tab: 'review', focusEntryId: null });
  const openReviewSheet = (arg) => {
    if (arg && typeof arg === 'object') {
      setReviewState({ open: true, tab: arg.tab || 'review', focusEntryId: arg.entryId || null });
    } else {
      setReviewState({ open: true, tab: arg || 'review', focusEntryId: null });
    }
  };
  const [editingTx, setEditingTx] = useState(null);
  const [instTarget, setInstTarget] = useState(null);   // { tx } to convert, or { plan } to manage
  const [initialQuickText, setInitialQuickText] = useState('');
  const [initialQuickMsgs, setInitialQuickMsgs] = useState([]);
  const [breakdownState, setBreakdownState] = useState({
    open: false,
    mode: 'spent',
    originRect: null,
  });
  const [hiddenFlipTile, setHiddenFlipTile] = useState(null);
  const [urlPrefill, setUrlPrefill] = useState({ url: '', key: '' });

  const scrollRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();
  const { animSpeed, speedNum, setAnimSpeed } = useAnimSpeed();
  const screenVariants = useMemo(() => buildDepthVariants(speedNum), [speedNum]);
  const prevTabRef = useRef(activeTab);
  const tabDirRef = useRef(1);
  if (prevTabRef.current !== activeTab) {
    const fromIdx = TAB_ORDER[prevTabRef.current] ?? 0;
    const toIdx = TAB_ORDER[activeTab] ?? 0;
    tabDirRef.current = toIdx >= fromIdx ? 1 : -1;
    prevTabRef.current = activeTab;
  }
  const screenCustom = { dir: tabDirRef.current, reduced: Boolean(prefersReducedMotion) };

  const cachedPrefs = useMemo(getCachedPrefs, []);
  const rawStyle = isHydrated ? settings.style : cachedPrefs.style;
  const concept = normalizeStyle(rawStyle);
  const isRedesign = isRedesignStyle(concept);
  const rawTheme = isHydrated ? settings.theme : cachedPrefs.theme;
  const themeMode = rawTheme === 'light' || rawTheme === 'dark' || rawTheme === 'system' ? rawTheme : 'dark';
  const resolvedTheme = resolveTheme(themeMode, systemTheme);
  const glassBars = isHydrated ? settings.glass !== false : cachedPrefs.glass;
  const navStyle = settings.navStyle === 'orb' ? 'orb' : 'center';
  // Prototype calls Pass Deck 'arc', js/app.js stored 'pass'
  const subsStyle = settings.subsStyle === 'pass' || settings.subsStyle === 'arc' ? 'arc' : 'flip';
  const privacyBlur = Boolean(settings.hideBalance);
  const fuelCutoff = Number(settings.fuelCutoff) || FUEL_BIG_FILL;
  // [] = fuel notes by vehicle are off; saved list, else the old Haval / Verna setup for those who had it (see store.fuelVehicles)
  const fuelVehicles = store.fuelVehicles();
  const fuelVehiclesKey = fuelVehicles.join('\u0001');
  const monthlyBudget = Number(settings.budget) || 0;
  const locCapture = settings.locCapture !== false;
  const voiceLang = settings.voiceLang || 'ar-EG';
  const installmentsOn = !isViewer && instOnFor(state, view);
  const instThreshold = instThresholdFor(settings);
  const openPlan = (plan) => setInstTarget({ plan });
  // a card expense: its plan when converted already, else the convert sheet (works on a queued, not yet synced entry)
  const handleInstallmentsTx = (tx) => {
    const plan = (view.plans || []).find((p) => p.entryId === tx.id);
    setInstTarget(plan ? { plan } : { tx });
  };

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const sync = () => setSystemTheme(mq.matches ? 'dark' : 'light');
    sync();
    mq.addEventListener?.('change', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pageshow', sync);
    return () => {
      mq.removeEventListener?.('change', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  useEffect(() => {
    const cleanup = initAppRuntime({
      onToast: (msg, kind) => {
        if (kind === 'error') toast.error(msg);
        else if (kind === 'success') toast.success(msg);
        else toast(msg);
      },
      onSmsReview: (msgs) => {
        setEditingTx(null);
        setInitialQuickMsgs(msgs);
        setInitialQuickText(msgs.map((m) => m.text).join('\n\n'));
        setSheetOpen(true);
      },
      onOpenUrlConnect: ({ url, key }) => setUrlPrefill({ url, key }),
      onInstallmentConverted: ({ id, info }) => {
        toast.success(`Converted ${info.merchant} to ${info.months} × ${Number(info.monthly || info.principal / info.months).toFixed(2)}`, {
          duration: 8000,
          action: {
            label: 'Undo',
            onClick: () => {
              try { store.deleteInstallment(id); toast('Installment plan removed'); } catch (e) { toast.error(e.message || 'Could not undo'); }
            },
          },
        });
      },
    });
    return cleanup;
  }, []);

  useEffect(() => initGlobalScrollFades(), []);
  useEffect(() => {
    const id = requestAnimationFrame(refreshAllScrollFades);
    return () => cancelAnimationFrame(id);
  }, [activeTab, settingsPage, concept, isConnected]);

  // Derived real accounts
  const liveAccounts = useMemo(
    () => (view.accounts || []).filter((a) => !a.archived),
    [view.accounts]
  );

  // Sync active month with available store months
  const monthKeys = useMemo(() => {
    const raw = (view.months || []).slice();
    const cur = util.currentKey();
    if (!raw.includes(cur)) raw.push(cur);
    return raw.sort().reverse();
  }, [view]);

  const activeMonthKey = useMemo(() => {
    if (month && monthKeys.includes(month)) return month;
    const now = util.currentKey();
    if (monthKeys.includes(now)) return now;
    return monthKeys[0] || now;
  }, [month, monthKeys]);

  useEffect(() => {
    if (account !== 'all' && !liveAccounts.some((a) => a.name === account)) {
      setAccount('all');
    }
  }, [account, liveAccounts]);

  const mappedAccounts = useMemo(
    () => liveAccounts.map((a, idx) => mapAccountUi(a, idx, view, activeMonthKey)),
    [liveAccounts, view, activeMonthKey]
  );

  const activeAccKind = useMemo(() => {
    if (account === 'all') return 'all';
    const acc = mappedAccounts.find((a) => a.name === account);
    return acc?.type === 'cash' ? 'cash' : 'card';
  }, [account, mappedAccounts]);

  // Sync <html data-concept data-style data-redesign data-theme data-acc data-glass> and <meta name="theme-color">
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-concept', concept);
    html.setAttribute('data-style', concept);
    if (isRedesign) html.setAttribute('data-redesign', 'on');
    else html.removeAttribute('data-redesign');
    html.setAttribute('data-theme', resolvedTheme);
    html.style.colorScheme = resolvedTheme;
    html.setAttribute('data-acc', activeAccKind);
    html.setAttribute('data-glass', glassBars ? 'on' : 'off');

    if (isHydrated) {
      try {
        localStorage.setItem('el_style', concept);
        localStorage.setItem('el_theme', themeMode);
        localStorage.setItem('el_theme_set', '1');
        localStorage.setItem('el_glass', glassBars ? '1' : '0');
      } catch { /* ignore */ }
    }

    let wasDimmed = false;
    let closeTimer = 0;
    const syncStatusBar = (forceOnClose = false) => {
      const domOverlayOpen = typeof document !== 'undefined' && Boolean(document.querySelector('.tt-modal-overlay'));
      const stateOverlayOpen = Boolean(
        sheetOpen ||
        breakdownState.open ||
        instTarget ||
        paySimState.open ||
        auditState.open ||
        reviewState.open
      );
      const dimmed = stateOverlayOpen || domOverlayOpen;
      const justClosed = !dimmed && wasDimmed;
      const shouldForceRefresh = !dimmed && (justClosed || forceOnClose);
      wasDimmed = dimmed;
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
      syncStatusBarTheme(concept, resolvedTheme, dimmed, shouldForceRefresh);
      if (justClosed) {
        closeTimer = window.setTimeout(() => {
          closeTimer = 0;
          if (!document.querySelector('.tt-modal-overlay')) {
            syncStatusBarTheme(concept, resolvedTheme, false, true);
          }
        }, 60);
      }
    };
    syncStatusBar(true);

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncStatusBar(false);
      });
    };

    let mo = null;
    if (typeof MutationObserver !== 'undefined' && document.body) {
      mo = new MutationObserver(scheduleSync);
      mo.observe(document.body, { childList: true, subtree: true });
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') syncStatusBar(true);
    };
    const onPageShow = () => syncStatusBar(true);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (closeTimer) clearTimeout(closeTimer);
      if (mo) mo.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [
    concept,
    themeMode,
    resolvedTheme,
    activeAccKind,
    glassBars,
    sheetOpen,
    breakdownState.open,
    instTarget,
    paySimState.open,
    auditState.open,
    reviewState.open,
    isHydrated,
  ]);

  // All normalized UI entries & active-month scoped data
  const activeLedgerMeta = (state.cfg?.viewer ? state.vbilling : state.billing)?.ledgerMeta || {};
  const allEntriesUi = useMemo(() => {
    const out = [];
    const opts = { accounts: view.accounts || [], ledgerMeta: activeLedgerMeta };
    for (const mk of view.months || []) {
      for (const e of (view.by?.[mk]?.entries || [])) {
        out.push(mapEntryToUi(e, view.pending, opts));
      }
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [view, activeLedgerMeta]);

  const setAccountPersisted = (next) => {
    setAccount(next);
    try { localStorage.setItem('el_acc', next); } catch { /* ignore */ }
  };

  const billingCtx = useBilling({
    state,
    view,
    account,
    setAccount: setAccountPersisted,
    allEntries: allEntriesUi,
    month: activeMonthKey,
    currency,
  });

  const enrichedAllEntriesUi = billingCtx.enrichedEntries;

  const monthsList = useMemo(() => {
    const byMonthUi = new Map();
    for (const tx of enrichedAllEntriesUi) {
      if (account !== 'all' && tx.account !== account) continue;
      const mk = String(tx.date || '').slice(0, 7);
      if (!mk) continue;
      if (!byMonthUi.has(mk)) byMonthUi.set(mk, []);
      byMonthUi.get(mk).push(tx);
    }
    return monthKeys.map((key) => {
      const sc = scopedMonth(view, key, account);
      const list = byMonthUi.get(key) || [];
      const spent = billingCtx.billingActive
        ? Math.round(
            list
              .filter((tx) => tx.type === 'expense' && !tx.isNonPurchase)
              .reduce((s, tx) => s + (Number(tx.amount) || 0), 0) * 100
          ) / 100
        : (sc.spent || 0);
      const realIncome = sc.realIncome ?? sc.income ?? 0;
      const net = Math.round((realIncome - spent) * 100) / 100;
      const count = billingCtx.billingActive
        ? list.filter((tx) => !tx.isFeeOrInterest).length
        : (sc.entries?.length || 0);
      return {
        key,
        label: util.keyLabel(key),
        short: util.keyShort(key),
        count,
        spent,
        income: realIncome,
        net,
        start: sc.start || 0,
        available: sc.available || 0,
      };
    });
  }, [monthKeys, view, account, enrichedAllEntriesUi, billingCtx.billingActive]);

  const scoped = useMemo(
    () => scopedMonth(view, activeMonthKey, account),
    [view, activeMonthKey, account]
  );

  const scopedEntriesUi = useMemo(() => {
    const opts = { accounts: view.accounts || [], ledgerMeta: activeLedgerMeta };
    return (scoped.entries || []).map((e) => mapEntryToUi(e, view.pending, opts));
  }, [scoped, view.pending, view.accounts, activeLedgerMeta]);

  const enrichedScopedEntriesUi = useMemo(
    () => scopedEntriesUi.map(billingCtx.enrichEntry),
    [scopedEntriesUi, billingCtx.enrichEntry]
  );

  const purchaseMonthSpent = useMemo(() => {
    if (!billingCtx.billingActive) return scoped.spent || 0;
    return Math.round(
      enrichedScopedEntriesUi
        .filter((tx) => tx.type === 'expense' && !tx.isNonPurchase)
        .reduce((s, tx) => s + (Number(tx.amount) || 0), 0) * 100
    ) / 100;
  }, [billingCtx.billingActive, scoped.spent, enrichedScopedEntriesUi]);

  const mappedSubs = useMemo(
    () => (view.subs || []).map((s) => mapSubToUi(s, view)),
    [view]
  );

  const effectiveBudget = useMemo(
    () => budgetForAccount(view, settings, account),
    [view, settings, account]
  );

  const nextSub = useMemo(() => {
    const live = mappedSubs.filter((s) => !s.paused && !s.ended && !s.noMoreRenewals);
    const due = live
      .filter((s) => !s.paidThisMonth && !s.skippedThisMonth)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return due[0] || live.sort((a, b) => a.daysLeft - b.daysLeft)[0] || null;
  }, [mappedSubs]);

  // Reset scroll to top on settings subpage switch (tabs preserve outgoing scroll during exit glide)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [settingsPage]);

  useEffect(() => {
    if (activeTab !== 'settings' || settingsPage !== 'subscriptions' || subsStyle !== 'arc') {
      setPassDeckOpen(false);
    }
  }, [activeTab, settingsPage, subsStyle]);

  const handleSelectTab = (tab) => {
    if (tab === 'settings' && activeTab === 'settings') {
      setSettingsPage('home');
    } else {
      setActiveTab(tab);
      if (tab !== 'settings') setSettingsPage('home');
    }
  };

  const navigateToActivity = ({ category, place, search } = {}) => {
    setActCatFilter(category || 'All');
    setActPlaceFilter(place || '');
    setActSearch(search || '');
    setActiveTab('activity');
  };

  // Real Mutations via store (guarded for locked statements with explicit re-open modal)
  const handleSaveTx = (payload) => {
    const data = {
      date: payload.date,
      description: payload.description,
      amount: payload.amount,
      type: payload.type,
      category: payload.category,
      sub: payload.sub,
      account: payload.account,
      seller: payload.seller,
      location: payload.location,
    };
    const billingOpts = payload.billingOpts || {};
    const toastLabel = payload.description || payload.sub || payload.feeLabel || 'Entry';
    if (payload.id) {
      const res = billingCtx.runWithLockGuard(() => {
        store.updateEntry(payload.id, data, billingOpts);
      }, `update "${toastLabel}"`);
      if (res.ok) {
        toast.success(`Updated "${toastLabel}"`);
      }
      return res.ok;
    } else {
      const res = billingCtx.runWithLockGuard(() => store.addEntry(data, billingOpts), `add "${toastLabel}"`);
      if (!res.ok) return false;
      const newId = res.result;
      if (payload.convertAfter) {
        // saved from "Convert to installments" on the new-entry sheet: open the convert sheet for it right away. The
        // entry is only in the queue until the next sync, and view() already merges the queue, so it is found offline.
        const v = store.view();
        const hit = v.by[util.monthKeyOf(payload.date)]?.entries.find((x) => x.id === newId);
        if (hit) setInstTarget({ tx: mapEntryToUi(hit, v.pending) });
      }
      if (payload.shouldAutoLocate && !util.isNonPhysicalOrOnlineEntry(data, billingOpts)) {
        util.currentLoc(6000).then((fix) => {
          if (!fix) return;
          const loc = util.fmtLoc(fix);
          const v = store.view();
          for (const k of v.months) {
            const hit = v.by[k].entries.find((x) => x.id === newId);
            if (hit && !hit.location) {
              try { store.updateEntry(newId, { ...hit, location: loc }); } catch { /* ignore locked auto-locate */ }
              break;
            }
          }
        });
      }
      if (!payload.convertAfter) toast.success(`Added ${toastLabel} (${payload.amount} ${currency})`);
      setMonth(util.monthKeyOf(payload.date));
      return true;
    }
  };

  const handleAddMultipleTx = (items) => {
    const res = billingCtx.runWithLockGuard(() => {
      store.addMany(items);
    }, `import ${items.length} entries`);
    if (!res.ok) return;
    if (items.length) setMonth(util.monthKeyOf(items[items.length - 1].date));
    toast.success(`Added ${items.length} ${items.length === 1 ? 'entry' : 'entries'}`);
  };

  const handleCopyTx = (tx) => {
    const raw = tx.raw || tx;
    const isFeeCopy = Boolean(tx.isFeeOrInterest);
    const isCaCopy = Boolean(tx.isCashAdvance);
    const copyMeta = tx.isCardEntry && (isFeeCopy || isCaCopy)
      ? {
          ...(tx.billingCard?.id ? { cardId: tx.billingCard.id } : {}),
          txType: tx.txType,
          ...(isFeeCopy && tx.feeType ? { feeType: tx.feeType } : {}),
        }
      : undefined;
    const res = billingCtx.runWithLockGuard(() => {
      store.addEntry({
        date: util.todayStr(),
        description: raw.description || tx.title,
        amount: raw.amount,
        type: raw.type || (tx.type === 'income' ? 'Income' : 'Expense'),
        category: (isFeeCopy || isCaCopy) ? '' : raw.category,
        sub: (isFeeCopy || isCaCopy) ? '' : (raw.sub || tx.subCategory),
        account: raw.account,
        seller: isFeeCopy ? undefined : raw.seller,
        location: (isFeeCopy || util.isNonPhysicalOrOnlineEntry(raw)) ? undefined : raw.location,
      }, copyMeta);
    }, `copy "${tx.title}"`);
    if (res.ok) toast.success(`Copied "${tx.title}" to today`);
  };

  const handleDeleteTx = (tx) => {
    const res = billingCtx.runWithLockGuard(() => store.deleteEntry(tx.id), `delete "${tx.title}"`);
    if (!res.ok) return;
    const trashId = res.result;
    util.haptic(16);
    toast(`Deleted "${tx.title}"`, {
      duration: 7000,
      action: trashId
        ? {
            label: 'Undo',
            onClick: () => {
              const r = billingCtx.runWithLockGuard(() => store.restoreTrash(trashId), `restore "${tx.title}"`);
              if (r.ok && r.result) {
                util.haptic(10);
                toast.success(`Restored "${tx.title}"`);
              } else if (r.ok && !r.result) {
                toast.error('Entry was already restored or removed');
              }
            },
          }
        : undefined,
    });
  };

  const handleBulkDelete = (ids) => {
    const res = billingCtx.runWithLockGuard(() => ids.map((id) => store.deleteEntry(id)).filter(Boolean), `delete ${ids.length} entries`);
    if (!res.ok || !res.result.length) return;
    const trashIds = res.result;
    util.haptic(18);
    toast(`Deleted ${trashIds.length} entries`, {
      duration: 7000,
      action: {
        label: 'Undo',
        onClick: () => {
          const r = billingCtx.runWithLockGuard(
            () => trashIds.map((tid) => store.restoreTrash(tid)).filter(Boolean),
            'restore deleted entries'
          );
          if (r.ok && r.result.length > 0) {
            util.haptic(10);
            toast.success(`Restored ${r.result.length} ${r.result.length === 1 ? 'entry' : 'entries'}`);
          } else if (r.ok) {
            toast.error('Entries were already restored or removed');
          }
        },
      },
    });
  };

  const handleBulkMoveAccount = (ids, nextAccount) => {
    const res = billingCtx.runWithLockGuard(() => {
      for (const id of ids) {
        const hit = allEntriesUi.find((e) => e.id === id);
        if (!hit) continue;
        const r = hit.raw || hit;
        store.updateEntry(id, {
          date: r.date,
          description: r.description,
          amount: r.amount,
          type: r.type,
          category: r.category,
          sub: r.sub,
          account: nextAccount,
          seller: r.seller,
          location: r.location,
        });
      }
    }, `move ${ids.length} entries to ${nextAccount}`);
    if (res.ok) toast.success(`Moved ${ids.length} entries to ${nextAccount}`);
  };

  const handleBulkChangeCategory = (ids, nextCat, nextSub) => {
    let count = 0;
    const res = billingCtx.runWithLockGuard(() => {
      for (const id of ids) {
        const hit = allEntriesUi.find((e) => e.id === id);
        if (!hit || hit.type !== 'expense') continue;
        const r = hit.raw || hit;
        store.updateEntry(id, {
          date: r.date,
          description: r.description,
          amount: r.amount,
          type: 'Expense',
          category: nextCat,
          sub: nextSub,
          account: r.account,
          seller: r.seller,
          location: r.location,
        });
        count++;
      }
    }, `update category for ${ids.length} entries`);
    if (res.ok) toast.success(`Updated category for ${count} expenses`);
  };

  const handleBulkClearLocation = (ids) => {
    let count = 0;
    const res = billingCtx.runWithLockGuard(() => {
      for (const id of ids) {
        const hit = allEntriesUi.find((e) => e.id === id);
        if (!hit) continue;
        const r = hit.raw || hit;
        if (!r.location && !hit.locationRaw) continue;
        store.updateEntry(id, {
          date: r.date,
          description: r.description,
          amount: r.amount,
          type: r.type,
          category: r.category,
          sub: r.sub,
          account: r.account,
          seller: r.seller,
          location: '',
        });
        count++;
      }
    }, `remove location from ${ids.length} entries`);
    if (res.ok) {
      if (count > 0) toast.success(`Removed location from ${count} ${count === 1 ? 'entry' : 'entries'}`);
      else toast.info('Selected entries have no location');
    }
  };

  // Real Subscription Actions
  const handleRateSub = (subId, ratingId) => {
    const sub = view.subs.find((s) => s.id === subId);
    if (!sub) return;
    const emoji = toStoreRating(ratingId);
    store.saveSubscription({ ...sub, rating: sub.rating === emoji ? '' : emoji });
  };

  const handleLogSubPaid = (sub) => {
    const today = util.todayStr();
    store.addEntry({
      date: sub.thisDate && sub.thisDate <= today && sub.thisDate.slice(0, 7) === today.slice(0, 7) ? sub.thisDate : today,
      description: sub.name,
      amount: sub.amount,
      type: 'Expense',
      category: sub.category || 'Subscriptions',
      sub: sub.sub || sub.category || 'Other Services',
      account: sub.account || mappedAccounts[0]?.name || '',
      seller: sub.name,
    });
    toast.success(`Logged ${sub.name} (${sub.amount} ${currency})`);
  };

  const handleSkipSubMonth = (sub) => {
    const rawSub = view.subs.find((s) => s.id === sub.id);
    if (!rawSub) return;
    const key = subStateOf(rawSub).key;   // this month, or the renewal month of a yearly plan
    const nextSkipped = rawSub.skipped === key ? '' : key;
    store.saveSubscription({ ...rawSub, skipped: nextSkipped });
    toast(nextSkipped ? `Skipped ${sub.name} this month` : `Restored ${sub.name} this month`);
  };

  const handleSaveSub = (payload) => {
    store.saveSubscription(payload);
    toast.success(payload.id ? `Updated ${payload.name}` : `Added ${payload.name}`);
  };

  // Delete at once, with Undo for 8 s: re-saves the same id with every field
  const handleDeleteSub = (id) => {
    const raw = view.subs.find((s) => s.id === id);
    store.deleteSubscription(id);
    if (!raw) return;
    toast(`Deleted ${raw.name}`, {
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: () => {
          try {
            store.saveSubscription({ ...raw });
            toast.success(`Restored ${raw.name}`);
          } catch (err) {
            toast.error(err.message || 'Could not restore');
          }
        },
      },
    });
  };

  const handlePatchSub = (id, patch, msg) => {
    const raw = view.subs.find((s) => s.id === id);
    if (!raw) return;
    store.saveSubscription({ ...raw, ...patch });
    if (msg) toast(msg);
  };

  const handleDisconnect = async () => {
    if (isViewer) {
      await store.leaveViewer();
      try { localStorage.removeItem(VLINK_KEY); } catch { /* ignore */ }
      setActiveTab('home');
      setSettingsPage('home');
      store.sync();
    } else {
      try { localStorage.removeItem('el_lock'); } catch { /* ignore */ }
      await store.disconnect();
      setActiveTab('home');
      setSettingsPage('home');
    }
  };

  const monthObj = monthsList.find((m) => m.key === activeMonthKey) || { label: activeMonthKey };

  const anySheetOpen = sheetOpen || Boolean(instTarget) || paySimState.open || auditState.open || reviewState.open || Boolean(billingCtx.lockPrompt);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__elBillingDiagnostic = (cardId) => billingCtx.logDueNextDiagnostic?.(cardId);
    return () => { delete window.__elBillingDiagnostic; };
  }, [billingCtx.logDueNextDiagnostic]);
  const topChromeRef = useRef(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!isConnected || !topChromeRef.current) {
      root.style.setProperty('--top-chrome-h', '0px');
      return undefined;
    }
    const el = topChromeRef.current;
    const update = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      root.style.setProperty('--top-chrome-h', `${h}px`);
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [isConnected, isRedesign, activeTab, settingsPage, state.readOnlySchema, billingCtx.billingActive, billingCtx.isCashSelected]);

  return (
    <div id="desktop-backdrop">
      <div
        id="phone-shell"
        style={anySheetOpen && !isRedesign ? { backgroundColor: '#000000' } : undefined}
      >
        {/* Editorial Grain Overlay */}
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full z-40 editorial-grain"
          aria-hidden="true"
        >
          <filter id="editorialNoise">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.82"
              numOctaves="3"
              stitchTiles="stitch"
            />
          </filter>
          <rect width="100%" height="100%" filter="url(#editorialNoise)" />
        </svg>

        {/* Dynamic Island Toasts */}
        <DynamicIslandToaster resolvedTheme={resolvedTheme} isRedesign={isRedesign} />

        <AnimatePresence mode="wait" initial={false}>
          {!isConnected ? (
            <motion.div
              key="onboarding"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <OnboardingView
                initialUrl={urlPrefill.url}
                initialKey={urlPrefill.key}
              />
            </motion.div>
          ) : (
            <motion.div
              key="stage"
              id="phone-stage"
              initial={false}
              animate={
                anySheetOpen
                  ? prefersReducedMotion
                    ? { opacity: 0.88 }
                    : { scale: 0.88, y: 16, borderRadius: '24px', opacity: 0.85 }
                  : { scale: 1, y: 0, borderRadius: '0px', opacity: 1, transitionEnd: { transform: 'none' } }
              }
              exit={{ opacity: 0 }}
              transition={scaleSpring({ type: 'spring', stiffness: 320, damping: 29 }, speedNum)}
              className="relative flex-1 min-h-0 flex flex-col overflow-hidden"
              style={{ backgroundColor: 'var(--bg-app)', transformOrigin: '50% 20%' }}
            >
              <div ref={topChromeRef} className="shrink-0" data-testid="top-chrome">
                <TopBar
                  activeTab={activeTab}
                  settingsPage={settingsPage}
                  onBackSettings={() => setSettingsPage((p) => (p.startsWith('card:') ? 'wallets' : 'home'))}
                  month={activeMonthKey}
                  setMonth={setMonth}
                  months={monthsList}
                  account={account}
                  syncStatus={state.status}
                  pendingCount={state.queue?.length || 0}
                  onSync={() => syncNow()}
                  isViewer={isViewer}
                  currency={currency}
                  privacyBlur={privacyBlur}
                  isRedesign={isRedesign}
                  concept={concept}
                  onSetConcept={(s) => store.saveSettings({ style: s })}
                  themeMode={themeMode}
                  resolvedTheme={resolvedTheme}
                  onSetTheme={(m) => store.saveSettings({ theme: m })}
                  userName={userName}
                  onSetUserName={setUserName}
                  allEntries={enrichedAllEntriesUi}
                  monthSpent={purchaseMonthSpent}
                  effectiveBudget={effectiveBudget}
                  nextSub={nextSub}
                  hideMobileSubbar={false}
                />

                <PreviewBanner state={state} isViewer={isViewer} />
              </div>

              <div className="relative flex-1 min-h-0 overflow-hidden">
                <AnimatePresence initial={false} custom={screenCustom}>
                  <motion.div
                    key={activeTab}
                    ref={scrollRef}
                    custom={screenCustom}
                    variants={screenVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    data-screen-tab={activeTab}
                    className="absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar scroll-fade-y"
                  >
                    <ErrorBoundary title="This tab ran into a problem" resetKeys={[activeTab]}>
              {activeTab === 'home' && (
                <HomeView
                  concept={concept}
                  account={account}
                  setAccount={setAccountPersisted}
                  month={activeMonthKey}
                  months={monthsList}
                  accounts={mappedAccounts}
                  allEntries={enrichedAllEntriesUi}
                  monthEntries={enrichedScopedEntriesUi}
                  monthStart={scoped.start || 0}
                  monthAvailable={scoped.available || 0}
                  monthIncome={scoped.realIncome ?? 0}
                  monthCardPayments={scoped.cardPayments ?? 0}
                  monthRefunds={scoped.refunds ?? 0}
                  monthSpent={purchaseMonthSpent}
                  effectiveBudget={effectiveBudget}
                  subscriptions={mappedSubs}
                  catOrder={view.categories?.order || []}
                  currency={currency}
                  privacyBlur={privacyBlur}
                  onTogglePrivacy={() => store.saveSettings({ hideBalance: !privacyBlur })}
                  activeFlipMode={hiddenFlipTile}
                  onOpenBreakdown={(m, originRect) => {
                    setHiddenFlipTile(m);
                    setBreakdownState({ open: true, mode: m, originRect });
                  }}
                  onEditTx={(tx) => {
                    setInitialQuickText('');
                    setInitialQuickMsgs([]);
                    setEntryPresetType('');
                    setEditingTx(tx);
                    setSheetOpen(true);
                  }}
                  onDeleteTx={handleDeleteTx}
                  onInstallmentsTx={installmentsOn ? handleInstallmentsTx : undefined}
                  onNavigateActivity={navigateToActivity}
                  onNavigateSubscriptions={() => {
                    setActiveTab('settings');
                    setSettingsPage('subscriptions');
                  }}
                  onNavigateBudget={() => {
                    setActiveTab('settings');
                    setSettingsPage('budget');
                  }}
                  hasSwipedHint={hasSwipedHint}
                  onFirstSwipe={() => setHasSwipedHint(true)}
                  isViewer={isViewer}
                  isReadOnly={isReadOnly}
                  viewerInfo={state.snap?.viewer || null}
                  view={view}
                  installmentsOn={installmentsOn}
                  onOpenPlan={openPlan}
                  billingCtx={billingCtx}
                  onOpenPaySim={(cid) => setPaySimState({ open: true, cardId: cid || 'all' })}
                  onOpenAudit={(cid) => setAuditState({ open: true, cardId: cid || 'all' })}
                />
              )}

              {activeTab === 'activity' && (
                <ActivityView
                  concept={concept}
                  month={activeMonthKey}
                  account={account}
                  accounts={mappedAccounts}
                  categories={view.categories || { order: [], map: {} }}
                  entries={enrichedAllEntriesUi}
                  currency={currency}
                  searchQuery={actSearch}
                  setSearchQuery={setActSearch}
                  catFilter={actCatFilter}
                  setCatFilter={setActCatFilter}
                  placeFilter={actPlaceFilter}
                  setPlaceFilter={setActPlaceFilter}
                  privacyBlur={privacyBlur}
                  onEditTx={(tx) => {
                    setInitialQuickText('');
                    setInitialQuickMsgs([]);
                    setEntryPresetType('');
                    setEditingTx(tx);
                    setSheetOpen(true);
                  }}
                  onDeleteTx={handleDeleteTx}
                  onInstallmentsTx={installmentsOn ? handleInstallmentsTx : undefined}
                  onBulkDelete={handleBulkDelete}
                  onBulkMoveAccount={handleBulkMoveAccount}
                  onBulkChangeCategory={handleBulkChangeCategory}
                  onBulkClearLocation={handleBulkClearLocation}
                  hasSwipedHint={hasSwipedHint}
                  onFirstSwipe={() => setHasSwipedHint(true)}
                  isViewer={isViewer}
                  isReadOnly={isReadOnly}
                  billingCtx={billingCtx}
                  onOpenFeeEntry={() => {
                    setInitialQuickText('');
                    setInitialQuickMsgs([]);
                    setEditingTx(null);
                    setEntryPresetType('fee');
                    setSheetOpen(true);
                  }}
                  onOpenReview={openReviewSheet}
                />
              )}

              {activeTab === 'insights' && (
                <InsightsView
                  concept={concept}
                  viewData={view}
                  month={activeMonthKey}
                  months={monthsList}
                  account={account}
                  accounts={mappedAccounts}
                  allEntries={enrichedAllEntriesUi}
                  monthEntries={enrichedScopedEntriesUi}
                  catOrder={view.categories?.order || []}
                  monthlyBudget={effectiveBudget}
                  currency={currency}
                  privacyBlur={privacyBlur}
                  onNavigateActivity={navigateToActivity}
                  isReadOnly={isReadOnly}
                  billingCtx={billingCtx}
                  onOpenAudit={(cid) => setAuditState({ open: true, cardId: cid || 'all' })}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  concept={concept}
                  setConcept={(s) => store.saveSettings({ style: s })}
                  themeMode={themeMode}
                  setThemeMode={(m) => store.saveSettings({ theme: m })}
                  userName={userName}
                  setUserName={setUserName}
                  glassBars={glassBars}
                  setGlassBars={(g) => store.saveSettings({ glass: g })}
                  animSpeed={animSpeed}
                  setAnimSpeed={setAnimSpeed}
                  navStyle={navStyle}
                  setNavStyle={(n) => store.saveSettings({ navStyle: n })}
                  subsStyle={subsStyle}
                  setSubsStyle={(ss) => store.saveSettings({ subsStyle: ss === 'arc' ? 'pass' : 'flip' })}
                  onPassDeckOpenChange={setPassDeckOpen}
                  settingsPage={settingsPage}
                  setSettingsPage={setSettingsPage}
                  state={state}
                  viewData={view}
                  accounts={mappedAccounts}
                  allAccounts={view.accounts || []}
                  allEntries={enrichedAllEntriesUi}
                  subscriptions={mappedSubs}
                  categories={view.categories || { order: [], map: {} }}
                  currency={currency}
                  setCurrency={(c) => store.saveSettings({ currency: c.trim() })}
                  monthlyBudget={monthlyBudget}
                  setMonthlyBudget={(b) => store.saveSettings({ budget: b })}
                  fuelCutoff={fuelCutoff}
                  setFuelCutoff={(f) => store.saveSettings({ fuelCutoff: f })}
                  fuelVehicles={fuelVehicles}
                  setFuelVehicles={(l) => store.setFuelVehicles(l)}
                  locCapture={locCapture}
                  setLocCapture={(v) => store.saveSettings({ locCapture: v })}
                  privacyBlur={privacyBlur}
                  onTogglePrivacy={() => store.saveSettings({ hideBalance: !privacyBlur })}
                  isDemo={isDemo}
                  isViewer={isViewer}
                  isReadOnly={isReadOnly}
                  onSyncNow={() => syncNow()}
                  onRateSubscription={handleRateSub}
                  onLogSubPaid={handleLogSubPaid}
                  onSkipSubMonth={handleSkipSubMonth}
                  onSaveSubscription={handleSaveSub}
                  onDeleteSubscription={handleDeleteSub}
                  onPatchSubscription={handlePatchSub}
                  onRestoreTrash={(tid) => {
                    const r = billingCtx.runWithLockGuard(() => store.restoreTrash(tid), 'restore this deleted entry');
                    if (r.ok) toast.success('Restored entry');
                  }}
                  onEmptyTrash={() => {
                    store.clearTrash();
                    toast('Trash emptied');
                  }}
                  onDisconnect={handleDisconnect}
                  installmentsOn={installmentsOn}
                  instThreshold={instThreshold}
                  setInstThreshold={(n) => store.saveSettings({ instThreshold: n })}
                  onOpenPlan={openPlan}
                  billingCtx={billingCtx}
                  onOpenReview={openReviewSheet}
                />
              )}
                    </ErrorBoundary>
                  </motion.div>
                </AnimatePresence>
              </div>

              <BottomNav
                activeTab={activeTab}
                onSelectTab={handleSelectTab}
                onOpenAdd={() => {
                  setInitialQuickText('');
                  setInitialQuickMsgs([]);
                  setEntryPresetType('');
                  setEditingTx(null);
                  setSheetOpen(true);
                }}
                navStyle={navStyle}
                concept={concept}
                hidden={passDeckOpen}
                isViewer={isReadOnly}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Entry Sheet (Keypad / Details / Calendar / Quick Add) */}
        {!isReadOnly && (
          <EntrySheet
            concept={concept}
            open={sheetOpen}
            onClose={() => {
              setSheetOpen(false);
              setEditingTx(null);
              setEntryPresetType('');
              setInitialQuickText('');
              setInitialQuickMsgs([]);
            }}
            editingTx={editingTx}
            initialQuickText={initialQuickText}
            initialQuickMsgs={initialQuickMsgs}
            onDismissSmsIds={(ids) => markSmsDone(ids)}
            activeAccount={account}
            accounts={mappedAccounts}
            categories={view.categories || { order: [], map: {} }}
            allEntries={enrichedAllEntriesUi}
            fuelCutoff={fuelCutoff}
            fuelVehicles={fuelVehicles}
            fuelVehiclesKey={fuelVehiclesKey}
            currency={currency}
            locCapture={locCapture}
            voiceLang={voiceLang}
            onSaveTx={handleSaveTx}
            onAddMultipleTx={handleAddMultipleTx}
            onDuplicateTx={handleCopyTx}
            onDeleteTx={handleDeleteTx}
            installmentsOn={installmentsOn}
            instThreshold={instThreshold}
            onConvertInstallments={(tx) => {
              setSheetOpen(false);
              setEditingTx(null);
              setInstTarget({ tx });
            }}
            billingCtx={billingCtx}
            presetBillingType={entryPresetType}
            privacyBlur={privacyBlur}
          />
        )}

        {!isReadOnly && (
          <InstallmentSheet
            open={Boolean(instTarget)}
            target={instTarget}
            view={view}
            currency={currency}
            billingCtx={billingCtx}
            privacyBlur={privacyBlur}
            onClose={() => setInstTarget(null)}
            onOpenWallets={() => {
              setInstTarget(null);
              setActiveTab('settings');
              setSettingsPage('wallets');
            }}
          />
        )}

        {/* Payment Simulator Bottom Sheet */}
        {!isReadOnly && billingCtx.billingActive && (
          <PaymentSimulatorSheet
            open={paySimState.open}
            cardId={paySimState.cardId}
            billingCtx={billingCtx}
            currency={currency}
            privacyBlur={privacyBlur}
            onClose={() => setPaySimState({ open: false, cardId: null })}
          />
        )}

        {/* Due Next Audit & Sum Proof Diagnostic Sheet */}
        {billingCtx.billingActive && (
          <DueNextDiagnosticSheet
            open={auditState.open}
            cardId={auditState.cardId}
            billingCtx={billingCtx}
            currency={currency}
            privacyBlur={privacyBlur}
            isReadOnly={isReadOnly}
            onOpenReview={openReviewSheet}
            onClose={() => setAuditState({ open: false, cardId: null })}
          />
        )}

        {/* Needs Review Resolution & Missing/Duplicate Charge Check Sheet */}
        {billingCtx.billingActive && (
          <NeedsReviewSheet
            open={reviewState.open}
            initialTab={reviewState.tab}
            focusEntryId={reviewState.focusEntryId}
            billingCtx={billingCtx}
            currency={currency}
            privacyBlur={privacyBlur}
            isReadOnly={isReadOnly}
            onOpenAddEntry={() => {
              setInitialQuickText('');
              setInitialQuickMsgs([]);
              setEntryPresetType('');
              setEditingTx(null);
              setSheetOpen(true);
            }}
            onClose={() => setReviewState({ open: false, tab: 'review', focusEntryId: null })}
          />
        )}

        {/* Locked Statement Explicit Re-open Modal */}
        <LockedStatementModal
          prompt={billingCtx.lockPrompt}
          onConfirm={() => {
            try {
              const res = billingCtx.confirmReopenAndRetry();
              if (res.ok) toast.success('Statement re-opened and change saved');
            } catch (e) {
              toast.error(e.message || 'Could not re-open statement');
            }
          }}
          onClose={billingCtx.dismissLockPrompt}
        />

        {/* Hero 3D Flip Modal */}
        <HeroFlipModal
          open={breakdownState.open}
          initialMode={breakdownState.mode}
          originRect={breakdownState.originRect}
          onClose={() => setBreakdownState((s) => ({ ...s, open: false }))}
          onSideChange={(nextSide) => setHiddenFlipTile(nextSide)}
          onRevealTile={() => setHiddenFlipTile(null)}
          onClosed={() => setHiddenFlipTile(null)}
          monthLabel={monthObj.label || activeMonthKey}
          accountLabel={account === 'all' ? 'All accounts' : account}
          entries={enrichedScopedEntriesUi}
          catOrder={view.categories?.order || []}
          currency={currency}
          privacyBlur={privacyBlur}
        />
      </div>
    </div>
  );
}
