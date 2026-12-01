import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import NumberFlow from '@number-flow/react';
import {
  CreditCard,
  Sliders,
  Palette,
  ShieldCheck,
  Share2,
  Trash2,
  ChevronRight,
  Plus,
  Check,
  RotateCcw,
  Lock,
  Copy,
  RefreshCw,
  Download,
  Upload,
  FileSpreadsheet,
  Smartphone,
  CloudUpload,
  Info,
  ExternalLink,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatAmt, formatEGP } from '../lib/helpers';
import {
  APP_VERSION,
  buildWorkbook,
  cashLeft,
  cashStartFor,
  decodeText,
  FUEL_BIG_FILL,
  getFitInfo,
  hardReload,
  lk,
  parseWorkbook,
  readCsvEntries,
  SCRIPT_LATEST,
  spotCandidates,
  store,
  subsV12,
  util,
  vault,
  viewLinkUrl,
} from '../lib/bridge';
import SlidingHighlight from './SlidingHighlight';
import WalletStack3D from './WalletStack3D';
import ArcWalletStack from './ArcWalletStack';
import { SubForm, SubLogo, CancelSheet, fmtDate } from './SubParts';
import { PlansCard, StatementCard, ordinal } from './Installments';

export default function SettingsView({
  concept,
  setConcept,
  themeMode,
  setThemeMode,
  glassBars,
  setGlassBars,
  navStyle,
  setNavStyle,
  subsStyle,
  setSubsStyle,
  onPassDeckOpenChange,
  settingsPage,
  setSettingsPage,
  state,
  viewData,
  accounts = [],
  allAccounts = [],
  allEntries = [],
  subscriptions = [],
  categories = { order: [], map: {} },
  currency = 'EGP',
  setCurrency,
  monthlyBudget = 0,
  setMonthlyBudget,
  fuelCutoff = FUEL_BIG_FILL,
  setFuelCutoff,
  locCapture = true,
  setLocCapture,
  privacyBlur = false,
  onTogglePrivacy,
  isDemo = false,
  isViewer = false,
  onSyncNow,
  onRateSubscription,
  onLogSubPaid,
  onSkipSubMonth,
  onSaveSubscription,
  onDeleteSubscription,
  onPatchSubscription,
  onRestoreTrash,
  onEmptyTrash,
  onDisconnect,
  installmentsOn = false,
  instThreshold = 5000,
  setInstThreshold,
  onOpenPlan,
}) {
  const [focusedSubId, setFocusedSubId] = useState(null);
  const [showSubForm, setShowSubForm] = useState(false);
  const [subPreset, setSubPreset] = useState(null);
  const [cancelSub, setCancelSub] = useState(null);
  const [showHiddenSugg, setShowHiddenSugg] = useState(false);

  // Accounts & budget states
  const [newAccType, setNewAccType] = useState('card');
  const [newAccName, setNewAccName] = useState('');
  const [newAccLimit, setNewAccLimit] = useState('');
  const [deleteAccState, setDeleteAccState] = useState(null); // { name, mode, to, keep: Set }

  // Share viewer states
  const [shareName, setShareName] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [shareCreated, setShareCreated] = useState(null);
  const [viewersList, setViewersList] = useState(null);
  const [shareBusy, setShareBusy] = useState(false);

  // Import/Export & Lock & Vault states
  const fileInputRef = useRef(null);
  const [importKind, setImportKind] = useState('xlsx');
  const [importPreview, setImportPreview] = useState(null);
  const [pinModal, setPinModal] = useState(null); // null | { mode: 'ask'|'set'|'change', resolve }
  const [pinValue, setPinValue] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [vaultModal, setVaultModal] = useState(null); // null | 'on'|'change'|'off'
  const [vaultCurPass, setVaultCurPass] = useState('');
  const [vaultNewPass, setVaultNewPass] = useState('');
  const [vaultConfirmPass, setVaultConfirmPass] = useState('');
  const [updatingScript, setUpdatingScript] = useState(false);
  const [scriptUpdateBlocked, setScriptUpdateBlocked] = useState(false);
  const [copiedLoader, setCopiedLoader] = useState(false);
  const [armedDisconnect, setArmedDisconnect] = useState(false);
  const [demoOffline, setDemoOffline] = useState(() => {
    try { return localStorage.getItem('el_demo_offline') === '1'; } catch { return false; }
  });

  useEffect(() => {
    setFocusedSubId(null);
  }, [subsStyle]);

  useEffect(() => {
    onPassDeckOpenChange?.(subsStyle === 'arc' && Boolean(focusedSubId));
  }, [subsStyle, focusedSubId, onPassDeckOpenChange]);

  useEffect(() => {
    if (settingsPage === 'share' && !isViewer && !viewersList && !shareBusy) {
      setShareBusy(true);
      store
        .shareList()
        .then((l) => setViewersList(l))
        .catch(() => setViewersList([]))
        .finally(() => setShareBusy(false));
    }
  }, [settingsPage, isViewer, viewersList, shareBusy]);

  // Ended (cancelled and past their end date) live in their own collapsed list, not in the stacks or totals
  const stackSubs = useMemo(() => subscriptions.filter((s) => !s.ended), [subscriptions]);
  const endedSubs = useMemo(() => subscriptions.filter((s) => s.ended), [subscriptions]);

  const upcoming14 = useMemo(
    () =>
      stackSubs
        .filter((s) => !s.paused && !s.paidThisMonth && !s.skippedThisMonth && !s.noMoreRenewals && s.daysLeft <= 14)
        .sort((a, b) => a.daysLeft - b.daysLeft),
    [stackSubs]
  );

  const sleepyAnnualSavings = useMemo(
    () =>
      stackSubs
        .filter((s) => !s.paused && !s.noMoreRenewals && s.rating === 'sleep')
        .reduce((sum, s) => sum + s.costs.year, 0),
    [stackSubs]
  );

  // Spotted recurring purchases not yet in subscriptions (the same helper as js/subs.js)
  const ignoredSugg = store.ignoredSuggestions();   // synced via the sheet's Prefs tab (script v12), else this device only
  const spotted = useMemo(() => spotCandidates(viewData, ignoredSugg), [subscriptions, viewData, ignoredSugg.join('|')]);
  const spottedSubs = spotted.list;
  const ignoreSuggestion = (key) => store.setIgnoredSuggestions([...ignoredSugg, key]);
  const unignoreSuggestion = (key) => store.setIgnoredSuggestions(ignoredSugg.filter((k) => k !== key));

  const canV12 = subsV12(state);
  const openNewSubForm = (preset = null) => {
    setSubPreset(preset || {});
    setShowSubForm(true);
  };
  const closeSubForm = () => {
    setShowSubForm(false);
    setSubPreset(null);
  };
  const saveSub = (payload) => {
    onSaveSubscription(payload);
    closeSubForm();
  };
  const patchSub = (sub, patch, msg) => onPatchSubscription?.(sub.id, patch, msg);
  const subHandlers = isViewer
    ? {}
    : {
        onSaveSub: (payload) => onSaveSubscription(payload),
        onPauseSub: (sub) => patchSub(sub, { paused: !sub.paused }, sub.paused ? `${sub.name} resumed` : `${sub.name} paused · left out of totals`),
        onRequestCancel: (sub) => setCancelSub(sub),
        onUndoCancel: (sub) => patchSub(sub, { ends: '' }, `${sub.name} will keep renewing`),
      };

  // Account helpers
  const handleAddAccount = (e) => {
    e.preventDefault();
    const err = store.nameError(newAccName, allAccounts.map((a) => a.name));
    if (err) {
      toast.error(err);
      return;
    }
    const lim = parseFloat(String(newAccLimit || '').replace(/,/g, ''));
    store.addAccount(newAccName.trim(), newAccType, Number.isFinite(lim) && lim > 0 ? lim : 0);
    setNewAccName('');
    setNewAccLimit('');
    toast.success('Account added');
  };

  const handleLimitBlur = (acc, rawVal) => {
    const n = parseFloat(String(rawVal || '').replace(/,/g, '').trim());
    const val = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
    if (acc.type === 'cash') {
      store.updateAccount(acc.name, { limit: val ? cashStartFor(viewData, acc, val) : 0 });
      toast.success(val ? 'Cash on hand updated' : 'Cash balance tracking removed');
    } else {
      store.updateAccount(acc.name, { limit: val });
      toast.success(val ? 'Monthly limit saved' : 'Monthly limit removed');
    }
  };

  // Real Lock methods
  const lockCfg = state.settings?.lock || { method: 'off', delay: 60 };
  const lockMethod = lockCfg.method || 'off';
  const lockDelay = lockCfg.delay == null ? 60 : lockCfg.delay;

  const askPinPromise = () =>
    new Promise((resolve) => {
      setPinValue('');
      setPinConfirm('');
      setPinModal({ mode: 'ask', resolve });
    });

  const handleLockMethod = async (want) => {
    if (want === lockMethod) return;
    try {
      if (want === 'off') {
        await lk.verifyOwner(askPinPromise);
        await lk.disableLock();
        toast.success('App lock turned off');
      } else if (want === 'bio') {
        if (lockMethod === 'pin') await lk.verifyOwner(askPinPromise);
        await lk.enableBio(lockDelay);
        toast.success('Face ID / Passkey lock is on');
      } else if (want === 'pin') {
        if (lockMethod === 'bio') await lk.verifyOwner(askPinPromise);
        setPinValue('');
        setPinConfirm('');
        setPinModal({ mode: 'set' });
      }
    } catch (err) {
      toast.error(err?.name === 'NotAllowedError' ? 'Cancelled' : err?.message || 'Could not change lock');
    }
  };

  const handlePinSubmit = async (e) => {
    e.preventDefault();
    if (!pinModal) return;
    if (pinModal.mode === 'ask') {
      const r = pinModal.resolve;
      const val = pinValue;
      setPinModal(null);
      r?.(val);
      return;
    }
    if (!/^\d{4,8}$/.test(pinValue)) {
      toast.error('Use 4 to 8 digits');
      return;
    }
    if (pinValue !== pinConfirm) {
      toast.error('PINs do not match');
      return;
    }
    try {
      await lk.enablePin(pinValue, lockDelay);
      setPinModal(null);
      toast.success('PIN lock saved');
    } catch (err) {
      toast.error(err?.message || 'Could not save PIN');
    }
  };

  // Real Vault encryption
  const vaultMode = vault.mode();
  const handleVaultSubmit = async (e) => {
    e.preventDefault();
    try {
      if (vaultModal === 'off') {
        if (!(await vault.check(vaultCurPass))) {
          toast.error('Wrong passphrase');
          return;
        }
        vault.forget();
        await store.persistEverything();
        setVaultModal(null);
        toast.success('Encryption turned off');
        return;
      }
      if (vaultNewPass.length < vault.MIN_LENGTH) {
        toast.error(`Use at least ${vault.MIN_LENGTH} characters`);
        return;
      }
      if (/^\d+$/.test(vaultNewPass) && vaultNewPass.length < 12) {
        toast.error('Digits alone are easy to guess — add letters');
        return;
      }
      if (vaultNewPass !== vaultConfirmPass) {
        toast.error('Passphrases do not match');
        return;
      }
      if (vaultModal === 'change') {
        await vault.changePassphrase(vaultCurPass, vaultNewPass);
        setVaultModal(null);
        toast.success('Passphrase changed');
        return;
      }
      await vault.create(vaultNewPass);
      await store.persistEverything();
      setVaultModal(null);
      toast.success('Data encrypted');
    } catch (err) {
      toast.error(err?.message || 'Encryption update failed');
    }
  };

  // Real Import / Export
  const handleExportXlsx = async () => {
    try {
      const bytes = buildWorkbook({
        months: viewData.months,
        by: viewData.by,
        categories: viewData.categories,
        accounts: viewData.accounts,
      });
      const blob = new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const res = await util.saveFile('Expense Log.xlsx', blob);
      if (res !== 'cancelled') toast.success('Excel workbook ready');
    } catch (err) {
      toast.error(err?.message || 'Could not export Excel file');
    }
  };

  const handleExportCsv = async () => {
    const rows = store.exportCsv();
    const text = rows.map((r) => r.map(util.csvEscape).join(',')).join('\n');
    await util.saveFile('expense-log.csv', new Blob([text], { type: 'text/csv' }));
    toast.success('CSV exported');
  };

  const computeImport = (res, name, kind, createMissing) => {
    const defAcc = allAccounts[0]?.name || '';
    const keyOf = (e) =>
      [e.date, e.description, Number(e.amount).toFixed(2), e.type, e.category, e.sub, e.account || defAcc].join('|');
    const have = new Map();
    for (const k of viewData.months) {
      for (const e of viewData.by[k].entries) {
        have.set(keyOf(e), (have.get(keyOf(e)) || 0) + 1);
      }
    }
    const candidates = res.entries.slice();
    const skipped = [];
    let fixable = 0;
    for (const sk of res.skipped) {
      if (!sk.fix) { skipped.push(sk); continue; }
      const e = sk.fix;
      const catOk = !store.nameError(e.category, [], ['Income', 'Categories']);
      const subOk = !e.sub || !store.nameError(e.sub, []);
      if (catOk && subOk) {
        fixable++;
        if (createMissing) { candidates.push(e); continue; }
      }
      skipped.push(sk);
    }
    const lc = (x) => String(x).toLowerCase();
    const existing = new Map(categories.order.map((c) => [lc(c), c]));
    const newCats = new Map();
    const fresh = [];
    let dupes = 0;
    for (const e0 of candidates) {
      const e = { ...e0 };
      if (e.account) {
        const hit = allAccounts.find((a) => lc(a.name) === lc(e.account));
        if (hit) e.account = hit.name;
        else delete e.account;
      }
      if (e.type === 'Expense') {
        const cl = lc(e.category);
        const known = existing.get(cl);
        if (known) {
          e.category = known;
          const subs = categories.map[known] || [];
          const hit = subs.find((x) => lc(x) === lc(e.sub));
          if (hit) e.sub = hit;
          else if (!e.sub || lc(e.sub) === cl) e.sub = known;
          else {
            const nc = newCats.get(cl) || { name: known, subs: new Map(), existing: true };
            newCats.set(cl, nc);
            if (!nc.subs.has(lc(e.sub))) nc.subs.set(lc(e.sub), e.sub);
            e.sub = nc.subs.get(lc(e.sub));
          }
        } else {
          const nc = newCats.get(cl) || { name: e.category, subs: new Map(), existing: false };
          newCats.set(cl, nc);
          e.category = nc.name;
          if (!e.sub) e.sub = e.category;
          else {
            if (!nc.subs.has(lc(e.sub))) nc.subs.set(lc(e.sub), e.sub);
            e.sub = nc.subs.get(lc(e.sub));
          }
        }
      }
      const k = keyOf(e);
      if (have.get(k)) { have.set(k, have.get(k) - 1); dupes++; }
      else fresh.push(e);
    }
    setImportPreview({
      name,
      kind,
      res,
      createMissing,
      fresh,
      dupes,
      skipped,
      fixable,
      newCats: [...newCats.values()].filter((c) => !c.existing || c.subs.size),
    });
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const head = new Uint8Array(buf.slice(0, 2));
      const isZip = head[0] === 0x50 && head[1] === 0x4b;
      const res = isZip ? await parseWorkbook(buf, categories) : readCsvEntries(decodeText(buf), categories);
      computeImport(res, file.name, isZip ? 'Excel' : 'CSV', false);
    } catch (err) {
      toast.error(err?.message || 'Could not read that file');
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview?.fresh.length) {
      setImportPreview(null);
      return;
    }
    if (importPreview.createMissing) {
      for (const c of importPreview.newCats) {
        if (!c.existing) store.addCategory(c.name);
        for (const sub of c.subs.values()) store.addSub(c.name, sub);
      }
    }
    store.addMany(importPreview.fresh);
    toast.success(`Importing ${importPreview.fresh.length} transactions…`);
    setImportPreview(null);
  };

  // Real Share link creation
  const handleCreateShare = async (e) => {
    e.preventDefault();
    if (!shareName.trim()) {
      toast.error('Enter their name first');
      return;
    }
    try {
      const r = await store.shareCreate(shareName.trim(), shareNote.trim());
      setShareCreated({ name: r.name, link: viewLinkUrl(state.cfg, r.token) });
      setShareName('');
      setShareNote('');
      setViewersList(null);
      toast.success('View-only link ready');
    } catch (err) {
      toast.error(err?.message || 'Could not create link');
    }
  };

  const handleUpdateScript = async () => {
    if (updatingScript) return;
    setUpdatingScript(true);
    try {
      const r = await store.selfUpdate();
      if (r.updated) {
        setScriptUpdateBlocked(false);
        toast.success(`Sheet script updated to v${r.version}`);
        store.sync();
      } else {
        toast.info('Latest script is not published on the remote host yet');
      }
    } catch (err) {
      const msg = err?.message || 'Could not update script';
      if (/usersettings|Apps Script API|has not been used|is disabled|not enabled|default Sheet Cloud/i.test(msg)) {
        setScriptUpdateBlocked(true);
        toast.error('Google blocks in-place updates on default Sheet projects — switch to Loader.gs once below.');
      } else {
        toast.error(msg);
      }
    } finally {
      setUpdatingScript(false);
    }
  };

  const handleCopyLoader = async () => {
    try {
      const res = await fetch('apps-script/Loader.gs', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const txt = await res.text();
      await navigator.clipboard.writeText(txt);
      setCopiedLoader(true);
      setTimeout(() => setCopiedLoader(false), 2500);
      toast.success('Loader.gs copied — paste in Extensions → Apps Script');
    } catch {
      window.open('apps-script/Loader.gs', '_blank', 'noopener');
    }
  };

  const switchToClassicUi = () => {
    try { localStorage.setItem('el_ui', 'classic'); } catch { /* ignore */ }
    try { vault.stashForReload(); } catch { /* ignore */ }
    window.location.replace('classic.html' + window.location.hash);
  };

  const isHome = settingsPage === 'home';
  const trash = state.trash || [];
  const scriptVersion = state.scriptVersion;
  const hostLabel = isDemo
    ? 'Demo mode (local storage)'
    : isViewer
      ? 'Shared view-only link'
      : (() => {
          try { return new URL(state.cfg?.url || '').host; } catch { return 'Connected'; }
        })();

  const menuRows = isViewer
    ? [
        {
          id: 'appearance',
          label: 'Appearance & Nav',
          sub: `${concept} · ${themeMode} · ${navStyle === 'orb' ? 'Side Orb' : 'Center +'} · ${subsStyle === 'arc' ? 'Pass Deck' : '3D Flip'}`,
          Icon: Palette,
          color: '#EC4899',
        },
        {
          id: 'privacy',
          label: 'App Lock',
          sub: lockMethod === 'bio' ? 'Face ID' : lockMethod === 'pin' ? 'PIN' : 'No lock',
          Icon: ShieldCheck,
          color: '#10B981',
        },
        {
          id: 'about',
          label: 'About & Updates',
          sub: `v${APP_VERSION}`,
          Icon: Smartphone,
          color: '#6366F1',
        },
      ]
    : [
        {
          id: 'subscriptions',
          label: 'Subscriptions',
          sub: `${subscriptions.filter((s) => !s.paused && !s.ended).length} active · ${subsStyle === 'arc' ? 'Pass Deck' : '3D Flip Stack'}`,
          badge: subscriptions.length ? `${subscriptions.length}` : null,
          Icon: CreditCard,
          color: '#8B5CF6',
        },
        {
          id: 'budget',
          label: 'Accounts & Budget',
          sub: `${accounts.length} account${accounts.length === 1 ? '' : 's'}${monthlyBudget > 0 ? ` · ${formatEGP(monthlyBudget)} ${currency}/mo` : ''}`,
          Icon: Sliders,
          color: '#3B82F6',
        },
        {
          id: 'appearance',
          label: 'Appearance & Nav',
          sub: `${concept} · ${themeMode} · ${navStyle === 'orb' ? 'Side Orb' : 'Center +'}`,
          Icon: Palette,
          color: '#EC4899',
        },
        {
          id: 'privacy',
          label: 'Privacy & Security',
          sub: `${lockMethod === 'bio' ? 'Face ID' : lockMethod === 'pin' ? 'PIN' : 'No lock'} · ${vaultMode ? 'Encrypted' : 'Not encrypted'}`,
          Icon: ShieldCheck,
          color: '#10B981',
        },
        ...(isDemo || scriptVersion === undefined || scriptVersion >= 10
          ? [
              {
                id: 'share',
                label: 'Share View-Only',
                sub: 'Read-only link for family or accountant',
                Icon: Share2,
                color: '#06B6D4',
              },
            ]
          : []),
        {
          id: 'trash',
          label: 'Data, Export & Trash',
          sub: `Excel (.xlsx), CSV · ${trash.length} deleted`,
          badge: trash.length > 0 ? `${trash.length}` : null,
          Icon: Trash2,
          color: '#F43F5E',
        },
        {
          id: 'about',
          label: 'About & Updates',
          sub: `v${APP_VERSION}${!isDemo && scriptVersion ? ` · Script v${scriptVersion}` : ''}`,
          badge: !isDemo && scriptVersion && scriptVersion < SCRIPT_LATEST ? 'Update' : null,
          Icon: Smartphone,
          color: '#6366F1',
        },
      ];

  return (
    <div className="px-4 pt-1 pb-28">
      <input
        ref={fileInputRef}
        type="file"
        hidden
        accept={
          importKind === 'csv'
            ? '.csv,.txt,text/csv,text/plain'
            : '.xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroEnabled.12'
        }
        onChange={handleFileChange}
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={settingsPage}
          initial={{ opacity: 0, x: isHome ? -18 : 22 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: isHome ? 22 : -18 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* SETTINGS HOME */}
          {settingsPage === 'home' && (
            <div className="space-y-3.5">
              {/* Sync Card */}
              <div className="surface-card p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-[14px] font-bold" style={{ color: 'var(--text-primary)' }}>
                    Sync
                  </div>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5"
                    style={{
                      backgroundColor: state.status === 'syncing' ? 'var(--accent-soft)' : 'rgba(16, 185, 129, 0.14)',
                      color: state.status === 'syncing' ? 'var(--accent)' : '#10B981',
                    }}
                  >
                    {state.status || 'ready'}
                  </span>
                </div>

                <div className="space-y-1 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>Source</span>
                    <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {hostLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>Last synced</span>
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {state.lastSync
                        ? new Date(state.lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
                        : 'Never'}
                    </span>
                  </div>
                  {state.queue?.length > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--text-secondary)' }}>Waiting to upload</span>
                      <span className="font-bold" style={{ color: 'var(--warning)' }}>
                        {state.queue.length}
                      </span>
                    </div>
                  )}
                </div>

                {state.error && (state.status === 'error' || state.status === 'retrying') && (
                  <div className="text-[11px] text-rose-500">{state.error}</div>
                )}

                <button
                  type="button"
                  onClick={onSyncNow}
                  disabled={state.status === 'syncing'}
                  className="w-full py-2 rounded-xl text-[12px] font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-70"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  <RefreshCw size={13} className={state.status === 'syncing' ? 'animate-spin' : ''} />
                  <span>{state.status === 'syncing' ? 'Syncing…' : isViewer ? 'Refresh' : 'Sync now'}</span>
                </button>
              </div>

              <div className="surface-card overflow-hidden divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {menuRows.map((row) => {
                  const Icon = row.Icon;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => setSettingsPage(row.id)}
                      className="w-full px-3.5 py-3 flex items-center gap-3 text-left active:opacity-80 transition-opacity"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: `${row.color}20`, color: row.color }}
                      >
                        <Icon size={17} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {row.label}
                        </div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                          {row.sub}
                        </div>
                      </div>
                      {row.badge && (
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          {row.badge}
                        </span>
                      )}
                      <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* SUB-PAGE 1: SUBSCRIPTIONS */}
          {settingsPage === 'subscriptions' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-[18px] font-bold">Subscriptions Wallet</h2>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {subsStyle === 'arc' ? 'Tap a pass to inspect · Pull stack to fan' : 'Tap any card to flip 3D'}
                  </p>
                </div>
                {!isViewer && (
                  <button
                    type="button"
                    onClick={() => (showSubForm ? closeSubForm() : openNewSubForm())}
                    aria-expanded={showSubForm}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12px] font-bold shrink-0"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    <Plus size={14} />
                    <span>Add Sub</span>
                  </button>
                )}
              </div>

              <SlidingHighlight
                activeKey={subsStyle}
                onSelect={setSubsStyle}
                className="grid grid-cols-2 p-1 rounded-xl border"
                style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                pillClassName="rounded-[7px]"
                pillStyle={{ backgroundColor: 'var(--accent)' }}
              >
                {[
                  { id: 'flip', label: '3D Flip' },
                  { id: 'arc', label: 'Pass Deck' },
                ].map((mode) => {
                  const active = subsStyle === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      data-hl={mode.id}
                      onClick={() => setSubsStyle(mode.id)}
                      className="relative py-1.5 text-[11px] font-semibold rounded-[7px] z-10 transition-colors"
                      style={{ color: active ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </SlidingHighlight>

              <AnimatePresence>
                {showSubForm && !isViewer && (
                  <motion.div
                    key="sub-add-form"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="surface-card p-3.5 overflow-hidden"
                  >
                    <SubForm
                      key={subPreset?.name || 'new'}
                      initial={subPreset || {}}
                      title="New Subscription"
                      saveLabel="Add subscription"
                      accounts={accounts}
                      categories={categories}
                      currency={currency}
                      yearlySupported={canV12}
                      onSave={saveSub}
                      onCancel={closeSubForm}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {upcoming14.length > 0 && (
                <div className="surface-card p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--text-secondary)' }}>
                    Next 14 Days ({upcoming14.length})
                  </div>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar">
                    {upcoming14.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setFocusedSubId(s.id)}
                        className="px-3 py-2 rounded-xl border shrink-0 text-left"
                        style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="text-[12px] font-bold">{s.name}</div>
                        <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {s.daysLeft < 0 ? `${-s.daysLeft} day${s.daysLeft === -1 ? '' : 's'} late` : s.daysLeft === 0 ? 'Today' : s.daysLeft === 1 ? 'Tomorrow' : `in ${s.daysLeft} days`} · {formatAmt(s.amount)} {currency}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sleepyAnnualSavings > 0 && (
                <div
                  className="p-3 rounded-2xl border flex items-center gap-2.5"
                  style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    borderColor: 'rgba(245, 158, 11, 0.35)',
                  }}
                >
                  <span className="text-[18px]">💤</span>
                  <div className="text-[12px]">
                    <strong style={{ color: 'var(--text-primary)' }}>
                      Save <NumberFlow value={sleepyAnnualSavings} format={{ maximumFractionDigits: 0 }} /> {currency}/year
                    </strong>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      from subscriptions rated Sleepy — tap a card to review
                    </div>
                  </div>
                </div>
              )}

              {stackSubs.length === 0 ? (
                <div className="surface-card p-8 text-center">
                  <div className="text-[14px] font-bold">No subscriptions yet</div>
                  <div className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>
                    Tap + Add Sub above to add Netflix, Spotify, iCloud, or gym plans.
                  </div>
                </div>
              ) : subsStyle === 'arc' ? (
                <ArcWalletStack
                  subscriptions={stackSubs}
                  accounts={accounts}
                  categories={categories}
                  yearlySupported={canV12}
                  {...subHandlers}
                  allEntries={allEntries}
                  currency={currency}
                  onRateSubscription={onRateSubscription}
                  onLogSubPaid={onLogSubPaid}
                  onSkipSubMonth={onSkipSubMonth}
                  onEditSub={null}
                  focusedSubId={focusedSubId}
                  setFocusedSubId={setFocusedSubId}
                  isViewer={isViewer}
                />
              ) : (
                <WalletStack3D
                  subscriptions={stackSubs}
                  accounts={accounts}
                  categories={categories}
                  yearlySupported={canV12}
                  {...subHandlers}
                  currency={currency}
                  onRateSubscription={onRateSubscription}
                  onLogSubPaid={onLogSubPaid}
                  onSkipSubMonth={onSkipSubMonth}
                  onEditSub={null}
                  focusedSubId={focusedSubId}
                  setFocusedSubId={setFocusedSubId}
                  isViewer={isViewer}
                />
              )}

              {/* Spotted recurring charges */}
              {(spottedSubs.length > 0 || spotted.hidden.length > 0) && !isViewer && (
                <div className="surface-card p-3.5 space-y-2">
                  {spottedSubs.length > 0 && (
                    <div className="text-[12px] font-bold" style={{ color: 'var(--text-primary)' }}>
                      Spotted in your entries
                    </div>
                  )}
                  {spottedSubs.map((sp) => (
                    <div key={sp.key} className="flex items-center justify-between gap-2 text-[12px]">
                      <SubLogo sub={{ name: sp.name }} size={28} inner={15} radius={8} />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold truncate">{sp.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {formatAmt(sp.last.amount)} {currency} · {sp.months.size} month{sp.months.size === 1 ? '' : 's'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => ignoreSuggestion(sp.key)}
                        className="px-2 py-1 rounded-full text-[11px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                        aria-label={`Don't suggest ${sp.name} again`}
                      >
                        Don’t suggest
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openNewSubForm({
                            name: sp.name,
                            amount: sp.last.amount,
                            day: Number(sp.last.date.slice(8, 10)) || 1,
                            category: sp.last.category,
                            account: sp.last.account,
                          })
                        }
                        aria-label={`Add ${sp.name} as a subscription`}
                        className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }}
                      >
                        Add
                      </button>
                    </div>
                  ))}
                  {spotted.hidden.length > 0 && (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Hidden suggestions ({spotted.hidden.length}) ·{' '}
                      <button type="button" className="underline font-semibold" aria-expanded={showHiddenSugg} onClick={() => setShowHiddenSugg((v) => !v)}>
                        {showHiddenSugg ? 'Hide' : 'Show'}
                      </button>
                      {showHiddenSugg && (
                        <div className="mt-1.5 space-y-1">
                          {spotted.hidden.map((sp) => (
                            <div key={sp.key} className="flex items-center justify-between gap-2">
                              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{sp.name}</span>
                              <button type="button" className="font-bold" style={{ color: 'var(--accent)' }} onClick={() => unignoreSuggestion(sp.key)}>
                                Suggest again
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Ended: cancelled at the end of their period, and that day has passed */}
              {endedSubs.length > 0 && (
                <details className="surface-card p-3.5">
                  <summary className="text-[12px] font-bold cursor-pointer" style={{ color: 'var(--text-primary)' }}>
                    Ended ({endedSubs.length})
                  </summary>
                  <div className="mt-2 space-y-2">
                    {endedSubs.map((s) => (
                      <div key={s.id} className="flex items-center gap-2 text-[12px]">
                        <SubLogo sub={s} size={28} inner={15} radius={8} />
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold truncate">{s.name}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            Ended {fmtDate(s.ends)} · {formatAmt(s.amount)} {currency}{s.yearly ? '/yr' : '/mo'}
                          </div>
                        </div>
                        {!isViewer && (
                          <>
                            <button
                              type="button"
                              onClick={() => patchSub(s, { ends: '' }, `${s.name} restored`)}
                              className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                              style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent)' }}
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSubscription?.(s.id)}
                              className="px-2.5 py-1 rounded-full text-[11px] font-bold text-rose-500"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              )}

              <CancelSheet
                sub={cancelSub}
                canEndOfPeriod={canV12}
                onClose={() => setCancelSub(null)}
                onEndOfPeriod={(sub, until) => {
                  setCancelSub(null);
                  setFocusedSubId(null);
                  patchSub(sub, { ends: until }, `${sub.name} cancelled · stays until ${fmtDate(until)}`);
                }}
                onDeleteNow={(sub) => {
                  setCancelSub(null);
                  setFocusedSubId(null);
                  onDeleteSubscription?.(sub.id);
                }}
              />
            </div>
          )}

          {/* SUB-PAGE 2: ACCOUNTS & BUDGET */}
          {settingsPage === 'budget' && (
            <div className="space-y-3.5">
              <h2 className="font-display text-[18px] font-bold">Accounts & Budget</h2>

              {installmentsOn ? (
                <PlansCard view={viewData} currency={currency} privacyBlur={privacyBlur} onOpen={onOpenPlan} />
              ) : (
                !isViewer && (
                  <p className="text-[11px] px-1" style={{ color: 'var(--text-muted)' }}>
                    Credit-card installment plans and statement closing days need the sheet script v13. Update it from About, then sync.
                  </p>
                )
              )}

              {/* Real Accounts Management */}
              <div className="surface-card p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-bold">Accounts ({allAccounts.length})</span>
                </div>

                {allAccounts.map((acc, i) => {
                  const isCashAcc = acc.type === 'cash';
                  const cashNow = isCashAcc ? cashLeft(viewData, acc) : null;
                  const initVal = isCashAcc ? (cashNow !== null ? String(cashNow) : '') : acc.limit > 0 ? String(acc.limit) : '';
                  return (
                    <div
                      key={acc.name}
                      className={`p-2.5 rounded-xl border space-y-2 ${acc.archived ? 'opacity-60' : ''}`}
                      style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: isCashAcc ? '#10B981' : '#6366F1' }} />
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold truncate">{acc.name}</div>
                            <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {isCashAcc ? 'Cash' : 'Card'}
                              {i === 0 ? ' · main' : ''}
                              {acc.archived ? ' · archived' : ''}
                            </div>
                          </div>
                        </div>

                        <input
                          key={`${acc.name}-${initVal}`}
                          type="number"
                          inputMode="decimal"
                          defaultValue={initVal}
                          placeholder={isCashAcc ? 'Cash on hand' : 'Monthly limit'}
                          onBlur={(e) => {
                            if (e.target.value !== initVal) handleLimitBlur(acc, e.target.value);
                          }}
                          className="w-32 px-2.5 py-1.5 rounded-lg border bg-transparent text-[16px] text-right font-bold outline-none"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                        />
                      </div>

                      {!isCashAcc && installmentsOn && (
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`cd-${i}`} className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            Statement closes on day
                            <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {acc.closingDay ? `Cycle ends on the ${ordinal(acc.closingDay)}` : 'Empty = calendar month'}
                            </span>
                          </label>
                          <input
                            id={`cd-${i}`}
                            key={`cd-${acc.name}-${acc.closingDay || ''}`}
                            type="number"
                            inputMode="numeric"
                            min="1"
                            max="31"
                            defaultValue={acc.closingDay || ''}
                            placeholder="1–31"
                            disabled={isViewer}
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              const n = Math.round(Number(raw));
                              if (raw && !(n >= 1 && n <= 31)) {
                                toast.error('Closing day must be 1 to 31');
                                e.target.value = acc.closingDay || '';
                                return;
                              }
                              const next = raw ? n : 0;
                              if (next === (acc.closingDay || 0)) return;
                              store.updateAccount(acc.name, { closingDay: next });
                              toast.success(next ? `Statement closes on the ${ordinal(next)}` : 'Statement follows the calendar month');
                            }}
                            className="w-20 px-2.5 py-1.5 rounded-lg border bg-transparent text-[16px] text-right font-bold outline-none"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                          />
                        </div>
                      )}

                      {!isCashAcc && installmentsOn && (
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`cl-${i}`} className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            Credit limit (bank)
                            <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>Optional · not the monthly budget</span>
                          </label>
                          <input
                            id={`cl-${i}`}
                            key={`cl-${acc.name}-${acc.creditLimit || ''}`}
                            type="number"
                            inputMode="decimal"
                            defaultValue={acc.creditLimit || ''}
                            placeholder="Credit limit"
                            disabled={isViewer}
                            onBlur={(e) => {
                              const n = Math.round(Number(String(e.target.value).replace(/,/g, '')) * 100) / 100;
                              const next = Number.isFinite(n) && n > 0 ? n : 0;
                              if (next === (acc.creditLimit || 0)) return;
                              store.updateAccount(acc.name, { creditLimit: next });
                              toast.success(next ? 'Credit limit saved' : 'Credit limit removed');
                            }}
                            className="w-32 px-2.5 py-1.5 rounded-lg border bg-transparent text-[16px] text-right font-bold outline-none"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                          />
                        </div>
                      )}

                      {!isCashAcc && installmentsOn && !acc.archived && (
                        <StatementCard view={viewData} account={acc} currency={currency} privacyBlur={privacyBlur} />
                      )}

                      {i > 0 && (
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => store.updateAccount(acc.name, { archived: !acc.archived })}
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            {acc.archived ? 'Restore' : 'Archive'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteAccState({
                                name: acc.name,
                                mode: 'keep',
                                to: allAccounts[0]?.name || '',
                              })
                            }
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-rose-500 border border-rose-500/30"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {installmentsOn && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <label htmlFor="inst-threshold" className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Suggest installments from
                      <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>Card purchases at or above this show &ldquo;Convert to installments&rdquo;</span>
                    </label>
                    <input
                      id="inst-threshold"
                      key={`thr-${instThreshold}`}
                      type="number"
                      inputMode="decimal"
                      defaultValue={instThreshold}
                      onBlur={(e) => {
                        const n = Math.round(Number(e.target.value) * 100) / 100;
                        if (n > 0 && n !== instThreshold) {
                          setInstThreshold?.(n);
                          toast.success('Saved');
                        }
                      }}
                      className="w-28 px-2.5 py-1.5 rounded-lg border bg-transparent text-[16px] text-right font-bold outline-none"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                    />
                  </div>
                )}

                <form onSubmit={handleAddAccount} className="pt-2 space-y-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                    Add Account
                  </div>
                  <SlidingHighlight
                    activeKey={newAccType}
                    onSelect={setNewAccType}
                    className="grid grid-cols-2 p-1 rounded-xl border"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    pillClassName="rounded-[7px]"
                    pillStyle={{ backgroundColor: 'var(--accent)' }}
                  >
                    {[
                      { id: 'card', label: 'Card' },
                      { id: 'cash', label: 'Cash' },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        data-hl={t.id}
                        onClick={() => setNewAccType(t.id)}
                        className="relative py-1.5 text-[11px] font-semibold rounded-[7px] z-10 transition-colors"
                        style={{ color: newAccType === t.id ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                      >
                        {t.label}
                      </button>
                    ))}
                  </SlidingHighlight>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      maxLength={30}
                      placeholder="Account name"
                      value={newAccName}
                      onChange={(e) => setNewAccName(e.target.value)}
                      className="px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                    />
                    <input
                      type="number"
                      inputMode="decimal"
                      placeholder={newAccType === 'cash' ? 'Cash on hand' : 'Monthly limit'}
                      value={newAccLimit}
                      onChange={(e) => setNewAccLimit(e.target.value)}
                      className="px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center gap-1"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    <Plus size={14} />
                    <span>Add account</span>
                  </button>
                </form>
              </div>

              {/* Monthly Budget, Currency & Fuel Cutoff */}
              <div className="surface-card p-4 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[13px] font-bold">Monthly Budget</span>
                    <span className="text-[15px] font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
                      {monthlyBudget > 0 ? <><NumberFlow value={monthlyBudget} format={{ maximumFractionDigits: 0 }} /> {currency}</> : 'Off'}
                    </span>
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    placeholder="e.g. 25000 (blank = off)"
                    value={monthlyBudget || ''}
                    onChange={(e) => setMonthlyBudget(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none mb-2"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  />
                  <input
                    type="range"
                    min="0"
                    max="60000"
                    step="500"
                    value={Math.min(60000, monthlyBudget)}
                    onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="text-[13px] font-bold block mb-1">Currency Symbol</label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="EGP"
                    value={state.settings?.currency ?? ''}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <div>
                      <span className="text-[13px] font-bold">Fuel Cutoff (Haval vs Verna)</span>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        ≥ <NumberFlow value={fuelCutoff} format={{ maximumFractionDigits: 0 }} /> {currency} notes Fuel - Haval
                      </div>
                    </div>
                    <span className="text-[14px] font-bold tabular-nums">
                      <NumberFlow value={fuelCutoff} format={{ maximumFractionDigits: 0 }} /> {currency}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="200"
                    max="1500"
                    step="25"
                    value={fuelCutoff}
                    onChange={(e) => setFuelCutoff(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SUB-PAGE 3: APPEARANCE & NAV (style options + hold-drag-release pills) */}
          {settingsPage === 'appearance' && (
            <div className="space-y-3.5">
              <h2 className="font-display text-[18px] font-bold">Appearance & Nav</h2>

              <div className="surface-card p-4 space-y-2.5">
                <div className="text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                  Visual Direction
                </div>
                {[
                  { id: 'obsidian', name: '1 · Obsidian', desc: 'Copilot Money × iOS Glass, rotating specular border' },
                  { id: 'kinetic', name: '2 · Kinetic', desc: 'Cash App × Family × Wise, account-adaptive colors' },
                  { id: 'editorial', name: '3 · Editorial', desc: 'Monarch × Linear, warm paper & serif titles' },
                ].map((c) => {
                  const active = concept === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setConcept(c.id)}
                      className="w-full p-3 rounded-2xl border text-left flex items-center justify-between"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-pill)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div className="text-[13px] font-bold">{c.name}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{c.desc}</div>
                      </div>
                      {active && <Check size={16} style={{ color: 'var(--accent)' }} />}
                    </button>
                  );
                })}
              </div>

              <div className="surface-card p-4 space-y-4">
                <div>
                  <div className="text-[12px] font-bold mb-2" style={{ color: 'var(--text-secondary)' }}>
                    Color Theme
                  </div>
                  <SlidingHighlight
                    activeKey={themeMode}
                    onSelect={setThemeMode}
                    className="grid grid-cols-3 p-1 rounded-xl border"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    pillClassName="rounded-[7px]"
                    pillStyle={{ backgroundColor: 'var(--accent)' }}
                  >
                    {[
                      { id: 'light', label: 'Light' },
                      { id: 'dark', label: 'Dark' },
                      { id: 'system', label: 'System' },
                    ].map((t) => {
                      const active = themeMode === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          data-hl={t.id}
                          onClick={() => setThemeMode(t.id)}
                          className="relative py-1.5 text-[12px] font-semibold rounded-[7px] z-10 transition-colors"
                          style={{ color: active ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </SlidingHighlight>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-bold">Glass Bars</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Translucent backdrop blur on bars & cards
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={glassBars}
                    aria-label="Toggle Glass Bars"
                    onClick={() => setGlassBars(!glassBars)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                      glassBars ? 'bg-indigo-500' : 'bg-slate-500/40'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        glassBars ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {!isViewer && (
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[13px] font-bold">Save Purchase Location</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Attaches GPS on Save of new manual entries
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={locCapture}
                      aria-label="Toggle Location Capture"
                      onClick={() => setLocCapture(!locCapture)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                        locCapture ? 'bg-emerald-500' : 'bg-slate-500/40'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          locCapture ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                )}

                <div>
                  <div className="text-[12px] font-bold mb-2" style={{ color: 'var(--text-secondary)' }}>
                    Bottom Dock
                  </div>
                  <SlidingHighlight
                    activeKey={navStyle}
                    onSelect={setNavStyle}
                    className="grid grid-cols-2 p-1 rounded-xl border"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    pillClassName="rounded-[7px]"
                    pillStyle={{ backgroundColor: 'var(--accent)' }}
                  >
                    {[
                      { id: 'center', label: 'Center +' },
                      { id: 'orb', label: 'Side Orb' },
                    ].map((n) => {
                      const active = navStyle === n.id;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          data-hl={n.id}
                          onClick={() => setNavStyle(n.id)}
                          className="relative py-1.5 text-[12px] font-semibold rounded-[7px] z-10 transition-colors"
                          style={{ color: active ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                        >
                          {n.label}
                        </button>
                      );
                    })}
                  </SlidingHighlight>
                </div>

                <div>
                  <div className="text-[12px] font-bold mb-2" style={{ color: 'var(--text-secondary)' }}>
                    Subscriptions Wallet
                  </div>
                  <SlidingHighlight
                    activeKey={subsStyle}
                    onSelect={setSubsStyle}
                    className="grid grid-cols-2 p-1 rounded-xl border"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    pillClassName="rounded-[7px]"
                    pillStyle={{ backgroundColor: 'var(--accent)' }}
                  >
                    {[
                      { id: 'flip', label: '3D Flip Stack' },
                      { id: 'arc', label: 'Pass Deck' },
                    ].map((w) => {
                      const active = subsStyle === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          data-hl={w.id}
                          onClick={() => setSubsStyle(w.id)}
                          className="relative py-1.5 text-[12px] font-semibold rounded-[7px] z-10 transition-colors"
                          style={{ color: active ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                        >
                          {w.label}
                        </button>
                      );
                    })}
                  </SlidingHighlight>
                </div>
              </div>

              <div className="surface-card p-4 space-y-2">
                <div className="text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                  App Interface
                </div>
                <SlidingHighlight
                  activeKey="modern"
                  onSelect={(v) => {
                    if (v === 'classic') switchToClassicUi();
                  }}
                  className="grid grid-cols-2 p-1 rounded-xl border"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                  pillClassName="rounded-[7px]"
                  pillStyle={{ backgroundColor: 'var(--accent)' }}
                >
                  {[
                    { id: 'modern', label: 'Modern' },
                    { id: 'classic', label: 'Classic (Original)' },
                  ].map((u) => {
                    const active = u.id === 'modern';
                    return (
                      <button
                        key={u.id}
                        type="button"
                        data-hl={u.id}
                        onClick={() => {
                          if (u.id === 'classic') switchToClassicUi();
                        }}
                        className="relative py-1.5 text-[12px] font-semibold rounded-[7px] z-10 transition-colors"
                        style={{ color: active ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                      >
                        {u.label}
                      </button>
                    );
                  })}
                </SlidingHighlight>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Classic preserves the previous app interface on the exact same data & Google Sheet sync. Switch back from Settings › Appearance anytime.
                </p>
              </div>
            </div>
          )}

          {/* SUB-PAGE 4: PRIVACY & SECURITY (Real lockui + vault) */}
          {settingsPage === 'privacy' && (
            <div className="space-y-3.5">
              <h2 className="font-display text-[18px] font-bold">Privacy & Security</h2>

              <div className="surface-card p-4 space-y-3">
                <div className="text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                  App Lock
                </div>
                <SlidingHighlight
                  activeKey={lockMethod}
                  onSelect={handleLockMethod}
                  className="grid grid-cols-3 p-1 rounded-xl border"
                  style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                  pillClassName="rounded-[7px]"
                  pillStyle={{ backgroundColor: 'var(--accent)' }}
                >
                  {[
                    { id: 'off', label: 'Off' },
                    { id: 'bio', label: 'Face ID' },
                    { id: 'pin', label: 'PIN' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-hl={m.id}
                      onClick={() => handleLockMethod(m.id)}
                      className="relative py-1.5 text-[12px] font-semibold rounded-[7px] z-10 transition-colors"
                      style={{ color: lockMethod === m.id ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                    >
                      {m.label}
                    </button>
                  ))}
                </SlidingHighlight>

                {lockMethod !== 'off' && (
                  <>
                    <div className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                      Lock after away for
                    </div>
                    <SlidingHighlight
                      activeKey={String(lockDelay)}
                      onSelect={(v) => store.saveSettings({ lock: { ...lockCfg, delay: Number(v) } })}
                      className="grid grid-cols-4 p-1 rounded-xl border"
                      style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                      pillClassName="rounded-[7px]"
                      pillStyle={{ backgroundColor: 'var(--accent)' }}
                    >
                      {[
                        { id: '0', label: 'Now' },
                        { id: '60', label: '1m' },
                        { id: '300', label: '5m' },
                        { id: '900', label: '15m' },
                      ].map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          data-hl={d.id}
                          onClick={() => store.saveSettings({ lock: { ...lockCfg, delay: Number(d.id) } })}
                          className="relative py-1.5 text-[11px] font-semibold rounded-[7px] z-10 transition-colors"
                          style={{ color: String(lockDelay) === d.id ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
                        >
                          {d.label}
                        </button>
                      ))}
                    </SlidingHighlight>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => lk.lockApp()}
                        className="flex-1 py-2.5 rounded-xl font-bold text-[12px] flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <Lock size={14} />
                        <span>Lock now</span>
                      </button>
                      {lockMethod === 'pin' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await lk.verifyOwner(askPinPromise);
                              setPinValue('');
                              setPinConfirm('');
                              setPinModal({ mode: 'change' });
                            } catch (err) {
                              toast.error(err?.message || 'Wrong PIN');
                            }
                          }}
                          className="px-3.5 py-2.5 rounded-xl font-bold text-[12px] border"
                          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                        >
                          Change PIN
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {!isViewer && (
                <div className="surface-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[13px] font-bold">AES-256 Encryption</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {vaultMode === 'device'
                          ? 'On · Automatic device key'
                          : vaultMode === 'passphrase'
                            ? 'On · Passphrase protected'
                            : 'Off · Stored unscrambled on this phone'}
                      </div>
                    </div>
                  </div>

                  {vaultMode === 'device' ? (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!confirm('Turn off encryption? Data will be stored unscrambled again.')) return;
                        vault.forget();
                        await store.persistEverything();
                        toast.success('Encryption is off');
                      }}
                      className="w-full py-2.5 rounded-xl text-[12px] font-bold border"
                      style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                    >
                      Turn off automatic encryption
                    </button>
                  ) : vaultMode === 'passphrase' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setVaultCurPass('');
                          setVaultNewPass('');
                          setVaultConfirmPass('');
                          setVaultModal('change');
                        }}
                        className="py-2.5 rounded-xl text-[12px] font-bold border"
                        style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)' }}
                      >
                        Change passphrase
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVaultCurPass('');
                          setVaultModal('off');
                        }}
                        className="py-2.5 rounded-xl text-[12px] font-bold text-rose-500 border border-rose-500/30"
                      >
                        Turn off
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await vault.createDevice();
                            await store.persistEverything();
                            toast.success('Automatic AES-256 encryption enabled');
                          } catch {
                            vault.forget();
                            toast.error('Could not turn on encryption on this device');
                          }
                        }}
                        className="w-full py-2.5 rounded-xl text-[12px] font-bold"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        Turn on automatic encryption
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVaultNewPass('');
                          setVaultConfirmPass('');
                          setVaultModal('on');
                        }}
                        className="w-full py-2 text-[11px] font-semibold"
                        style={{ color: 'var(--accent)' }}
                      >
                        Or use a custom passphrase (stronger)
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="surface-card p-4 flex items-center justify-between">
                <div>
                  <div className="text-[13px] font-bold">Hide Numbers</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Mask balances everywhere in the app
                  </div>
                </div>
                <button role="switch" aria-checked={privacyBlur} aria-label="Hide numbers"
                  type="button"
                  onClick={onTogglePrivacy}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                    privacyBlur ? 'bg-indigo-500' : 'bg-slate-500/40'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
                      privacyBlur ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* SUB-PAGE 5: SHARE VIEW-ONLY */}
          {settingsPage === 'share' && (
            <div className="space-y-3.5">
              <h2 className="font-display text-[18px] font-bold">Share View-Only</h2>

              <form onSubmit={handleCreateShare} className="surface-card p-4 space-y-3">
                <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  Someone with a view-only link sees your entries, balances, and subscriptions, but cannot change anything.
                </div>

                <input
                  type="text"
                  maxLength={40}
                  placeholder="Their name (e.g. Sara)"
                  value={shareName}
                  onChange={(e) => setShareName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                />
                <input
                  type="text"
                  maxLength={140}
                  placeholder="Short note (optional)"
                  value={shareNote}
                  onChange={(e) => setShareNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  <Plus size={14} />
                  <span>Create view-only link</span>
                </button>

                {shareCreated && (
                  <div className="p-3 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--accent)' }}>
                    <div className="text-[11px] font-bold">Link for {shareCreated.name}</div>
                    <input
                      readOnly
                      value={shareCreated.link}
                      className="w-full px-2.5 py-1.5 rounded-lg border bg-transparent text-[16px] outline-none"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(shareCreated.link).catch(() => {});
                        toast.success('Link copied');
                      }}
                      className="w-full py-2 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      <Copy size={12} />
                      <span>Copy link</span>
                    </button>
                  </div>
                )}
              </form>

              <div className="surface-card p-4 space-y-2">
                <div className="text-[13px] font-bold">People with a link</div>
                {shareBusy ? (
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Loading…</div>
                ) : !viewersList || viewersList.length === 0 ? (
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Nobody yet.</div>
                ) : (
                  viewersList.map((vw) => {
                    const link = viewLinkUrl(state.cfg, vw.token);
                    return (
                      <div key={vw.token} className="p-2.5 rounded-xl border flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold truncate">{vw.name}</div>
                          {vw.note && <div className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>{vw.note}</div>}
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(link).catch(() => {});
                              toast.success('Copied');
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm(`Revoke ${vw.name}'s link?`)) return;
                              await store.shareRevoke(vw.token);
                              setViewersList(null);
                              toast.success('Link revoked');
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-rose-500 border border-rose-500/30"
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SUB-PAGE 6: DATA, EXPORT & TRASH */}
          {settingsPage === 'trash' && (
            <div className="space-y-3.5">
              <div className="surface-card p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'rgba(16, 185, 129, 0.14)', color: '#10B981' }}
                  >
                    <FileSpreadsheet size={16} />
                  </div>
                  <div>
                    <h2 className="font-display text-[15px] font-bold leading-tight">Excel & CSV</h2>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Export formatted workbooks or import logs
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleExportXlsx}
                    className="px-3 py-2.5 rounded-xl border text-[12px] font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                    style={{ backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  >
                    <Download size={13} />
                    <span>Export Excel (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportKind('xlsx');
                      setTimeout(() => fileInputRef.current?.click(), 10);
                    }}
                    className="px-3 py-2.5 rounded-xl border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    <Upload size={13} />
                    <span>Import Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="px-3 py-2.5 rounded-xl border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    <Download size={13} />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportKind('csv');
                      setTimeout(() => fileInputRef.current?.click(), 10);
                    }}
                    className="px-3 py-2.5 rounded-xl border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                    style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    <Upload size={13} />
                    <span>Import CSV</span>
                  </button>
                </div>

                {isDemo && (
                  <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span className="text-[12px] font-semibold">Simulate offline (demo)</span>
                    <button role="switch" aria-checked={demoOffline} aria-label="Simulate offline"
                      type="button"
                      onClick={() => {
                        const next = !demoOffline;
                        setDemoOffline(next);
                        try { localStorage.setItem('el_demo_offline', next ? '1' : '0'); } catch { /* ignore */ }
                        if (!next) store.sync();
                        else toast.info('Offline simulation enabled');
                      }}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                        demoOffline ? 'bg-amber-500' : 'bg-slate-500/40'
                      }`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white transition-transform ${demoOffline ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <h2 className="font-display text-[18px] font-bold">Recently Deleted</h2>
                {trash.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm('Permanently clear recently deleted items?')) onEmptyTrash();
                    }}
                    className="text-[12px] font-semibold text-rose-500"
                  >
                    Empty Trash
                  </button>
                )}
              </div>

              {trash.length === 0 ? (
                <div className="surface-card p-8 text-center">
                  <div className="text-[14px] font-bold">Trash is empty</div>
                  <div className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>
                    Deleted entries stay here for 60 days so you can restore them anytime.
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {trash.map((item) => (
                    <div
                      key={item.trashId}
                      className="surface-card p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold truncate">
                          {item.data?.description || item.data?.sub || item.data?.category || 'Entry'}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {formatAmt(item.data?.amount)} {currency} · {item.data?.date}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRestoreTrash(item.trashId)}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <RotateCcw size={12} />
                        <span>Restore</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-PAGE 7: ABOUT & UPDATES */}
          {settingsPage === 'about' && (
            <div className="space-y-3.5">
              <h2 className="font-display text-[18px] font-bold">About & Updates</h2>

              <div className="surface-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <Smartphone size={16} />
                    </div>
                    <div className="text-[14px] font-bold">Credit Card Expenses</div>
                  </div>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    v{APP_VERSION}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    toast.info('Updating app…');
                    hardReload(() => vault.stashForReload());
                  }}
                  className="w-full py-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  <RefreshCw size={13} />
                  <span>Update app now</span>
                </button>

                <div className="flex items-start gap-1.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <Info size={12} className="shrink-0 mt-0.5" />
                  <span>{getFitInfo() || `${window.innerWidth}×${window.innerHeight}`}</span>
                </div>
              </div>

              {!isDemo && !isViewer && (
                <div className="surface-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor:
                            scriptVersion && scriptVersion < SCRIPT_LATEST
                              ? 'rgba(245, 158, 11, 0.16)'
                              : 'rgba(16, 185, 129, 0.14)',
                          color: scriptVersion && scriptVersion < SCRIPT_LATEST ? '#F59E0B' : '#10B981',
                        }}
                      >
                        <CloudUpload size={16} />
                      </div>
                      <div className="text-[14px] font-bold">Google Sheet script</div>
                    </div>
                    <span
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                      style={{
                        backgroundColor: 'var(--bg-pill)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {scriptVersion ? `v${scriptVersion}` : '?'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[12px]">
                    <span style={{ color: 'var(--text-secondary)' }}>Status</span>
                    <span className="font-semibold">
                      {scriptVersion === undefined
                        ? 'Checking at next sync'
                        : state.scriptLoader
                          ? 'Updates automatically'
                          : !scriptVersion
                            ? 'Older script without self-update'
                            : scriptVersion >= SCRIPT_LATEST
                              ? 'Up to date'
                              : `v${scriptVersion} installed — v${SCRIPT_LATEST} available`}
                    </span>
                  </div>

                  {scriptVersion && scriptVersion < SCRIPT_LATEST && !state.scriptLoader && (
                    <button
                      type="button"
                      disabled={updatingScript}
                      onClick={handleUpdateScript}
                      className="w-full py-2.5 rounded-xl text-[12px] font-bold bg-amber-500 text-slate-950 disabled:opacity-60"
                    >
                      {updatingScript ? 'Updating script…' : 'Update the sheet script now'}
                    </button>
                  )}

                  {scriptUpdateBlocked && scriptVersion && scriptVersion < SCRIPT_LATEST && !state.scriptLoader && (
                    <div
                      className="rounded-xl p-3 space-y-2.5 border text-[11.5px] leading-relaxed"
                      style={{
                        backgroundColor: 'rgba(245, 158, 11, 0.08)',
                        borderColor: 'rgba(245, 158, 11, 0.28)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Why this failed even with Apps Script API on
                      </div>
                      <p>
                        Google’s default Sheet Cloud project blocks <code className="px-1 py-0.5 rounded bg-black/20">script.googleapis.com</code>. Replace your sheet’s script once with <b>Loader.gs</b> (<b>Extensions → Apps Script</b>, paste &amp; save, then <b>Deploy → Manage deployments → Edit ✏️ → New version → Deploy</b>). Your URL, saved key, and data stay untouched, and future updates happen automatically.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={handleCopyLoader}
                          className="flex-1 min-w-[140px] py-2 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 bg-amber-500 text-slate-950"
                        >
                          {copiedLoader ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedLoader ? 'Copied Loader.gs' : 'Copy Loader.gs'}</span>
                        </button>
                        <a
                          href="setup.html#upgrade"
                          target="_blank"
                          rel="noopener"
                          className="py-2 px-3 rounded-lg border text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <ExternalLink size={13} />
                          <span>Full steps</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="surface-card p-4 space-y-2.5">
                <button
                  type="button"
                  onClick={switchToClassicUi}
                  className="w-full py-2.5 px-3 rounded-xl border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <ExternalLink size={13} />
                  <span>Open classic app</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const url = 'https://cc-expenses.pages.dev/setup';
                    navigator.clipboard?.writeText(url).catch(() => {});
                    toast.success('Setup guide link copied');
                  }}
                  className="w-full py-2.5 px-3 rounded-xl border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Share2 size={13} />
                  <span>Share the setup guide</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.open('https://cc-expenses.pages.dev/shortcuts', '_blank', 'noopener')}
                  className="w-full py-2.5 px-3 rounded-xl border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <ExternalLink size={13} />
                  <span>Set up bank SMS automation</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!armedDisconnect) {
                      setArmedDisconnect(true);
                      return;
                    }
                    setArmedDisconnect(false);
                    onDisconnect();
                  }}
                  className={`w-full py-2.5 px-3 rounded-xl border text-[12px] font-bold transition-colors ${
                    armedDisconnect ? 'bg-rose-500 text-white border-rose-500' : 'text-rose-500'
                  }`}
                  style={
                    armedDisconnect
                      ? undefined
                      : { backgroundColor: 'rgba(244, 63, 94, 0.08)', borderColor: 'rgba(244, 63, 94, 0.25)' }
                  }
                >
                  {armedDisconnect
                    ? 'Tap again to confirm'
                    : isViewer
                      ? 'Leave view-only mode'
                      : isDemo
                        ? 'Exit demo'
                        : 'Disconnect this device'}
                </button>
                {armedDisconnect && (
                  <button
                    type="button"
                    onClick={() => setArmedDisconnect(false)}
                    className="w-full py-1 text-[11px] font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Import Preview Modal */}
      <AnimatePresence>
        {importPreview && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
              className="w-full max-w-[380px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-[15px] font-bold">Import from {importPreview.kind}</h3>
                <button type="button" aria-label="Close import preview" onClick={() => setImportPreview(null)} className="w-7 h-7 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  <X size={14} />
                </button>
              </div>
              <div className="text-[12px] truncate" style={{ color: 'var(--text-secondary)' }}>{importPreview.name}</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded-xl" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  <div className="text-[16px] font-extrabold">{importPreview.fresh.length}</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>New</div>
                </div>
                <div className="p-2 rounded-xl" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  <div className="text-[16px] font-extrabold">{importPreview.dupes}</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Existing</div>
                </div>
                <div className="p-2 rounded-xl" style={{ backgroundColor: 'var(--bg-pill)' }}>
                  <div className="text-[16px] font-extrabold">{importPreview.skipped.length}</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Skipped</div>
                </div>
              </div>
              {importPreview.fixable > 0 && (
                <label className="flex items-center gap-2 text-[12px]">
                  <input
                    type="checkbox"
                    checked={importPreview.createMissing}
                    onChange={(e) =>
                      computeImport(importPreview.res, importPreview.name, importPreview.kind, e.target.checked)
                    }
                  />
                  <span>Create {importPreview.fixable} missing categories/sub-categories</span>
                </label>
              )}
              <button
                type="button"
                disabled={!importPreview.fresh.length}
                onClick={handleConfirmImport}
                className="w-full py-3 rounded-xl text-[13px] font-bold disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
              >
                Import {importPreview.fresh.length} transactions
              </button>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Account Modal */}
      <AnimatePresence>
        {deleteAccState && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
              className="w-full max-w-[360px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
            >
              <h3 className="font-display text-[15px] font-bold">Delete &ldquo;{deleteAccState.name}&rdquo;</h3>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'keep', label: 'Move entries' },
                  { id: 'delete', label: 'Delete all' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDeleteAccState((s) => ({ ...s, mode: m.id }))}
                    className="py-2 rounded-xl text-[12px] font-semibold border"
                    style={{
                      backgroundColor: deleteAccState.mode === m.id ? 'var(--accent)' : 'var(--bg-pill)',
                      color: deleteAccState.mode === m.id ? 'var(--accent-fg)' : 'var(--text-primary)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {deleteAccState.mode === 'keep' && (
                <select
                  value={deleteAccState.to}
                  onChange={(e) => setDeleteAccState((s) => ({ ...s, to: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border bg-transparent text-[16px]"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                >
                  {allAccounts.filter((a) => a.name !== deleteAccState.name).map((a) => (
                    <option key={a.name} value={a.name} style={{ color: '#000' }}>
                      Move to {a.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteAccState(null)}
                  className="flex-1 py-2.5 rounded-xl text-[12px] font-semibold border"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const dropIds = new Set();
                    if (deleteAccState.mode === 'delete') {
                      for (const e of allEntries) {
                        if (e.account === deleteAccState.name) dropIds.add(e.id);
                      }
                    }
                    store.deleteAccount(deleteAccState.name, deleteAccState.to, dropIds);
                    setDeleteAccState(null);
                    toast.success('Account removed');
                  }}
                  className="flex-1 py-2.5 rounded-xl text-[12px] font-bold bg-rose-500 text-white"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* PIN Setup / Ask Modal */}
      <AnimatePresence>
        {pinModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <form
              onSubmit={handlePinSubmit}
              className="w-full max-w-[340px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
            >
              <h3 className="font-display text-[15px] font-bold">
                {pinModal.mode === 'ask' ? 'Enter current PIN' : pinModal.mode === 'change' ? 'Change PIN' : 'Set PIN (4–8 digits)'}
              </h3>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                placeholder="PIN"
                value={pinValue}
                onChange={(e) => setPinValue(e.target.value)}
                autoFocus
                className="w-full px-3 py-2.5 rounded-xl border bg-transparent text-[16px] outline-none"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
              />
              {pinModal.mode !== 'ask' && (
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  placeholder="Repeat PIN"
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border bg-transparent text-[16px] outline-none"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (pinModal.mode === 'ask') pinModal.resolve?.(null);
                    setPinModal(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl text-[12px] font-semibold border"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl text-[12px] font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  Confirm
                </button>
              </div>
            </form>
          </div>
        )}
      </AnimatePresence>

      {/* Vault Passphrase Modal */}
      <AnimatePresence>
        {vaultModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <form
              onSubmit={handleVaultSubmit}
              className="w-full max-w-[350px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
            >
              <h3 className="font-display text-[15px] font-bold">
                {vaultModal === 'off' ? 'Turn off encryption' : vaultModal === 'change' ? 'Change passphrase' : 'Set encryption passphrase'}
              </h3>
              {(vaultModal === 'off' || vaultModal === 'change') && (
                <input
                  type="password"
                  placeholder="Current passphrase"
                  value={vaultCurPass}
                  onChange={(e) => setVaultCurPass(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border bg-transparent text-[16px] outline-none"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                />
              )}
              {vaultModal !== 'off' && (
                <>
                  <input
                    type="password"
                    placeholder="New passphrase (8+ characters)"
                    value={vaultNewPass}
                    onChange={(e) => setVaultNewPass(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border bg-transparent text-[16px] outline-none"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  />
                  <input
                    type="password"
                    placeholder="Repeat passphrase"
                    value={vaultConfirmPass}
                    onChange={(e) => setVaultConfirmPass(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border bg-transparent text-[16px] outline-none"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  />
                </>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setVaultModal(null)}
                  className="flex-1 py-2.5 rounded-xl text-[12px] font-semibold border"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl text-[12px] font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
