import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { SlotNumberFlow as NumberFlow, appToast as toast } from '../lib/motionConfig';
import {
  CreditCard,
  Sliders,
  Palette,
  ShieldCheck,
  Share2,
  Trash2,
  ChevronRight,
  ChevronDown,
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
  Wallet,
  Banknote,
  Cloud,
  Gauge,
  Repeat,
  Pencil,
  CalendarDays,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { formatAmt, formatEGP } from '../lib/helpers';
import {
  APP_VERSION,
  buildWorkbook,
  cashLeft,
  cashStartFor,
  decodeText,
  FUEL_BIG_FILL,
  hardReload,
  isPreviewIsolatedEnv,
  lk,
  parseWorkbook,
  readCsvEntries,
  scopedMonth,
  SCRIPT_LATEST,
  spotCandidates,
  store,
  suggestVehicles,
  subsV12,
  util,
  vault,
  viewLinkUrl,
} from '../lib/bridge';
import Priv from './Priv';
import AccountSheet from './AccountSheet';
import { PageHeader, HeaderAction, Section, Row, Toggle, Segmented, FieldRow, Block, TextButton, PrimaryButton } from './SettingsKit';
import WalletStack3D from './WalletStack3D';
import ArcWalletStack from './ArcWalletStack';
import { SubForm, SubLogo, CancelSheet, fmtDate } from './SubParts';
import { PlansCard, StatementCard, ordinal } from './Installments';
import { BillingCardsPage, BillingFeesPage, BillingSeedPage, UnifiedCardEditorSheet, SeedStatementSheet, StageAConfirmModal } from './billing/BillingSettingsSheets';
import StylePicker from './StylePicker';
import RedesignSelect from './RedesignSelect';
import { isRedesignStyle } from '../lib/styles';

export default function SettingsView({
  concept,
  setConcept,
  themeMode,
  setThemeMode,
  userName = '',
  setUserName,
  glassBars,
  setGlassBars,
  animSpeed = '1',
  setAnimSpeed,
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
  fuelVehicles = [],
  setFuelVehicles,
  locCapture = true,
  setLocCapture,
  privacyBlur = false,
  onTogglePrivacy,
  isDemo = false,
  isViewer = false,
  isReadOnly = false,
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
  billingCtx = null,
  onOpenReview,
}) {
  const [vehicleDraft, setVehicleDraft] = useState('');
  const [focusedSubId, setFocusedSubId] = useState(null);
  const [showSubForm, setShowSubForm] = useState(false);
  const [subPreset, setSubPreset] = useState(null);
  const [cancelSub, setCancelSub] = useState(null);
  const [showHiddenSugg, setShowHiddenSugg] = useState(false);

  // Accounts & budget states
  const [accSheet, setAccSheet] = useState(null); // cash wallet or v1 card fallback draft
  const [cardEditor, setCardEditor] = useState(null); // { mode: 'add' | 'edit', cardId?, accountName? }
  const [seedSheet, setSeedSheet] = useState(null); // { cardId }
  const [stageAModal, setStageAModal] = useState(null); // previewStageAMigration() result
  const [stageABusy, setStageABusy] = useState(false);
  const [deleteAccState, setDeleteAccState] = useState(null); // { name, mode, to }
  const lastBudgetRef = useRef(monthlyBudget || 0);

  // Share viewer states
  const [shareName, setShareName] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [shareCreated, setShareCreated] = useState(null);
  const [viewersList, setViewersList] = useState(null);
  const [shareBusy, setShareBusy] = useState(false);

  // Import/Export & Lock & Vault states
  const fileInputRef = useRef(null);
  const jsonInputRef = useRef(null);
  const [importKind, setImportKind] = useState('xlsx');
  const [importPreview, setImportPreview] = useState(null);
  const [jsonRestorePreview, setJsonRestorePreview] = useState(null);
  const [jsonRestoreConfirmed, setJsonRestoreConfirmed] = useState(false);
  const [jsonRestoreBusy, setJsonRestoreBusy] = useState(false);
  const [hasV1Backup, setHasV1Backup] = useState(false);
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
  const [openAccordion, setOpenAccordion] = useState('money');
  const [slateSettingsTab, setSlateSettingsTab] = useState('money');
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
    if (settingsPage === 'data' && typeof store.hasPreMigrationBackup === 'function') {
      store.hasPreMigrationBackup().then(setHasV1Backup).catch(() => setHasV1Backup(false));
    }
  }, [settingsPage, state.schemaVersion]);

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

  // vehicle names typed often in Transport > Fuel entries, offered as one-tap adds
  const vehicleSuggestions = useMemo(() => {
    const raw = suggestVehicles(viewData.months.flatMap((k) => viewData.by[k].entries), fuelVehicles);
    const seen = new Set();
    return raw.filter((x) => {
      const k = String(x.name || '').trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [viewData, fuelVehicles.join('\u0001')]);
  const addVehicle = (raw) => {
    const name = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!name) return;
    if (fuelVehicles.some((v) => v.toLowerCase() === name.toLowerCase())) {
      toast.error('Already added');
      return;
    }
    setFuelVehicles([...fuelVehicles, name]);
    setVehicleDraft('');
  };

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
  const subHandlers = isReadOnly
    ? {}
    : {
        onSaveSub: (payload) => onSaveSubscription(payload),
        onPauseSub: (sub) => patchSub(sub, { paused: !sub.paused }, sub.paused ? `${sub.name} resumed` : `${sub.name} paused · left out of totals`),
        onRequestCancel: (sub) => setCancelSub(sub),
        onUndoCancel: (sub) => patchSub(sub, { ends: '' }, `${sub.name} will keep renewing`),
      };

  // Account helpers: the sheet keeps a draft; Save sends one store.updateAccount (or addAccount) with what changed.
  const numOrZero = (raw) => {
    const n = parseFloat(String(raw ?? '').replace(/,/g, '').trim());
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };
  const saveAccountSheet = () => {
    const d = accSheet;
    if (!d) return;
    const isCash = d.type === 'cash';
    const closeRaw = String(d.closing || '').trim();
    const closeN = Math.round(Number(closeRaw));
    if (!isCash && installmentsOn && closeRaw && !(closeN >= 1 && closeN <= 31)) {
      toast.error('Closing day must be 1 to 31');
      return;
    }
    const closing = closeRaw ? closeN : 0;
    const dueRaw = String(d.due || '').trim();
    const dueN = Math.round(Number(dueRaw));
    if (!isCash && installmentsOn && dueRaw && !(dueN >= 1 && dueN <= 60)) {
      toast.error('Payment due must be 1 to 60 days after closing');
      return;
    }
    const dueDays = dueRaw ? dueN : 0;
    const ancRaw = String(d.anchor ?? '').trim().replace(/,/g, '');
    const ancDate = String(d.anchorDate || '').trim();
    if (!isCash && installmentsOn && ancRaw && (!isFinite(Number(ancRaw)) || !/^\d{4}-\d{2}-\d{2}$/.test(ancDate))) {
      toast.error(isFinite(Number(ancRaw)) ? 'Bank outstanding needs an "as of" date' : 'Bank outstanding must be a number');
      return;
    }
    const anchor = ancRaw ? Math.round(Number(ancRaw) * 100) / 100 : null;
    const last4 = String(d.last4 || '').trim();
    if (!isCash && last4 && !/^\d{4}$/.test(last4)) {
      toast.error('Card last 4 digits must be exactly 4 digits');
      return;
    }
    if (d.mode === 'add') {
      const err = store.nameError(d.name, allAccounts.map((a) => a.name));
      if (err) {
        toast.error(err);
        return;
      }
      const name = store.addAccount(d.name.trim(), d.type, numOrZero(isCash ? d.cash : d.limit));
      if (!isCash && last4) store.updateAccount(name, { last4 });
      if (!isCash && installmentsOn) {
        const patch = {};
        if (numOrZero(d.credit)) patch.creditLimit = numOrZero(d.credit);
        if (closing) patch.closingDay = closing;
        if (dueDays) patch.dueDays = dueDays;
        if (anchor !== null) Object.assign(patch, { balanceAnchor: anchor, balanceAnchorDate: ancDate });
        if (Object.keys(patch).length) store.updateAccount(name, patch);
      }
      toast.success('Account added');
      setAccSheet(null);
      return;
    }
    const acc = allAccounts.find((a) => a.name === d.origName);
    if (!acc) {
      setAccSheet(null);
      return;
    }
    const patch = {};
    if (isCash) {
      if (String(d.cash).trim() !== String(d.cashInit).trim()) {
        const val = numOrZero(d.cash);
        patch.limit = val ? cashStartFor(viewData, acc, val) : 0;
      }
    } else {
      const lim = numOrZero(d.limit);
      if (lim !== (acc.limit > 0 ? acc.limit : 0)) patch.limit = lim;
      if (last4 !== (acc.last4 || '')) patch.last4 = last4;
      if (installmentsOn) {
        const cl = numOrZero(d.credit);
        if (cl !== (acc.creditLimit || 0)) patch.creditLimit = cl;
        if (closing !== (acc.closingDay || 0)) patch.closingDay = closing;
        if (dueDays !== (acc.dueDays || 0)) patch.dueDays = dueDays;
        const oldAnc = acc.balanceAnchorDate ? acc.balanceAnchor : null;
        if (anchor !== oldAnc || (anchor !== null && ancDate !== acc.balanceAnchorDate))
          Object.assign(patch, anchor === null ? { balanceAnchor: '', balanceAnchorDate: '' } : { balanceAnchor: anchor, balanceAnchorDate: ancDate });
      }
    }
    if (Object.keys(patch).length) {
      store.updateAccount(acc.name, patch);
      toast.success(`${acc.name} saved`);
    }
    setAccSheet(null);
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
  const scriptLabel = isDemo || Number(scriptVersion) >= 1e9
    ? 'Demo'
    : scriptVersion === undefined
      ? 'Checking at next sync'
      : `v${scriptVersion}`;
  const hostLabel = isDemo
    ? 'Demo mode (local storage)'
    : isViewer
      ? 'Shared view-only link'
      : (() => {
          try { return new URL(state.cfg?.url || '').host; } catch { return 'Connected'; }
        })();

  const relTime = (ts) => {
    if (!ts) return 'never synced';
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
  };
  const compact = (n) => {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 1e6) return `${Math.round(v / 1e5) / 10}m`;
    if (Math.abs(v) >= 1e4) return `${Math.round(v / 1e3)}k`;
    if (Math.abs(v) >= 1e3) return `${Math.round(v / 100) / 10}k`;
    return formatEGP(v);
  };

  const syncStatus = state.status || 'ready';
  const syncTone =
    syncStatus === 'error' ? 'var(--negative)' : syncStatus === 'offline' || syncStatus === 'retrying' || state.queue?.length ? 'var(--warning)' : syncStatus === 'syncing' ? 'var(--accent)' : 'var(--positive)';
  const syncWord = syncStatus === 'syncing' ? 'Syncing' : state.queue?.length ? `${state.queue.length} pending` : syncStatus === 'synced' ? 'Synced' : syncStatus.charAt(0).toUpperCase() + syncStatus.slice(1);

  const lockLabel = lockMethod === 'bio' ? 'Face ID' : lockMethod === 'pin' ? 'PIN' : 'No lock';
  const liveAccs = allAccounts.filter((a) => !a.archived);
  const archivedAccs = allAccounts.filter((a) => a.archived);
  const cardCount = liveAccs.filter((a) => a.type !== 'cash').length;
  const cashCount = liveAccs.length - cardCount;
  const nextSub = stackSubs.filter((s) => !s.paused && !s.noMoreRenewals).sort((a, b) => a.daysLeft - b.daysLeft)[0];
  const activeSubs = subscriptions.filter((s) => !s.paused && !s.ended).length;
  const pausedSubs = subscriptions.filter((s) => s.paused && !s.ended).length;
  const canShare = isDemo || scriptVersion === undefined || scriptVersion >= 10;
  const scriptOutdated = !isDemo && scriptVersion && scriptVersion < SCRIPT_LATEST;
  const isRedesign = isRedesignStyle(concept);
  const isAccordionStyle = concept === 'atelier' || concept === 'sage';
  const isSlateSettings = concept === 'slate';
  const conceptName = {
    obsidian: 'Obsidian',
    kinetic: 'Kinetic',
    editorial: 'Editorial',
    daybreak: 'Daybreak',
    atelier: 'Atelier',
    sage: 'Sage',
    slate: 'Slate',
  }[concept] || concept;
  const themeName = { light: 'Light', dark: 'Dark', system: 'System' }[themeMode] || themeMode;

  const cardAccName = settingsPage.startsWith('card:') ? settingsPage.slice(5) : null;
  const cardAcc = cardAccName ? allAccounts.find((a) => a.name === cardAccName) : null;
  const accColor = (acc) => {
    const hit = accounts.find((a) => a.name === acc.name);
    if (hit?.color) return hit.color;
    return acc.type === 'cash' ? '#10B981' : '#64748B';
  };
  const tileBg = (acc) => {
    const c = accColor(acc);
    return `linear-gradient(140deg, ${c} 0%, color-mix(in srgb, ${c} 58%, #0B1020) 100%)`;
  };

  const syncRow = (
    <Section>
      <Row
        icon={isViewer ? Share2 : Cloud}
        color={isDemo ? '#64748B' : '#0EA5E9'}
        label={isDemo ? 'Demo data' : isViewer ? 'View-only link' : 'Google Sheet sync'}
        sub={`${state.error && (syncStatus === 'error' || syncStatus === 'retrying') ? state.error : `${hostLabel} · ${relTime(state.lastSync)}`}`}
        onClick={() => setSettingsPage('about')}
        chevron={true}
        testId="sync-row"
        right={
          <span
            className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[12px] font-semibold shrink-0"
            style={{ backgroundColor: `color-mix(in srgb, ${syncTone} 14%, transparent)`, color: syncTone }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: syncTone }} />
            {syncWord}
          </span>
        }
      />
    </Section>
  );

  const isBillingV2 = Boolean(billingCtx?.billingActive || (state.schemaVersion || 1) >= 2);
  const openAddCashSheet = () =>
    setAccSheet({ mode: 'add', type: 'cash', name: '', limit: '', credit: '', closing: '', due: '', last4: '', cash: '' });
  const openAddSheet = () => {
    if (isBillingV2) {
      setCardEditor({ mode: 'add' });
      return;
    }
    setAccSheet({ mode: 'add', type: 'card', name: '', limit: '', credit: '', closing: '', due: '', last4: '', cash: '' });
  };
  const openEditSheet = (acc) => {
    if (acc.type !== 'cash' && isBillingV2) {
      const bCard = (billingCtx?.cards || []).find(
        (c) => String(c.accountName || c.name || '').toLowerCase() === String(acc.name || '').toLowerCase()
      );
      setCardEditor({ mode: 'edit', cardId: bCard?.id || null, accountName: acc.name });
      return;
    }
    const cashNow = acc.type === 'cash' ? cashLeft(viewData, acc) : null;
    setAccSheet({
      mode: 'edit',
      origName: acc.name,
      type: acc.type === 'cash' ? 'cash' : 'card',
      name: acc.name,
      limit: acc.limit > 0 && acc.type !== 'cash' ? String(acc.limit) : '',
      credit: acc.creditLimit > 0 ? String(acc.creditLimit) : '',
      closing: acc.closingDay ? String(acc.closingDay) : '',
      due: acc.dueDays ? String(acc.dueDays) : '',
      anchor: acc.balanceAnchorDate && acc.balanceAnchor != null ? String(acc.balanceAnchor) : '',
      anchorDate: acc.balanceAnchorDate || '',
      last4: acc.last4 || '',
      cash: cashNow !== null ? String(cashNow) : '',
      cashInit: cashNow !== null ? String(cashNow) : '',
    });
  };

  return (
    <div className={`${isRedesign ? 'tt-screen-inner' : ''} px-4 pt-2`} style={{ paddingBottom: 'calc(140px + var(--safe-b))' }}>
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
      <input
        ref={jsonInputRef}
        type="file"
        hidden
        data-testid="json-restore-file-input"
        accept=".json,application/json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const text = await f.text();
            const preview = store.previewJsonSnapshotRestore(text);
            setJsonRestoreConfirmed(false);
            setJsonRestorePreview(preview);
          } catch (err) {
            toast.error(err?.message || 'Could not read JSON backup');
          }
        }}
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
            <div className="space-y-5" data-testid="settings-home">
              {syncRow}

              {billingCtx?.billingActive && (billingCtx.needsReviewCount || 0) > 0 && !isReadOnly && onOpenReview && (
                <button
                  type="button"
                  data-testid="settings-needs-review-banner"
                  onClick={() => onOpenReview('review')}
                  className="w-full rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
                  style={{
                    backgroundColor: 'var(--bl-warn-soft)',
                    borderColor: 'color-mix(in srgb, var(--bl-warn) 42%, var(--bl-border))',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle size={15} className="shrink-0" style={{ color: 'var(--bl-warn)' }} />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-extrabold truncate" style={{ color: 'var(--bl-text)' }}>
                        {billingCtx.needsReviewCount} {billingCtx.needsReviewCount === 1 ? 'entry needs' : 'entries need'} review
                      </div>
                      <div className="text-[10.5px] truncate" style={{ color: 'var(--bl-text-2)' }}>
                        Confirm refunds, reclassify payments, or edit dates with Due Next preview
                      </div>
                    </div>
                  </div>
                  <span
                    className="px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0"
                    style={{ backgroundColor: 'var(--bl-warn)', color: '#111827' }}
                  >
                    Review
                  </span>
                </button>
              )}

              {isViewer ? (
                <>
                  <Section title="App">
                    <Row icon={Palette} color="#EC4899" label="Appearance" sub={`${conceptName} · ${themeName} · ${navStyle === 'orb' ? 'Side Orb' : 'Center +'} · ${subsStyle === 'arc' ? 'Pass Deck' : '3D Flip'}`} onClick={() => setSettingsPage('appearance')} />
                    <Row icon={ShieldCheck} color="#10B981" label="App lock" sub={lockLabel} onClick={() => setSettingsPage('privacy')} />
                  </Section>
                  <Section title="About">
                    <Row icon={Smartphone} color="#6366F1" label="About & updates" sub={`v${APP_VERSION}`} onClick={() => setSettingsPage('about')} />
                  </Section>
                </>
              ) : (() => {
                const groups = [
                  {
                    id: 'money',
                    label: 'Money',
                    desc: 'Wallets, budgets & subscriptions',
                    icon: Wallet,
                    color: '#6366F1',
                    rows: (
                      <>
                        <Row
                          icon={Wallet}
                          color="#6366F1"
                          label="Wallets & cards"
                          sub={`${cardCount} card${cardCount === 1 ? '' : 's'} · ${cashCount} cash${archivedAccs.length ? ` · ${archivedAccs.length} archived` : ''}`}
                          onClick={() => setSettingsPage('wallets')}
                          testId="row-wallets"
                        />
                        <Row
                          icon={Gauge}
                          color="#0EA5E9"
                          label="Budget & rules"
                          sub={`${monthlyBudget > 0 ? `${formatEGP(monthlyBudget)} ${currency}/mo` : 'No monthly cap'}${installmentsOn ? ` · installments ≥ ${formatEGP(instThreshold)}` : ''}`}
                          onClick={() => setSettingsPage('budget')}
                        />
                        <Row
                          icon={Repeat}
                          color="#8B5CF6"
                          label="Subscriptions"
                          sub={`${activeSubs} active${pausedSubs ? ` · ${pausedSubs} paused` : ''}${nextSub ? ` · next: ${nextSub.name}` : ''}`}
                          value={activeSubs ? String(activeSubs) : null}
                          onClick={() => setSettingsPage('subscriptions')}
                          testId="row-subscriptions"
                        />
                        {billingCtx?.billingActive || (state.schemaVersion || 1) >= 2 ? (
                          <>
                            <Row
                              icon={CreditCard}
                              color="#2563EB"
                              label="Cards & billing cycles"
                              sub={`${billingCtx?.cards?.length || 0} card${(billingCtx?.cards?.length || 0) === 1 ? '' : 's'} · cutoffs, limits, EPP & pay-by`}
                              onClick={() => setSettingsPage('billing-cards')}
                              testId="row-billing-cards"
                            />
                            {onOpenReview && (
                              <Row
                                icon={AlertTriangle}
                                color="#F59E0B"
                                label="Review & missing-entry check"
                                sub={
                                  (billingCtx?.needsReviewCount || 0) > 0
                                    ? `${billingCtx.needsReviewCount} ${billingCtx.needsReviewCount === 1 ? 'entry needs' : 'entries need'} review · same-day charge check`
                                    : `${billingCtx?.sameDayDuplicates?.length || 0} same-day charge pair${(billingCtx?.sameDayDuplicates?.length || 0) === 1 ? '' : 's'} · no auto-dedup`
                                }
                                value={(billingCtx?.needsReviewCount || 0) > 0 ? String(billingCtx.needsReviewCount) : null}
                                onClick={() => onOpenReview((billingCtx?.needsReviewCount || 0) > 0 ? 'review' : 'missing')}
                                testId="row-billing-review"
                              />
                            )}
                            <Row
                              icon={CalendarDays}
                              color="#0D9488"
                              label="Recurring fee templates"
                              sub={`${billingCtx?.feeTemplates?.length || 0} template${(billingCtx?.feeTemplates?.length || 0) === 1 ? '' : 's'} · display-only predictions`}
                              onClick={() => setSettingsPage('billing-fees')}
                              testId="row-billing-fees"
                            />
                            <Row
                              icon={Lock}
                              color="#D97706"
                              label="Seed statement (Stage B)"
                              sub="Concrete opening statement & diff"
                              onClick={() => setSeedSheet({ cardId: billingCtx?.cards?.[0]?.id || '' })}
                              testId="row-billing-seed"
                            />
                          </>
                        ) : (
                          <Row
                            icon={CreditCard}
                            color="#2563EB"
                            label="Billing cycles (v2)"
                            sub="Upgrade schema in Export & backups"
                            onClick={() => setSettingsPage('data')}
                            testId="row-billing-upgrade"
                          />
                        )}
                      </>
                    ),
                  },
                  {
                    id: 'app',
                    label: 'App',
                    desc: 'Themes, greeting, lock & encryption',
                    icon: Palette,
                    color: '#EC4899',
                    rows: (
                      <>
                        <Row icon={Palette} color="#EC4899" label="Appearance" sub={`${conceptName} · ${themeName} · ${navStyle === 'orb' ? 'Side Orb' : 'Center +'}`} onClick={() => setSettingsPage('appearance')} />
                        <Row icon={ShieldCheck} color="#10B981" label="Privacy & security" sub={`${lockLabel} · ${vaultMode ? 'Encrypted' : 'Not encrypted'}`} onClick={() => setSettingsPage('privacy')} />
                      </>
                    ),
                  },
                  {
                    id: 'data',
                    label: 'Data & sharing',
                    desc: 'View-only links, backups, Excel/CSV & trash',
                    icon: FileSpreadsheet,
                    color: '#22A06B',
                    rows: (
                      <>
                        {canShare && (
                          <Row
                            icon={Share2}
                            color="#06B6D4"
                            label="Share view-only"
                            sub={viewersList?.length ? `${viewersList.length} ${viewersList.length === 1 ? 'person has' : 'people have'} a link` : 'Read-only link for family or accountant'}
                            onClick={() => setSettingsPage('share')}
                          />
                        )}
                        <Row icon={FileSpreadsheet} color="#22A06B" label="Export & import" sub={`Schema v${state.schemaVersion || 1} · JSON backup, Excel & CSV`} onClick={() => setSettingsPage('data')} testId="row-data" />
                        <Row
                          icon={Trash2}
                          color="#F43F5E"
                          label="Recently deleted"
                          sub={trash.length ? `${trash.length} item${trash.length === 1 ? '' : 's'} · kept for 60 days` : 'Empty · items are kept for 60 days'}
                          badge={trash.length ? String(trash.length) : null}
                          onClick={() => setSettingsPage('trash')}
                        />
                      </>
                    ),
                  },
                  {
                    id: 'about',
                    label: 'About',
                    desc: 'Version, updates & sync details',
                    icon: Smartphone,
                    color: '#64748B',
                    rows: (
                      <Row
                        icon={Smartphone}
                        color="#64748B"
                        label="About & updates"
                        sub={`App v${APP_VERSION}${!isDemo && scriptVersion && Number(scriptVersion) < 1e9 ? ` · Script v${scriptVersion}` : ''}`}
                        badge={scriptOutdated ? 'Update' : null}
                        onClick={() => setSettingsPage('about')}
                      />
                    ),
                  },
                ];

                // ATELIER & SAGE: Smooth CSS-grid accordions where collapsed headers scale down cleanly
                if (isAccordionStyle) {
                  return (
                    <div className={`tt-acc-list ${openAccordion ? 'has-open' : ''}`}>
                      {groups.map((g) => {
                        const isOpen = openAccordion === g.id;
                        const GIcon = g.icon;
                        return (
                          <div key={g.id} className={`tt-acc-item ${isOpen ? 'open' : ''}`}>
                            <button
                              type="button"
                              className="tt-acc-head"
                              aria-expanded={isOpen}
                              onClick={() => setOpenAccordion(isOpen ? null : g.id)}
                            >
                              <div className="tt-acc-head-main">
                                {concept === 'sage' && (
                                  <span
                                    className="w-8 h-8 rounded-[10px] inline-flex items-center justify-center shrink-0"
                                    style={{ backgroundColor: 'var(--tt-accent-soft)', color: 'var(--tt-accent)' }}
                                  >
                                    <GIcon size={15} />
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <div
                                    className={concept === 'atelier' ? 'tt-serif' : ''}
                                    style={{ fontSize: 15, fontWeight: 700, color: 'var(--tt-text)' }}
                                  >
                                    {g.label}
                                  </div>
                                  <div className="tt-acc-desc" style={{ fontSize: 11.5, color: 'var(--tt-text-3)' }}>
                                    {g.desc}
                                  </div>
                                </div>
                              </div>
                              <ChevronDown size={17} className="tt-acc-chev" aria-hidden="true" />
                            </button>
                            <div className="tt-acc-body">
                              <div className="tt-acc-body-inner">
                                <div className="tt-acc-pad">
                                  <Section>{g.rows}</Section>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                // SLATE: Crisp top segmented tab strip switching category panels
                if (isSlateSettings) {
                  const activeGroup = groups.find((g) => g.id === slateSettingsTab) || groups[0];
                  return (
                    <div className="space-y-4">
                      <div className="tt-seg-bar" role="tablist" aria-label="Settings sections">
                        {groups.map((g) => {
                          const active = g.id === slateSettingsTab;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              className={`tt-seg-btn ${active ? 'active' : ''}`}
                              onClick={() => setSlateSettingsTab(g.id)}
                            >
                              {g.id === 'data' ? 'Data' : g.label}
                            </button>
                          );
                        })}
                      </div>
                      <Section title={activeGroup.label}>{activeGroup.rows}</Section>
                    </div>
                  );
                }

                // DAYBREAK & EXISTING STYLES: Clean grouped drill-down list
                return (
                  <div className="space-y-6">
                    {groups.map((g) => (
                      <Section key={g.id} title={g.label}>{g.rows}</Section>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {/* WALLETS & CARDS */}
          {settingsPage === 'wallets' && (
            <div className="space-y-4" data-testid="wallets-page">
              <PageHeader
                title="Wallets & cards"
                subtitle={isReadOnly ? null : isBillingV2 ? 'Tap a card to edit rules, limits & SMS.' : 'Tap a card for its statement and plans.'}
                action={!isReadOnly && <HeaderAction icon={Plus} onClick={openAddSheet}>Add</HeaderAction>}
              />

              {liveAccs.map((acc) => {
                const isCash = acc.type === 'cash';
                const isMain = allAccounts[0]?.name === acc.name;
                const spent = scopedMonth(viewData, util.currentKey(), acc.name).spent;
                const cashNow = isCash ? cashLeft(viewData, acc) : null;
                const pct = acc.limit > 0 ? Math.min(100, Math.round((spent / acc.limit) * 100)) : 0;
                const toDetail = !isCash && installmentsOn;
                const onTile = !isCash && isBillingV2 && !isReadOnly
                  ? () => openEditSheet(acc)
                  : toDetail
                    ? () => setSettingsPage(`card:${acc.name}`)
                    : !isReadOnly
                      ? () => openEditSheet(acc)
                      : undefined;
                const uiAcc = accounts.find((a) => a.name === acc.name);
                const billingCard = !isCash && billingCtx?.billingActive ? billingCtx.cards.find((c) => c.accountName === acc.name || c.name === acc.name) : null;
                const closesDay = billingCard?.cutoffDay || acc.closingDay;
                const stats = isCash
                  ? []
                  : billingCtx?.billingActive && uiAcc?.cardToPay != null
                    ? [
                        { k: 'To pay', v: compact(uiAcc.cardToPay) },
                        { k: 'Credit', v: (billingCard?.creditLimit ?? acc.creditLimit) > 0 ? compact(billingCard?.creditLimit ? billingCard.creditLimit / 100 : acc.creditLimit) : '—' },
                        { k: 'Closes', v: closesDay ? ordinal(closesDay) : 'Month end' },
                      ]
                    : [
                        { k: 'Budget', v: acc.limit > 0 ? compact(acc.limit) : '—' },
                        ...(installmentsOn
                          ? [
                              { k: 'Credit', v: acc.creditLimit > 0 ? compact(acc.creditLimit) : '—' },
                              { k: 'Closes', v: acc.closingDay ? ordinal(acc.closingDay) : 'Month end' },
                            ]
                          : [{ k: 'This month', v: compact(spent) }]),
                      ];
                return (
                  <div
                    key={acc.name}
                    role={onTile ? 'button' : undefined}
                    tabIndex={onTile ? 0 : undefined}
                    onClick={onTile}
                    onKeyDown={(e) => { if (onTile && e.key === 'Enter') onTile(); }}
                    className={`wallet-tile ${onTile ? 'cursor-pointer active:scale-[0.99] transition-transform' : ''}`}
                    style={{ background: tileBg(acc) }}
                    data-testid="wallet-tile"
                  >
                    <div className="relative z-[1]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] opacity-75 inline-flex items-center gap-1.5">
                            {isCash ? <Banknote size={12} /> : <CreditCard size={12} />}
                            {isCash ? 'Cash' : 'Credit card'}
                            {isMain ? ' · Main' : ''}
                          </div>
                          <div className="text-[20px] font-bold leading-tight mt-0.5 truncate">{acc.name}</div>
                          {!isCash && acc.last4 && <div className="text-[12px] opacity-80 tabular-nums mt-0.5">•••• {acc.last4}</div>}
                        </div>
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); openEditSheet(acc); }}
                            className="shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[12px] font-semibold active:scale-95 transition-transform"
                            style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}
                            aria-label={`Edit ${acc.name}`}
                          >
                            <Pencil size={12} /> Edit
                          </button>
                        )}
                      </div>

                      {isCash ? (
                        <div className="mt-4">
                          <div className="text-[12px] opacity-75">On hand</div>
                          {cashNow !== null ? (
                            <div className="text-[28px] font-bold tabular-nums leading-tight">
                              <Priv on={privacyBlur}>{formatAmt(cashNow)}</Priv> <span className="text-[14px] font-semibold opacity-80">{currency}</span>
                            </div>
                          ) : (
                            <div className="text-[13px] mt-0.5 opacity-90">Not tracked · {isReadOnly ? 'no balance set' : 'tap Edit to set the cash you hold'}</div>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="mt-4 flex items-baseline justify-between text-[12.5px] tabular-nums">
                            <span className="opacity-90">
                              <Priv on={privacyBlur}>{formatAmt(spent)}</Priv>
                              {acc.limit > 0 ? <> of <Priv on={privacyBlur}>{formatEGP(acc.limit)}</Priv></> : ''} this month
                            </span>
                            {acc.limit > 0 && (
                              <span className="font-semibold">
                                <Priv on={privacyBlur}>{formatEGP(Math.max(0, acc.limit - spent))}</Priv> left
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(255,255,255,0.22)' }}>
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: privacyBlur ? '0%' : `${acc.limit > 0 ? pct : 0}%`,
                                backgroundColor: pct >= 100 ? '#FDA4AF' : '#fff',
                              }}
                            />
                          </div>
                          <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
                            {stats.map((s) => (
                              <div key={s.k} className="wallet-stat">
                                <div className="text-[10.5px] uppercase tracking-[0.06em] opacity-75">{s.k}</div>
                                <div className="text-[14px] font-bold tabular-nums truncate">
                                  {s.k === 'Closes' ? s.v : <Priv on={privacyBlur}>{s.v}</Priv>}
                                </div>
                              </div>
                            ))}
                          </div>
                          {toDetail && (
                            <div className="mt-3 flex items-center justify-end">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSettingsPage(`card:${acc.name}`);
                                }}
                                className="inline-flex items-center gap-0.5 text-[12px] font-semibold opacity-90 hover:opacity-100"
                              >
                                Statement &amp; plans <ChevronRight size={14} />
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {!isReadOnly && liveAccs.filter((a) => a.type !== 'cash').length >= 2 && liveAccs.some((a) => a.type !== 'cash' && !a.last4) && (
                <p className="px-4 text-[12px] leading-snug" style={{ color: 'var(--text-muted)' }} data-testid="last4-hint">
                  With several cards, set each card's last 4 digits (tap Edit) so bank SMS go to the right one.{' '}
                  <a href="https://cc-expenses.pages.dev/shortcuts" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>
                    Shortcut guide
                  </a>
                </p>
              )}

              {archivedAccs.length > 0 && (
                <Section title="Archived" footer="Archived accounts are hidden from Home and the entry sheet. Their entries stay.">
                  {archivedAccs.map((acc) => (
                    <Row
                      key={acc.name}
                      icon={acc.type === 'cash' ? Banknote : CreditCard}
                      color="#94A3B8"
                      label={acc.name}
                      sub={acc.type === 'cash' ? 'Cash · archived' : 'Card · archived'}
                      onClick={!isReadOnly ? () => openEditSheet(acc) : undefined}
                      right={
                        !isReadOnly && (
                          <TextButton
                            onClick={(e) => {
                              e.stopPropagation();
                              store.updateAccount(acc.name, { archived: false });
                              toast.success(`${acc.name} restored`);
                            }}
                          >
                            Restore
                          </TextButton>
                        )
                      }
                      chevron={false}
                    />
                  ))}
                </Section>
              )}

              {!installmentsOn && !isReadOnly && (
                <p className="px-4 text-[12px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Statement closing days, credit limits and installment plans need the sheet script v13. Update it from About, then sync.
                </p>
              )}
            </div>
          )}

          {/* CARD DETAIL */}
          {cardAccName && (() => {
            const detailBillingCard = billingCtx?.billingActive
              ? billingCtx.cards.find((c) => String(c.accountName || c.name || '').toLowerCase() === String(cardAccName).toLowerCase())
              : null;
            const detailCloseDay = detailBillingCard?.cutoffDay || cardAcc?.closingDay;
            return (
              <div className="space-y-4" data-testid="card-detail">
                <PageHeader
                  title={cardAccName}
                  subtitle={
                    cardAcc
                      ? `Credit card · ${detailCloseDay ? `statement closes on the ${ordinal(detailCloseDay)}` : 'calendar-month statement'}${cardAcc.archived ? ' · archived' : ''}`
                      : 'This account no longer exists.'
                  }
                  action={cardAcc && !isReadOnly && <HeaderAction icon={Pencil} onClick={() => openEditSheet(cardAcc)}>Edit</HeaderAction>}
                />
                {cardAcc && installmentsOn && (
                  <>
                    <StatementCard view={viewData} account={cardAcc} currency={currency} privacyBlur={privacyBlur} />
                    {(viewData.plans || []).some((p) => p.account === cardAcc.name) ? (
                      <PlansCard view={viewData} account={cardAcc.name} currency={currency} privacyBlur={privacyBlur} onOpen={onOpenPlan} />
                    ) : (
                      <Section title="Installment plans" footer={`Card purchases of ${formatEGP(instThreshold)} ${currency} or more show “Convert to installments” in Activity.`}>
                        <Row icon={CalendarDays} color="#94A3B8" label="No plans on this card" sub="Converted purchases appear here" />
                      </Section>
                    )}
                  </>
                )}
                {cardAcc && !installmentsOn && (
                  <p className="px-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Statements and installment plans need the sheet script v13. Update it from About, then sync.
                  </p>
                )}
              </div>
            );
          })()}

          {/* BILLING V2 SUB-PAGES */}
          {settingsPage === 'billing-cards' && billingCtx && (
            <BillingCardsPage
              billingCtx={billingCtx}
              isReadOnly={isReadOnly}
              onEditCard={(c) => setCardEditor({ mode: 'edit', cardId: c.id, accountName: c.accountName || c.name })}
              onAddCard={() => setCardEditor({ mode: 'add' })}
            />
          )}
          {settingsPage === 'billing-fees' && billingCtx && (
            <BillingFeesPage billingCtx={billingCtx} currency={currency} privacyBlur={privacyBlur} isReadOnly={isReadOnly} />
          )}
          {settingsPage === 'billing-seed' && billingCtx && (
            <BillingSeedPage
              billingCtx={billingCtx}
              onOpenSeed={(cid) => setSeedSheet({ cardId: cid })}
            />
          )}

          {/* BUDGET & RULES */}
          {settingsPage === 'budget' && (
            <div className="space-y-6">
              <PageHeader title="Budget & rules" />

              <Section title="Monthly budget" footer="An overall cap across all wallets. Each card's own budget is set in Wallets & cards.">
                <Row
                  label="Monthly budget"
                  sub={monthlyBudget > 0 ? 'Shown on Home and in Insights' : 'Off · Home uses the card budgets'}
                  right={
                    <Toggle
                      label="Monthly budget"
                      disabled={isReadOnly}
                      checked={monthlyBudget > 0}
                      onChange={(on) => {
                        if (on) setMonthlyBudget(lastBudgetRef.current || 20000);
                        else {
                          lastBudgetRef.current = monthlyBudget;
                          setMonthlyBudget(0);
                        }
                      }}
                    />
                  }
                />
                {monthlyBudget > 0 && (
                  <Block>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[26px] font-bold tabular-nums tracking-tight" style={{ color: 'var(--text-primary)' }}>
                        <NumberFlow value={monthlyBudget} format={{ maximumFractionDigits: 0 }} />{' '}
                        <span className="text-[14px] font-semibold" style={{ color: 'var(--text-muted)' }}>{currency}</span>
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        aria-label="Monthly budget amount"
                        disabled={isReadOnly}
                        value={monthlyBudget || ''}
                        onChange={(e) => setMonthlyBudget(Math.max(0, Number(e.target.value) || 0))}
                        className="set-input"
                      />
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="60000"
                      step="500"
                      aria-label="Monthly budget slider"
                      disabled={isReadOnly}
                      value={Math.min(60000, monthlyBudget)}
                      onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                      className="set-range"
                    />
                    <div className="flex justify-between text-[11px] tabular-nums -mt-1" style={{ color: 'var(--text-muted)' }}>
                      <span>0</span>
                      <span>60,000</span>
                    </div>
                  </Block>
                )}
              </Section>

              <Section title="Format">
                <FieldRow label="Currency symbol" sub="Shown after every amount" htmlFor="set-currency">
                  <input
                    id="set-currency"
                    type="text"
                    maxLength={4}
                    placeholder="EGP"
                    disabled={isReadOnly}
                    value={state.settings?.currency ?? ''}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="set-input"
                    style={{ width: 88 }}
                  />
                </FieldRow>
              </Section>

              <Section title="Smart rules">
                {installmentsOn && (
                  <FieldRow label="Suggest installments from" sub="Card purchases at or above this show “Convert”" htmlFor="inst-threshold">
                    <input
                      id="inst-threshold"
                      key={`thr-${instThreshold}`}
                      type="number"
                      inputMode="decimal"
                      disabled={isReadOnly}
                      defaultValue={instThreshold}
                      onBlur={(e) => {
                        const n = Math.round(Number(e.target.value) * 100) / 100;
                        if (n > 0 && n !== instThreshold) {
                          setInstThreshold?.(n);
                          toast.success('Saved');
                        }
                      }}
                      className="set-input"
                      style={{ width: 104 }}
                    />
                  </FieldRow>
                )}
                <Block
                  label="Vehicles"
                  sub={
                    fuelVehicles.length === 0
                      ? 'Add your vehicles to note fuel entries by vehicle. With none, fuel is left as it is.'
                      : fuelVehicles.length === 1
                        ? `Fuel entries are noted “Fuel - ${fuelVehicles[0]}”`
                        : fuelVehicles.length === 2
                          ? `Fuel of the cutoff below or more is noted as ${fuelVehicles[0]}, less as ${fuelVehicles[1]}`
                          : 'Fuel is noted as the vehicle whose past fills are closest in size'
                  }
                >
                  {fuelVehicles.length > 0 && (
                    <div className="flex flex-wrap gap-2" data-testid="vehicle-list">
                      {fuelVehicles.map((v) => (
                        <span key={v} className="inline-flex items-center gap-1.5 h-8 pl-3 pr-1.5 rounded-full text-[13px] font-semibold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                          {v}
                          {!isReadOnly && (
                            <button
                              type="button"
                              aria-label={`Remove ${v}`}
                              onClick={() => setFuelVehicles(fuelVehicles.filter((x) => x !== v))}
                              className="w-5 h-5 rounded-full flex items-center justify-center active:scale-90"
                            >
                              <X size={13} />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                  {!isReadOnly && (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addVehicle(vehicleDraft);
                      }}
                    >
                      <input
                        type="text"
                        maxLength={30}
                        aria-label="Vehicle name"
                        placeholder="Add a vehicle, e.g. Corolla"
                        value={vehicleDraft}
                        onChange={(e) => setVehicleDraft(e.target.value)}
                        className="set-input set-input-wide flex-1"
                      />
                      <TextButton type="submit" disabled={!vehicleDraft.trim()}>Add</TextButton>
                    </form>
                  )}
                  {!isReadOnly && vehicleSuggestions.length > 0 && (
                    <div>
                      <div className="text-[12px] mb-1.5" style={{ color: 'var(--text-muted)' }}>Seen often in your fuel entries</div>
                      <div className="flex flex-wrap gap-2" data-testid="vehicle-suggestions">
                        {vehicleSuggestions.map((x) => (
                          <button
                            key={x.name}
                            type="button"
                            onClick={() => addVehicle(x.name)}
                            aria-label={`Add vehicle ${x.name}`}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-full text-[13px] font-semibold active:scale-95 transition-transform"
                            style={{ border: '1px dashed var(--accent)', color: 'var(--accent)' }}
                          >
                            <Plus size={13} />
                            <span>{x.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </Block>
                {fuelVehicles.length === 2 && (
                <Block
                  label="Fuel cutoff"
                  sub={<>Fuel of <NumberFlow value={fuelCutoff} format={{ maximumFractionDigits: 0 }} /> {currency} or more is noted as {fuelVehicles[0]}, less as {fuelVehicles[1]}</>}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min="200"
                      max="1500"
                      step="25"
                      aria-label="Fuel cutoff"
                      disabled={isReadOnly}
                      value={fuelCutoff}
                      onChange={(e) => setFuelCutoff(Number(e.target.value))}
                      className="set-range flex-1"
                    />
                    <span className="text-[14px] font-semibold tabular-nums w-[72px] text-right" style={{ color: 'var(--text-primary)' }}>
                      <NumberFlow value={fuelCutoff} format={{ maximumFractionDigits: 0 }} /> <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>{currency}</span>
                    </span>
                  </div>
                </Block>
                )}
                {!isReadOnly && (
                  <Row
                    label="Save purchase location"
                    sub="Attach GPS to new manual entries"
                    right={<Toggle label="Toggle Location Capture" checked={locCapture} onChange={setLocCapture} />}
                  />
                )}
              </Section>
            </div>
          )}

          {/* SUBSCRIPTIONS */}
          {settingsPage === 'subscriptions' && (
            <div className="space-y-4">
              <PageHeader
                title="Subscriptions"
                subtitle={subsStyle === 'arc' ? 'Tap a pass to inspect · pull the stack to fan' : 'Tap any card to flip it'}
                action={
                  !isReadOnly && (
                    <HeaderAction icon={showSubForm ? X : Plus} onClick={() => (showSubForm ? closeSubForm() : openNewSubForm())} aria-expanded={showSubForm}>
                      {showSubForm ? 'Close' : 'Add'}
                    </HeaderAction>
                  )
                }
              />

              <Segmented
                value={subsStyle}
                onChange={setSubsStyle}
                options={[
                  { id: 'flip', label: '3D Flip' },
                  { id: 'arc', label: 'Pass Deck' },
                ]}
              />

              <AnimatePresence>
                {showSubForm && !isReadOnly && (
                  <motion.div
                    key="sub-add-form"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="surface-card p-4 overflow-hidden"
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
                <div>
                  <div className="set-label px-4 mb-1.5">Next 14 days · {upcoming14.length}</div>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4">
                    {upcoming14.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setFocusedSubId(s.id)}
                        className="surface-card px-3.5 py-2.5 shrink-0 text-left"
                        style={{ borderRadius: 14 }}
                      >
                        <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{s.name}</div>
                        <div className="text-[12px] tabular-nums mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {s.daysLeft < 0 ? `${-s.daysLeft} day${s.daysLeft === -1 ? '' : 's'} late` : s.daysLeft === 0 ? 'Today' : s.daysLeft === 1 ? 'Tomorrow' : `in ${s.daysLeft} days`} · {formatAmt(s.amount)} {currency}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sleepyAnnualSavings > 0 && (
                <div
                  className="px-4 py-3 rounded-2xl border flex items-center gap-3"
                  style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', borderColor: 'rgba(245, 158, 11, 0.3)' }}
                >
                  <span className="text-[20px]">💤</span>
                  <div className="text-[13px]">
                    <strong style={{ color: 'var(--text-primary)' }}>
                      Save <NumberFlow value={sleepyAnnualSavings} format={{ maximumFractionDigits: 0 }} /> {currency}/year
                    </strong>
                    <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                      from subscriptions rated Sleepy — tap a card to review
                    </div>
                  </div>
                </div>
              )}

              {stackSubs.length === 0 ? (
                <div className="surface-card px-6 py-8 text-center">
                  <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>No subscriptions yet</div>
                  <div className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>
                    Tap Add to track Netflix, Spotify, iCloud or a gym plan.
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
                  isViewer={isReadOnly}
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
                  isViewer={isReadOnly}
                />
              )}

              {(spottedSubs.length > 0 || spotted.hidden.length > 0) && !isReadOnly && (
                <Section
                  title="Spotted in your entries"
                  footer={
                    spotted.hidden.length > 0 && (
                      <>
                        {spotted.hidden.length} hidden suggestion{spotted.hidden.length === 1 ? '' : 's'} ·{' '}
                        <button type="button" className="font-semibold" style={{ color: 'var(--accent)' }} aria-expanded={showHiddenSugg} onClick={() => setShowHiddenSugg((v) => !v)}>
                          {showHiddenSugg ? 'Hide' : 'Show'}
                        </button>
                      </>
                    )
                  }
                >
                  {spottedSubs.map((sp) => (
                    <div key={sp.key} className="set-row">
                      <SubLogo sub={{ name: sp.name }} size={30} inner={16} radius={8} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>{sp.name}</div>
                        <div className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                          {formatAmt(sp.last.amount)} {currency} · {sp.months.size} month{sp.months.size === 1 ? '' : 's'}
                        </div>
                      </div>
                      <TextButton
                        onClick={() =>
                          openNewSubForm({
                            name: sp.name,
                            amount: sp.last.amount,
                            day: Number(sp.last.date.slice(8, 10)) || 1,
                            category: sp.last.category,
                            account: sp.last.account,
                          })
                        }
                      >
                        Add
                      </TextButton>
                      <button
                        type="button"
                        onClick={() => ignoreSuggestion(sp.key)}
                        className="w-8 h-8 -mr-1.5 rounded-full inline-flex items-center justify-center shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                        aria-label={`Don't suggest ${sp.name} again`}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                  {showHiddenSugg &&
                    spotted.hidden.map((sp) => (
                      <Row
                        key={sp.key}
                        label={sp.name}
                        sub="Hidden"
                        right={<TextButton onClick={() => unignoreSuggestion(sp.key)}>Suggest again</TextButton>}
                      />
                    ))}
                  {spottedSubs.length === 0 && !showHiddenSugg && <Row label="Nothing new spotted" sub="Recurring purchases show up here" />}
                </Section>
              )}

              {endedSubs.length > 0 && (
                <Section title={`Ended & cancelled · ${endedSubs.length}`}>
                  {endedSubs.map((s) => (
                    <div key={s.id} className="set-row">
                      <SubLogo sub={s} size={30} inner={16} radius={8} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>{s.name}</div>
                        <div className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                          Ended {fmtDate(s.ends)} · {formatAmt(s.amount)} {currency}{s.yearly ? '/yr' : '/mo'}
                        </div>
                      </div>
                      {!isReadOnly && (
                        <>
                          <TextButton onClick={() => patchSub(s, { ends: '' }, `${s.name} restored`)}>Restore</TextButton>
                          <TextButton danger onClick={() => onDeleteSubscription?.(s.id)}>Delete</TextButton>
                        </>
                      )}
                    </div>
                  ))}
                </Section>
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

          {/* APPEARANCE */}
          {settingsPage === 'appearance' && (
            <div className="space-y-6">
              <PageHeader title="Appearance" />

              <section>
                <StylePicker value={concept} onChange={setConcept} />
              </section>

              {setUserName && (
                <Section title="Greeting" footer="Shown in the header for Daybreak, Atelier, Sage, and Slate.">
                  <FieldRow label="First name" htmlFor="set-user-name">
                    <input
                      id="set-user-name"
                      type="text"
                      maxLength={32}
                      placeholder="e.g. Peter"
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      className="set-input"
                      style={{ width: 152, textAlign: 'left' }}
                    />
                  </FieldRow>
                </Section>
              )}

              <Section title="Theme">
                <Block>
                  <Segmented value={themeMode} onChange={setThemeMode} options={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'System' }]} />
                </Block>
              </Section>

              <Section title="Layout">
                <Row
                  label="Bottom dock"
                  right={<Segmented size="sm" className="w-[168px]" value={navStyle} onChange={setNavStyle} options={[{ id: 'center', label: 'Center +' }, { id: 'orb', label: 'Side Orb' }]} />}
                />
                <Row
                  label="Subscriptions"
                  right={<Segmented size="sm" className="w-[168px]" value={subsStyle} onChange={setSubsStyle} options={[{ id: 'flip', label: '3D Flip' }, { id: 'arc', label: 'Pass Deck' }]} />}
                />
                <Row label="Glass bars" sub="Translucent blur on bars and cards" right={<Toggle label="Toggle Glass Bars" checked={glassBars} onChange={setGlassBars} />} />
                {setAnimSpeed && (
                  <Row
                    label="Animation speed"
                    sub="Motion timing across tabs, sheets, and numbers"
                    right={
                      <Segmented
                        size="sm"
                        className="w-[168px]"
                        value={animSpeed}
                        onChange={setAnimSpeed}
                        options={[
                          { id: '0.85', label: '0.85x' },
                          { id: '1', label: '1x' },
                          { id: '1.25', label: '1.25x' },
                        ]}
                      />
                    }
                  />
                )}
              </Section>

              <Section title="Interface" footer="Classic keeps the original interface on the same data and Google Sheet. Switch back from Settings › Appearance anytime.">
                <Row label="App interface" value="Modern" />
                <Row label="Switch to classic interface" accent icon={ExternalLink} color="#64748B" onClick={switchToClassicUi} chevron={false} />
              </Section>
            </div>
          )}

          {/* PRIVACY & SECURITY */}
          {settingsPage === 'privacy' && (
            <div className="space-y-6">
              <PageHeader title={isViewer ? 'App lock' : 'Privacy & security'} />

              <Section title="App lock">
                <Block>
                  <Segmented value={lockMethod} onChange={handleLockMethod} options={[{ id: 'off', label: 'Off' }, { id: 'bio', label: 'Face ID' }, { id: 'pin', label: 'PIN' }]} />
                </Block>
                {lockMethod !== 'off' && (
                  <>
                    <Row
                      label="Lock after away"
                      right={
                        <Segmented
                          size="sm"
                          className="w-[176px]"
                          value={String(lockDelay)}
                          onChange={(v) => store.saveSettings({ lock: { ...lockCfg, delay: Number(v) } })}
                          options={[{ id: '0', label: 'Now' }, { id: '60', label: '1m' }, { id: '300', label: '5m' }, { id: '900', label: '15m' }]}
                        />
                      }
                    />
                    {lockMethod === 'pin' && (
                      <Row
                        label="Change PIN"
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
                      />
                    )}
                    <Row label="Lock now" accent icon={Lock} color="var(--accent)" onClick={() => lk.lockApp()} chevron={false} />
                  </>
                )}
              </Section>

              {!isViewer && (
                <Section title="Encryption" footer="AES-256 scrambles the copy of your data stored on this phone.">
                  <Row
                    label="AES-256 encryption"
                    sub={vaultMode === 'device' ? 'On · automatic device key' : vaultMode === 'passphrase' ? 'On · passphrase protected' : 'Off · stored unscrambled on this phone'}
                    right={
                      <span
                        className="h-6 px-2.5 rounded-full inline-flex items-center text-[12px] font-semibold shrink-0"
                        style={{
                          backgroundColor: vaultMode ? 'color-mix(in srgb, var(--positive) 14%, transparent)' : 'var(--bg-pill)',
                          color: vaultMode ? 'var(--positive)' : 'var(--text-secondary)',
                        }}
                      >
                        {vaultMode ? 'On' : 'Off'}
                      </span>
                    }
                  />
                  {vaultMode === 'device' ? (
                    <Row
                      label="Turn off automatic encryption"
                      danger
                      onClick={async () => {
                        if (!confirm('Turn off encryption? Data will be stored unscrambled again.')) return;
                        vault.forget();
                        await store.persistEverything();
                        toast.success('Encryption is off');
                      }}
                    />
                  ) : vaultMode === 'passphrase' ? (
                    <>
                      <Row
                        label="Change passphrase"
                        onClick={() => {
                          setVaultCurPass('');
                          setVaultNewPass('');
                          setVaultConfirmPass('');
                          setVaultModal('change');
                        }}
                      />
                      <Row
                        label="Turn off encryption"
                        danger
                        onClick={() => {
                          setVaultCurPass('');
                          setVaultModal('off');
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <Row
                        label="Turn on automatic encryption"
                        accent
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
                      />
                      <Row
                        label="Use a custom passphrase"
                        sub="Stronger · you type it to unlock"
                        onClick={() => {
                          setVaultNewPass('');
                          setVaultConfirmPass('');
                          setVaultModal('on');
                        }}
                      />
                    </>
                  )}
                </Section>
              )}

              <Section title="Display">
                <Row label="Hide numbers" sub="Mask balances everywhere in the app" right={<Toggle label="Hide numbers" checked={privacyBlur} onChange={() => onTogglePrivacy()} />} />
              </Section>
            </div>
          )}

          {/* SHARE VIEW-ONLY */}
          {settingsPage === 'share' && (
            <div className="space-y-6">
              <PageHeader title="Share view-only" subtitle="People with a link can see your entries, balances and subscriptions, but can't change anything." />

              <form onSubmit={handleCreateShare} className="space-y-3">
                <Section title="New link">
                  <div className="set-row">
                    <input
                      type="text"
                      maxLength={40}
                      placeholder="Their name (e.g. Sara)"
                      aria-label="Their name"
                      disabled={isReadOnly}
                      value={shareName}
                      onChange={(e) => setShareName(e.target.value)}
                      className="w-full bg-transparent text-[16px] outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </div>
                  <div className="set-row">
                    <input
                      type="text"
                      maxLength={140}
                      placeholder="Short note (optional)"
                      aria-label="Short note"
                      disabled={isReadOnly}
                      value={shareNote}
                      onChange={(e) => setShareNote(e.target.value)}
                      className="w-full bg-transparent text-[16px] outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </div>
                </Section>
                <PrimaryButton type="submit" icon={Plus} disabled={isReadOnly}>Create view-only link</PrimaryButton>

                {shareCreated && (
                  <div className="surface-card p-4 space-y-2.5" style={{ borderColor: 'var(--accent)' }}>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Link for {shareCreated.name}</div>
                    <input readOnly value={shareCreated.link} aria-label="View-only link" className="set-input set-input-wide" />
                    <PrimaryButton
                      icon={Copy}
                      onClick={() => {
                        navigator.clipboard?.writeText(shareCreated.link).catch(() => {});
                        toast.success('Link copied');
                      }}
                    >
                      Copy link
                    </PrimaryButton>
                  </div>
                )}
              </form>

              <Section title="People with a link">
                {shareBusy ? (
                  <Row label="Loading…" />
                ) : !viewersList || viewersList.length === 0 ? (
                  <Row label="Nobody yet" sub="Links you create show up here" />
                ) : (
                  viewersList.map((vw) => {
                    const link = viewLinkUrl(state.cfg, vw.token);
                    return (
                      <Row
                        key={vw.token}
                        label={vw.name}
                        sub={vw.note || null}
                        right={
                          <span className="flex gap-1.5 shrink-0">
                            <TextButton
                              onClick={() => {
                                navigator.clipboard?.writeText(link).catch(() => {});
                                toast.success('Copied');
                              }}
                            >
                              Copy
                            </TextButton>
                            {!isReadOnly && (
                              <TextButton
                                danger
                                onClick={async () => {
                                  if (!confirm(`Revoke ${vw.name}'s link?`)) return;
                                  await store.shareRevoke(vw.token);
                                  setViewersList(null);
                                  toast.success('Link revoked');
                                }}
                              >
                                Revoke
                              </TextButton>
                            )}
                          </span>
                        }
                      />
                    );
                  })
                )}
              </Section>
            </div>
          )}

          {/* EXPORT & IMPORT */}
          {settingsPage === 'data' && (
            <div className="space-y-6" data-testid="settings-data-page">
              <PageHeader title="Export & import" subtitle="JSON saves and restores a full v2 snapshot (entries, cards, statements, locks, EPP & templates). Excel and CSV handle monthly transaction rows." />

              <Section title="Schema & billing v2">
                <Row
                  icon={Sliders}
                  color="#2563EB"
                  label="Schema version"
                  value={`v${state.schemaVersion || 1}`}
                  sub={`Remote: v${state.remoteSchemaVersion || 1} · Script: ${scriptLabel}`}
                />
                {(state.schemaVersion || 1) < 2 && (
                  <Row
                    icon={CloudUpload}
                    color="#0EA5E9"
                    label="Upgrade to Billing v2 (Stage A)"
                    sub={isPreviewIsolatedEnv() && !isDemo ? 'Blocked in preview mode' : 'Creates BillingCards/Statements/Meta/Fees tabs safely with encrypted v1 backup'}
                    accent
                    disabled={isReadOnly || (isPreviewIsolatedEnv() && !isDemo)}
                    onClick={async () => {
                      try {
                        const preview = store.previewStageAMigration();
                        if (preview.cards.length > 0) {
                          setStageAModal(preview);
                          return;
                        }
                        await store.runStageAMigration();
                        toast.success('Upgraded to Billing v2');
                      } catch (e) {
                        toast.error(e.message || 'Migration failed');
                      }
                    }}
                    chevron={false}
                  />
                )}
              </Section>

              <Section
                title="Full JSON backup & restore"
                footer="Exports and restores entries, billing card rules, statements, locks, EPP plans, and recurring fee templates. An automatic safety copy is saved before every restore."
              >
                <Row
                  icon={Download}
                  color="#6366F1"
                  label="Export JSON backup (.json)"
                  sub="Full v2 snapshot including cards, statements & locks"
                  testId="export-json-backup"
                  onClick={async () => {
                    try {
                      const json = store.exportFullJsonSnapshot();
                      const res = await util.saveFile('Expense Log v2 Backup.json', new Blob([json], { type: 'application/json' }));
                      if (res !== 'cancelled') toast.success('JSON backup ready');
                    } catch (e) {
                      toast.error(e.message || 'Could not export JSON backup');
                    }
                  }}
                  chevron={false}
                />
                <Row
                  icon={Upload}
                  color="#0EA5E9"
                  label="Restore JSON backup (.json)"
                  sub="Preview diff & confirm before restoring"
                  testId="restore-json-backup"
                  disabled={isReadOnly}
                  onClick={() => {
                    if (isReadOnly) return;
                    setTimeout(() => jsonInputRef.current?.click(), 10);
                  }}
                  chevron={false}
                />
              </Section>

              <Section
                title="Spreadsheet export (not a full backup)"
                footer="Excel and CSV export transaction rows only — use Full JSON backup above to save or restore billing rules, statements, and locks."
              >
                <Row
                  icon={Download}
                  color="#22A06B"
                  label="Export Excel spreadsheet (.xlsx)"
                  sub="Monthly ledger rows for Excel — excludes billing cycles, locks & card rules"
                  testId="export-xlsx-spreadsheet"
                  onClick={handleExportXlsx}
                  chevron={false}
                />
                <Row
                  icon={Upload}
                  color="#64748B"
                  label="Import .xlsx"
                  sub="From an exported workbook"
                  disabled={isReadOnly}
                  onClick={() => {
                    if (isReadOnly) return;
                    setImportKind('xlsx');
                    setTimeout(() => fileInputRef.current?.click(), 10);
                  }}
                  chevron={false}
                />
              </Section>

              <Section title="CSV">
                <Row icon={Download} color="#0EA5E9" label="Export CSV" sub="Plain rows for any spreadsheet" onClick={handleExportCsv} chevron={false} />
                <Row
                  icon={Upload}
                  color="#64748B"
                  label="Import CSV"
                  sub="Date, description, amount, category…"
                  disabled={isReadOnly}
                  onClick={() => {
                    if (isReadOnly) return;
                    setImportKind('csv');
                    setTimeout(() => fileInputRef.current?.click(), 10);
                  }}
                  chevron={false}
                />
              </Section>

              {hasV1Backup && (
                <Section
                  title="Pre-migration v1 backup"
                  footer="Rolling back restores your local v1 snapshot. If your remote sheet is already v2, the app switches to read-only until updated."
                >
                  <Row
                    icon={Download}
                    color="#0EA5E9"
                    label="Export pre-migration v1 backup (.json)"
                    sub="Decrypt and download your pre-v2 snapshot"
                    onClick={async () => {
                      try {
                        const snap = await store.exportPreMigrationBackup();
                        if (!snap) {
                          toast.error('No pre-migration v1 backup found');
                          return;
                        }
                        const res = await util.saveFile('Expense Log v1 Pre-Migration Backup.json', new Blob([snap], { type: 'application/json' }));
                        if (res !== 'cancelled') toast.success('v1 backup exported');
                      } catch (e) {
                        toast.error(e.message || 'Could not export backup');
                      }
                    }}
                    chevron={false}
                  />
                  <Row
                    icon={RotateCcw}
                    color="#F43F5E"
                    danger
                    label="Roll back to v1 backup"
                    sub="Restore local v1 data (read-only if remote sheet is v2)"
                    onClick={async () => {
                      if (!confirm('Roll back to your pre-migration v1 backup? If your remote sheet is already v2, the app will enter read-only mode to protect remote data.')) return;
                      try {
                        await store.rollbackPreMigrationBackup();
                        toast.success('Rolled back to v1 backup');
                      } catch (e) {
                        toast.error(e.message || 'Rollback failed');
                      }
                    }}
                    chevron={false}
                  />
                </Section>
              )}

              {isDemo && (
                <Section title="Demo">
                  <Row
                    label="Simulate offline"
                    sub="Queue changes as if there were no connection"
                    right={
                      <Toggle
                        label="Simulate offline"
                        checked={demoOffline}
                        onChange={() => {
                          const next = !demoOffline;
                          setDemoOffline(next);
                          try { localStorage.setItem('el_demo_offline', next ? '1' : '0'); } catch { /* ignore */ }
                          if (!next) store.sync();
                          else toast.info('Offline simulation enabled');
                        }}
                      />
                    }
                  />
                </Section>
              )}
            </div>
          )}

          {/* RECENTLY DELETED */}
          {settingsPage === 'trash' && (
            <div className="space-y-4">
              <PageHeader
                title="Recently deleted"
                subtitle="Deleted entries stay here for 60 days."
                action={
                  !isReadOnly && trash.length > 0 && (
                    <TextButton
                      danger
                      onClick={() => {
                        if (confirm('Permanently clear recently deleted items?')) onEmptyTrash();
                      }}
                    >
                      Empty
                    </TextButton>
                  )
                }
              />
              {trash.length === 0 ? (
                <div className="surface-card px-6 py-8 text-center">
                  <div className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Nothing here</div>
                  <div className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>Deleted entries can be restored from here for 60 days.</div>
                </div>
              ) : (
                <Section>
                  {trash.map((item) => {
                    const daysLeft = item.deletedAt ? Math.max(0, 60 - Math.floor((Date.now() - item.deletedAt) / 86400000)) : null;
                    return (
                      <Row
                        key={item.trashId}
                        label={`${item.data?.description || item.data?.sub || item.data?.category || 'Entry'}`}
                        sub={`${formatAmt(item.data?.amount)} ${currency} · ${item.data?.date || ''}${daysLeft !== null ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ''}`}
                        right={
                          !isReadOnly && (
                            <TextButton onClick={() => onRestoreTrash(item.trashId)}>
                              <span className="inline-flex items-center gap-1"><RotateCcw size={12} /> Restore</span>
                            </TextButton>
                          )
                        }
                      />
                    );
                  })}
                </Section>
              )}
            </div>
          )}

          {/* ABOUT & UPDATES */}
          {settingsPage === 'about' && (
            <div className="space-y-6">
              <PageHeader title="About & updates" />

              <Section>
                <Row
                  icon={Smartphone}
                  color="#6366F1"
                  label="Credit Card Expenses"
                  sub={`App v${APP_VERSION}`}
                  right={
                    <TextButton
                      onClick={() => {
                        toast.info('Updating app…');
                        hardReload(() => vault.stashForReload());
                      }}
                    >
                      Update now
                    </TextButton>
                  }
                />
                {!isDemo && !isViewer && (
                  <Row
                    icon={CloudUpload}
                    color={scriptOutdated ? '#F59E0B' : '#10B981'}
                    label="Google Sheet script"
                    sub={
                      scriptVersion === undefined
                        ? 'Checking at next sync'
                        : state.scriptLoader
                          ? `v${scriptVersion} · updates automatically`
                          : !scriptVersion
                            ? 'Older script without self-update'
                            : scriptVersion >= SCRIPT_LATEST
                              ? `v${scriptVersion} · up to date`
                              : `v${scriptVersion} · v${SCRIPT_LATEST} available`
                    }
                    right={
                      scriptOutdated && !state.scriptLoader ? (
                        <TextButton disabled={updatingScript} onClick={handleUpdateScript}>
                          {updatingScript ? 'Updating…' : 'Update'}
                        </TextButton>
                      ) : null
                    }
                  />
                )}
                {scriptUpdateBlocked && scriptOutdated && !state.scriptLoader && (
                  <div className="set-row flex-col items-stretch gap-2.5 text-[12.5px] leading-relaxed" style={{ backgroundColor: 'rgba(245, 158, 11, 0.08)', color: 'var(--text-secondary)' }}>
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>Why this failed even with Apps Script API on</div>
                    <p>
                      Google’s default Sheet Cloud project blocks <code className="px-1 py-0.5 rounded bg-black/20">script.googleapis.com</code>. Replace your sheet’s script once with <b>Loader.gs</b> (<b>Extensions → Apps Script</b>, paste &amp; save, then <b>Deploy → Manage deployments → Edit ✏️ → New version → Deploy</b>). Your URL, saved key, and data stay untouched, and future updates happen automatically.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleCopyLoader}
                        className="flex-1 h-9 px-3 rounded-[10px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 bg-amber-500 text-slate-950"
                      >
                        {copiedLoader ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedLoader ? 'Copied Loader.gs' : 'Copy Loader.gs'}</span>
                      </button>
                      <a
                        href="setup.html#upgrade"
                        target="_blank"
                        rel="noopener"
                        className="h-9 px-3 rounded-[10px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)' }}
                      >
                        <ExternalLink size={14} />
                        <span>Full steps</span>
                      </a>
                    </div>
                  </div>
                )}
              </Section>

              <Section title="Sync" footer={state.error && (syncStatus === 'error' || syncStatus === 'retrying') ? state.error : null}>
                <Row label="Source" value={isDemo ? 'Demo (this device)' : hostLabel} />
                <Row
                  label="Last synced"
                  value={state.lastSync ? new Date(state.lastSync).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never'}
                />
                <Row label="Status" right={<span className="text-[14px] font-semibold" style={{ color: syncTone }}>{syncWord}</span>} />
                {state.queue?.length > 0 && <Row label="Waiting to upload" right={<span className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--warning)' }}>{state.queue.length}</span>} />}
                <Row
                  label={syncStatus === 'syncing' ? 'Syncing…' : isViewer ? 'Refresh' : 'Sync now'}
                  accent
                  icon={RefreshCw}
                  color="var(--accent)"
                  disabled={syncStatus === 'syncing'}
                  onClick={onSyncNow}
                  chevron={false}
                />
              </Section>

              <Section title="More">
                <Row label="Open classic app" onClick={switchToClassicUi} right={<ExternalLink size={16} style={{ color: 'var(--text-muted)' }} />} />
                <Row
                  label="Share the setup guide"
                  onClick={() => {
                    const url = 'https://cc-expenses.pages.dev/setup';
                    navigator.clipboard?.writeText(url).catch(() => {});
                    toast.success('Setup guide link copied');
                  }}
                  right={<Copy size={16} style={{ color: 'var(--text-muted)' }} />}
                />
                <Row
                  label="Set up bank SMS automation"
                  sub="One automation per card; set each card's last 4 digits in Wallets & cards"
                  onClick={() => window.open('https://cc-expenses.pages.dev/shortcuts', '_blank', 'noopener')}
                  right={<ExternalLink size={16} style={{ color: 'var(--text-muted)' }} />}
                />
              </Section>

              <Section>
                <Row
                  center
                  danger
                  label={
                    armedDisconnect
                      ? 'Tap again to confirm'
                      : isViewer
                        ? 'Leave view-only mode'
                        : isDemo
                          ? 'Exit demo'
                          : 'Disconnect this device'
                  }
                  onClick={() => {
                    if (!armedDisconnect) {
                      setArmedDisconnect(true);
                      return;
                    }
                    setArmedDisconnect(false);
                    onDisconnect();
                  }}
                />
                {armedDisconnect && <Row center label="Cancel" onClick={() => setArmedDisconnect(false)} />}
              </Section>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <AccountSheet
        sheet={accSheet}
        setSheet={setAccSheet}
        installmentsOn={installmentsOn}
        currency={currency}
        isMain={accSheet?.mode === 'edit' && allAccounts[0]?.name === accSheet.origName}
        archived={accSheet?.mode === 'edit' && !!allAccounts.find((a) => a.name === accSheet.origName)?.archived}
        onSave={saveAccountSheet}
        onSwitchToAddCard={
          isBillingV2 && accSheet?.mode === 'add'
            ? () => {
                setAccSheet(null);
                setCardEditor({ mode: 'add' });
              }
            : undefined
        }
        onArchive={() => {
          const acc = allAccounts.find((a) => a.name === accSheet.origName);
          if (!acc) return;
          store.updateAccount(acc.name, { archived: !acc.archived });
          toast.success(acc.archived ? `${acc.name} restored` : `${acc.name} archived`);
          setAccSheet(null);
        }}
        onDelete={() => {
          const name = accSheet.origName;
          setAccSheet(null);
          setDeleteAccState({ name, mode: 'keep', to: allAccounts.find((a) => a.name !== name)?.name || '' });
        }}
      />

      {billingCtx && (
        <>
          <UnifiedCardEditorSheet
            open={Boolean(cardEditor)}
            mode={cardEditor?.mode || 'edit'}
            cardId={cardEditor?.cardId || null}
            accountName={cardEditor?.accountName || ''}
            billingCtx={billingCtx}
            allAccounts={allAccounts}
            currency={currency}
            privacyBlur={privacyBlur}
            isReadOnly={isReadOnly}
            onClose={() => setCardEditor(null)}
            onOpenSeed={(cid) => setSeedSheet({ cardId: cid })}
            onRequestDeleteAccount={(name) =>
              setDeleteAccState({ name, mode: 'keep', to: allAccounts.find((a) => a.name !== name)?.name || '' })
            }
            onSwitchToAddCash={() => {
              setCardEditor(null);
              openAddCashSheet();
            }}
          />
          <SeedStatementSheet
            open={Boolean(seedSheet)}
            initialCardId={seedSheet?.cardId || billingCtx.cards?.[0]?.id || ''}
            billingCtx={billingCtx}
            currency={currency}
            privacyBlur={privacyBlur}
            isReadOnly={isReadOnly}
            onClose={() => setSeedSheet(null)}
          />
        </>
      )}

      <StageAConfirmModal
        open={Boolean(stageAModal)}
        preview={stageAModal}
        busy={stageABusy}
        onCancel={() => { if (!stageABusy) setStageAModal(null); }}
        onConfirm={async (cardOverrides) => {
          setStageABusy(true);
          try {
            await store.runStageAMigration({ cardOverrides });
            setStageAModal(null);
            toast.success('Upgraded to Billing v2');
          } catch (e) {
            toast.error(e.message || 'Migration failed');
          } finally {
            setStageABusy(false);
          }
        }}
      />


      {/* Modals portaled to document.body so scroll masks & transitions never clip them */}
      {typeof document !== 'undefined' &&
        createPortal(
          <>
      {/* Import Preview Modal */}
      <AnimatePresence>
        {importPreview && (
          <div className="tt-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
              className="tt-modal-sheet tt-modal-sheet--compact w-full max-w-[380px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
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
          <div className="tt-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div
              className="tt-modal-sheet tt-modal-sheet--compact w-full max-w-[360px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)' }}
            >
              <h3 className="font-display text-[16px] font-bold">Delete &ldquo;{deleteAccState.name}&rdquo;?</h3>
              <p className="text-[12.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                {deleteAccState.mode === 'keep' ? 'Its entries and subscriptions move to the account you pick. Nothing else changes.' : 'Every entry on this account is deleted too. Deleted entries can be restored from Recently deleted.'}
              </p>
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
                isRedesign ? (
                  <RedesignSelect
                    value={deleteAccState.to}
                    onChange={(e) => setDeleteAccState((s) => ({ ...s, to: e.target.value }))}
                    ariaLabel="Move entries to account"
                    options={allAccounts
                      .filter((a) => a.name !== deleteAccState.name)
                      .map((a) => ({ value: a.name, label: `Move to ${a.name}` }))}
                  />
                ) : (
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
                )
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
                    const runDelete = () => {
                      store.deleteAccount(deleteAccState.name, deleteAccState.to, dropIds);
                      if (settingsPage === `card:${deleteAccState.name}`) setSettingsPage('wallets');
                      setDeleteAccState(null);
                      toast.success('Account removed');
                    };
                    if (billingCtx?.runWithLockGuard) {
                      billingCtx.runWithLockGuard(runDelete, 'delete this account');
                    } else {
                      runDelete();
                    }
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
          <div className="tt-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <form
              onSubmit={handlePinSubmit}
              className="tt-modal-sheet tt-modal-sheet--compact w-full max-w-[340px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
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
          <div className="tt-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <form
              onSubmit={handleVaultSubmit}
              className="tt-modal-sheet tt-modal-sheet--compact w-full max-w-[350px] rounded-[24px] border p-4 space-y-3 shadow-2xl"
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

        {jsonRestorePreview && (
          <motion.div
            key="json-restore-modal"
            className="tt-modal-overlay fixed inset-0 z-[70] flex items-end sm:items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <button
              type="button"
              aria-label="Close"
              className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
              onClick={() => !jsonRestoreBusy && setJsonRestorePreview(null)}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Restore JSON backup"
              data-testid="json-restore-modal"
              className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[460px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 40 }}
            >
              <div className="tt-modal-header bl-fixed-sheet-head pt-2.5 pb-2.5 px-4 border-b flex items-center justify-between gap-3" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                    Restore JSON backup
                  </h3>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    {jsonRestorePreview.exportedAt ? new Date(jsonRestorePreview.exportedAt).toLocaleString() : 'Snapshot'} · Schema v{jsonRestorePreview.backupSchemaVersion}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  disabled={jsonRestoreBusy}
                  onClick={() => setJsonRestorePreview(null)}
                  className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="tt-modal-body bl-fixed-sheet-body px-4 py-3 space-y-3 scroll-fade-y scroll-fade-compact text-[12px]">
                {jsonRestorePreview.dateRange?.earliest && (
                  <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    Date span: <b>{jsonRestorePreview.dateRange.earliest}</b> – <b>{jsonRestorePreview.dateRange.latest}</b>
                  </div>
                )}

                <div className="bl-card p-3 space-y-1.5" data-testid="json-restore-diff">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Entries</span>
                    <b className="bl-num">
                      {jsonRestorePreview.counts.entriesBefore} → {jsonRestorePreview.counts.entriesAfter}
                      <span className="ml-1.5 font-semibold" style={{ color: 'var(--text-muted)' }}>
                        (+{jsonRestorePreview.counts.entriesAdded} / ~{jsonRestorePreview.counts.entriesChanged} / −{jsonRestorePreview.counts.entriesRemoved})
                      </span>
                    </b>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Accounts &amp; cards</span>
                    <b className="bl-num">
                      {jsonRestorePreview.counts.accountsBefore} ({jsonRestorePreview.counts.cardsBefore}) → {jsonRestorePreview.counts.accountsAfter} ({jsonRestorePreview.counts.cardsAfter})
                    </b>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Statements</span>
                    <b className="bl-num">
                      {jsonRestorePreview.counts.statementsBefore} → {jsonRestorePreview.counts.statementsAfter}
                    </b>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Subscriptions</span>
                    <b className="bl-num">
                      {jsonRestorePreview.counts.subsBefore} → {jsonRestorePreview.counts.subsAfter}
                    </b>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Installment plans</span>
                    <b className="bl-num">
                      {jsonRestorePreview.counts.plansBefore} → {jsonRestorePreview.counts.plansAfter}
                    </b>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Fee templates</span>
                    <b className="bl-num">
                      {jsonRestorePreview.counts.feeTemplatesBefore} → {jsonRestorePreview.counts.feeTemplatesAfter}
                    </b>
                  </div>
                </div>

                {jsonRestorePreview.warnings?.length > 0 && (
                  <div
                    className="rounded-xl p-3 border space-y-1 text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--bl-warn-soft)',
                      borderColor: 'color-mix(in srgb, var(--bl-warn) 40%, transparent)',
                      color: 'var(--bl-text)',
                    }}
                  >
                    {jsonRestorePreview.warnings.map((w, i) => (
                      <div key={i} className="flex items-start gap-1.5">
                        <AlertTriangle size={13} className="shrink-0 mt-0.5" style={{ color: 'var(--bl-warn)' }} />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                <label className="flex items-start gap-2 text-[11.5px] cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={jsonRestoreConfirmed}
                    onChange={(e) => setJsonRestoreConfirmed(e.target.checked)}
                    data-testid="json-restore-confirm-checkbox"
                    className="mt-0.5"
                  />
                  <span>Replace current data with this backup (an automatic local safety backup will be saved first).</span>
                </label>
              </div>

              <div className="tt-modal-footer bl-fixed-sheet-foot px-4 pt-2.5 border-t flex gap-2" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
                <button
                  type="button"
                  disabled={jsonRestoreBusy}
                  onClick={() => setJsonRestorePreview(null)}
                  className="flex-1 h-11 rounded-xl text-[13.5px] font-semibold border"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!jsonRestoreConfirmed || jsonRestoreBusy || isReadOnly}
                  data-testid="btn-confirm-json-restore"
                  onClick={async () => {
                    if (!jsonRestorePreview || !jsonRestoreConfirmed) return;
                    setJsonRestoreBusy(true);
                    try {
                      await store.applyJsonSnapshotRestore(jsonRestorePreview.parsed, { confirmed: true });
                      setJsonRestorePreview(null);
                      setJsonRestoreConfirmed(false);
                      toast.success('JSON backup restored');
                    } catch (err) {
                      toast.error(err?.message || 'Restore failed');
                    } finally {
                      setJsonRestoreBusy(false);
                    }
                  }}
                  className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                  style={{ backgroundColor: 'var(--bl-accent, var(--accent))', color: 'var(--bl-accent-fg, var(--accent-fg))' }}
                >
                  <CheckCircle2 size={15} />
                  <span>{jsonRestoreBusy ? 'Restoring…' : 'Restore backup'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
          </>,
          document.body
        )}
    </div>
  );
}
