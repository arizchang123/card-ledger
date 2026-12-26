import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CreditCard,
  Database,
  Pencil,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Frame, FrameHeader, FramePanel } from '@/components/ui/frame';
import { toastManager } from '@/components/ui/toast';
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type {
  Card,
  Credit,
  CreditStatusItem,
  LedgerSnapshot,
  PresentationPrefs,
  QueueFilters,
  SyncConfig,
  ThemeMode,
  UsageLog,
} from './types';
import { buildDemoSnapshot } from './data/demoData';
import { CARD_CATALOG, computePortfolioCatalogDiffs } from './lib/catalog';
import {
  computeSummary,
  evaluateCredits,
  formatCurrency,
  groupAndSortCredits,
  roundCents,
  todayIsoDate,
} from './lib/periods';
import {
  extractPairingFromHash,
  hasPairingHash,
  remoteDeleteUsage,
  remoteLogUsage,
  remoteUpsertCard,
  remoteUpsertCardBundle,
  remoteUpsertCredit,
  syncFromSheet,
} from './lib/api';
import {
  clearDemoSnapshot,
  clearLiveSnapshot,
  loadCachedSnapshot,
  loadPrefs,
  loadSyncConfig,
  saveCachedSnapshot,
  savePrefs,
  saveSyncConfig,
} from './lib/storage';
import { AppSidebar, type SidebarCardSummary } from './components/AppSidebar';
import { Header } from './components/Header';
import { SummaryStrip } from './components/SummaryStrip';
import { ControlBar } from './components/ControlBar';
import { CreditRow } from './components/CreditRow';
import { CreditDrawer } from './components/CreditDrawer';
import { CardDrawer, type CardDrawerTab } from './components/CardDrawer';
import { SettingsDrawer, type SettingsDrawerTab } from './components/SettingsDrawer';
import { PairingConfirmModal } from './components/PairingConfirmModal';

const THEME_ORDER: ThemeMode[] = ['system', 'light', 'dark'];

function generateLogId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `log_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const [prefs, setPrefs] = useState<PresentationPrefs>(() => loadPrefs());
  const [filters, setFilters] = useState<QueueFilters>({
    search: '',
    cardId: 'all',
    frequency: 'all',
  });
  const [simulatedDate, setSimulatedDate] = useState<string | null>(null);
  const referenceDate = simulatedDate ?? todayIsoDate();

  const [initialPairingResult] = useState<{
    pending: { endpointUrl: string; secret: string } | null;
    rejected: boolean;
  }>(() => {
    const hash = window.location.hash;
    if (!hasPairingHash(hash)) {
      return { pending: null, rejected: false };
    }
    const parsed = extractPairingFromHash(hash);
    // Immediately strip #pair= from the address bar so credentials never linger in browser history.
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    return { pending: parsed, rejected: parsed === null };
  });

  const [pendingPairing, setPendingPairing] = useState<{
    endpointUrl: string;
    secret: string;
  } | null>(initialPairingResult.pending);

  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(() => loadSyncConfig());
  const [snapshot, setSnapshot] = useState<LedgerSnapshot>(() => {
    const cfg = loadSyncConfig();
    if (cfg) {
      return loadCachedSnapshot('live') ?? buildDemoSnapshot();
    }
    return loadCachedSnapshot('demo') ?? buildDemoSnapshot();
  });

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [drawerState, setDrawerState] = useState<{
    open: boolean;
    creditId: string | null;
    initialTab: 'log' | 'edit';
  }>({ open: false, creditId: null, initialTab: 'log' });
  const [cardDrawerState, setCardDrawerState] = useState<{
    open: boolean;
    initialView: CardDrawerTab;
    editCardId: string | null;
  }>({ open: false, initialView: 'wallet', editCardId: null });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [settingsDrawerState, setSettingsDrawerState] = useState<{
    open: boolean;
    initialTab: SettingsDrawerTab;
  }>({ open: false, initialTab: 'general' });
  const [dismissedUpdatesBanner, setDismissedUpdatesBanner] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const deleteLogRef = useRef<(logId: string) => Promise<void>>(async () => {});

  const showToast = useCallback(
    (
      message: string,
      options?: {
        type?: 'success' | 'error' | 'info' | 'warning';
        undoLogId?: string;
      },
    ) => {
      const undoLogId = options?.undoLogId;
      toastManager.add({
        title: message,
        type: options?.type,
        timeout: undoLogId ? 5200 : 3800,
        actionProps: undoLogId
          ? {
              children: 'Undo',
              onClick: () => {
                void deleteLogRef.current(undoLogId);
              },
            }
          : undefined,
      });
    },
    [],
  );

  // Apply light/dark theme cleanly to both class (.dark for Tailwind/coss) and data-theme.
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const isDark =
        prefs.theme === 'system'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : prefs.theme === 'dark';
      root.classList.toggle('dark', isDark);
      root.dataset.theme = isDark ? 'dark' : 'light';
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs.theme]);

  const updatePrefs = useCallback((patch: Partial<PresentationPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setPrefs((prev) => {
      const next = { ...prev, sidebarCollapsed: !prev.sidebarCollapsed };
      savePrefs(next);
      return next;
    });
  }, []);

  const openSettings = useCallback((initialTab: SettingsDrawerTab = 'general') => {
    setSettingsDrawerState({ open: true, initialTab });
  }, []);

  const updateFilters = useCallback((patch: Partial<QueueFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const persistSnapshot = useCallback((next: LedgerSnapshot, isLive: boolean) => {
    setSnapshot(next);
    saveCachedSnapshot(isLive ? 'live' : 'demo', next);
  }, []);

  const performSync = useCallback(
    async (cfg: SyncConfig, silent = false) => {
      setIsSyncing(true);
      setSyncError(null);
      try {
        const remote = await syncFromSheet(cfg);
        const updatedCfg: SyncConfig = {
          ...cfg,
          sheetTitle: remote.sheetTitle || cfg.sheetTitle,
          lastSyncedAt: remote.updatedAt,
        };
        setSyncConfig(updatedCfg);
        saveSyncConfig(updatedCfg);
        persistSnapshot(remote, true);
        if (!silent) {
          showToast(`Synced ${remote.credits.length} credits from ${updatedCfg.sheetTitle || 'Sheet'}`, {
            type: 'success',
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setSyncError(msg);
        if (!silent) showToast(`Sync failed: ${msg}`, { type: 'error' });
      } finally {
        setIsSyncing(false);
      }
    },
    [persistSnapshot, showToast],
  );

  // Auto-sync once on mount if a Google Sheet connection is configured.
  useEffect(() => {
    const initial = loadSyncConfig();
    if (!initial) return;
    let active = true;
    const isFreshPair = !initial.lastSyncedAt;

    syncFromSheet(initial)
      .then((remote) => {
        if (!active) return;
        const updatedCfg: SyncConfig = {
          ...initial,
          sheetTitle: remote.sheetTitle || initial.sheetTitle,
          lastSyncedAt: remote.updatedAt,
        };
        setSyncConfig(updatedCfg);
        saveSyncConfig(updatedCfg);
        persistSnapshot(remote, true);
        if (isFreshPair) {
          showToast(
            `Paired & synced ${remote.credits.length} credits from ${updatedCfg.sheetTitle || 'Sheet'}`,
            { type: 'success' },
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        setSyncError(msg);
      });

    return () => {
      active = false;
    };
  }, [persistSnapshot, showToast]);

  // Notify once if an invalid/untrusted #pair= hash was stripped on load.
  useEffect(() => {
    if (!initialPairingResult.rejected) return;
    showToast(
      'Ignored invalid pairing link — endpoint must be https://script.google.com/macros/s/.../exec.',
      { type: 'error' },
    );
  }, [initialPairingResult.rejected, showToast]);

  // Desktop keyboard shortcuts: "/" focuses search, "r" syncs, "⌘B" toggles side panel.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (inInput) return;
      if (
        drawerState.open ||
        cardDrawerState.open ||
        settingsDrawerState.open ||
        mobileSidebarOpen ||
        Boolean(pendingPairing)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebarCollapsed();
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'r' && !e.metaKey && !e.ctrlKey && syncConfig && !isSyncing) {
        e.preventDefault();
        void performSync(syncConfig, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    drawerState.open,
    cardDrawerState.open,
    settingsDrawerState.open,
    mobileSidebarOpen,
    pendingPairing,
    syncConfig,
    isSyncing,
    performSync,
    toggleSidebarCollapsed,
  ]);

  // Evaluate credits & derive summary + groups.
  const { items, summary } = useMemo(
    () =>
      evaluateCredits(
        snapshot.cards,
        snapshot.credits,
        snapshot.usageLogs,
        referenceDate,
        prefs.urgentDaysThreshold,
      ),
    [snapshot, referenceDate, prefs.urgentDaysThreshold],
  );

  const activeCards = useMemo(
    () => snapshot.cards.filter((c) => c.status === 'active'),
    [snapshot.cards],
  );

  const selectedCard = useMemo(
    () =>
      filters.cardId !== 'all'
        ? activeCards.find((c) => c.card_id === filters.cardId) ?? null
        : null,
    [activeCards, filters.cardId],
  );

  const effectiveFilters = useMemo<QueueFilters>(
    () => (filters.cardId !== 'all' && !selectedCard ? { ...filters, cardId: 'all' } : filters),
    [filters, selectedCard],
  );

  const scopedItems = useMemo(
    () => (selectedCard ? items.filter((i) => i.card.card_id === selectedCard.card_id) : items),
    [items, selectedCard],
  );

  const scopedSummary = useMemo(
    () => (selectedCard ? computeSummary([selectedCard], scopedItems) : summary),
    [selectedCard, scopedItems, summary],
  );

  const visibilityCounts = useMemo(() => {
    let autopilot = 0;
    let completed = 0;
    let ignored = 0;
    for (const i of scopedItems) {
      if (i.bucket === 'autopilot') autopilot += 1;
      else if (i.bucket === 'completed') completed += 1;
      else if (i.bucket === 'ignored') ignored += 1;
    }
    return { autopilot, completed, ignored };
  }, [scopedItems]);

  const groups = useMemo(
    () => groupAndSortCredits(items, prefs, effectiveFilters),
    [items, prefs, effectiveFilters],
  );

  const activeDrawerItem = useMemo(
    () =>
      drawerState.creditId
        ? items.find((i) => i.credit.credit_id === drawerState.creditId) ?? null
        : null,
    [items, drawerState.creditId],
  );

  // Optimistic log creation (works identically in Demo Mode & Live Sheets Mode).
  const handleLogUsage = useCallback(
    async (args: {
      creditId: string;
      periodKey: string;
      amountUsed: number;
      usedDate: string;
      note: string;
      personalValuePct: number;
    }) => {
      const log: UsageLog = {
        log_id: generateLogId(),
        credit_id: args.creditId,
        used_date: args.usedDate,
        period_key: args.periodKey,
        amount_used: roundCents(args.amountUsed),
        personal_value: roundCents((args.amountUsed * args.personalValuePct) / 100),
        note: args.note || undefined,
        created_at: new Date().toISOString(),
      };

      const prevSnapshot = snapshot;
      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        usageLogs: [log, ...snapshot.usageLogs],
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));

      const creditName =
        snapshot.credits.find((c) => c.credit_id === args.creditId)?.name ?? 'credit';
      showToast(`Logged ${formatCurrency(log.amount_used)} for ${creditName}`, {
        type: 'success',
        undoLogId: log.log_id,
      });

      if (syncConfig) {
        try {
          await remoteLogUsage(syncConfig, log);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not save to Sheet: ${msg}`, { type: 'error' });
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleQuickUse = useCallback(
    (item: CreditStatusItem) => {
      if (item.remainingAmount <= 0) return;
      void handleLogUsage({
        creditId: item.credit.credit_id,
        periodKey: item.period.key,
        amountUsed: item.remainingAmount,
        usedDate: referenceDate,
        note: '',
        personalValuePct: item.credit.personal_value_pct,
      });
    },
    [handleLogUsage, referenceDate],
  );

  const handleDeleteLog = useCallback(
    async (logId: string) => {
      const prevSnapshot = snapshot;
      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        usageLogs: snapshot.usageLogs.filter((l) => l.log_id !== logId),
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));
      showToast('Removed usage entry', { type: 'info' });

      if (syncConfig) {
        try {
          await remoteDeleteUsage(syncConfig, logId);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not delete in Sheet: ${msg}`, { type: 'error' });
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  useEffect(() => {
    deleteLogRef.current = handleDeleteLog;
  }, [handleDeleteLog]);

  const handleSaveCredit = useCallback(
    async (credit: Credit) => {
      const prevSnapshot = snapshot;
      const nextCredits = snapshot.credits.map((c) =>
        c.credit_id === credit.credit_id ? credit : c,
      );

      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        credits: nextCredits,
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));
      showToast(`Updated ${credit.name}`, { type: 'success' });

      if (syncConfig) {
        try {
          await remoteUpsertCredit(syncConfig, credit);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not update Sheet: ${msg}`, { type: 'error' });
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleSaveCard = useCallback(
    async (card: Card, isNew: boolean) => {
      const prevSnapshot = snapshot;
      const nextCards = isNew
        ? [...snapshot.cards, card]
        : snapshot.cards.map((c) => (c.card_id === card.card_id ? card : c));

      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        cards: nextCards,
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));
      showToast(isNew ? `Added ${card.short_name}` : `Updated ${card.short_name}`, {
        type: 'success',
      });

      if (syncConfig) {
        try {
          await remoteUpsertCard(syncConfig, card);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not update Sheet: ${msg}`, { type: 'error' });
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleAddCardWithCredits = useCallback(
    async (card: Card, newCredits: Credit[]) => {
      const prevSnapshot = snapshot;
      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        cards: [...snapshot.cards, card],
        credits: [...snapshot.credits, ...newCredits],
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));
      showToast(
        newCredits.length > 0
          ? `Added ${card.short_name} + ${newCredits.length} ${newCredits.length === 1 ? 'credit' : 'credits'}`
          : `Added ${card.short_name}`,
        { type: 'success' },
      );

      if (syncConfig) {
        try {
          await remoteUpsertCardBundle(syncConfig, card, newCredits);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not save card to Sheet: ${msg}`, { type: 'error' });
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleApplyCatalogDiff = useCallback(
    async (cardUpdate: Card | null, creditUpdates: Credit[], cardLabel: string) => {
      if (!cardUpdate && creditUpdates.length === 0) return;

      const prevSnapshot = snapshot;
      const nextCards = cardUpdate
        ? snapshot.cards.map((c) => (c.card_id === cardUpdate.card_id ? cardUpdate : c))
        : snapshot.cards;

      const updatesById = new Map(creditUpdates.map((cr) => [cr.credit_id, cr]));
      const seenExisting = new Set<string>();
      const nextCredits: Credit[] = snapshot.credits.map((existing) => {
        const replacement = updatesById.get(existing.credit_id);
        if (replacement) {
          seenExisting.add(existing.credit_id);
          return replacement;
        }
        return existing;
      });
      for (const cr of creditUpdates) {
        if (!seenExisting.has(cr.credit_id)) {
          nextCredits.push(cr);
        }
      }

      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        cards: nextCards,
        credits: nextCredits,
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));
      const changeCount = (cardUpdate ? 1 : 0) + creditUpdates.length;
      showToast(
        `Applied ${changeCount} catalog ${changeCount === 1 ? 'update' : 'updates'} to ${cardLabel}`,
        { type: 'success' },
      );

      if (syncConfig) {
        try {
          await remoteUpsertCardBundle(syncConfig, cardUpdate, creditUpdates);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not apply updates to Sheet: ${msg}`, { type: 'error' });
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleConnectSheet = useCallback(
    async (cfg: SyncConfig) => {
      if (syncConfig && syncConfig.endpointUrl !== cfg.endpointUrl) {
        clearLiveSnapshot();
      }
      setSyncConfig(cfg);
      saveSyncConfig(cfg);
      await performSync(cfg, false);
    },
    [performSync, syncConfig],
  );

  const handleConfirmPairing = useCallback(
    async (cfg: SyncConfig) => {
      await handleConnectSheet(cfg);
      setPendingPairing(null);
    },
    [handleConnectSheet],
  );

  const handleDisconnectSheet = useCallback(() => {
    setSyncConfig(null);
    saveSyncConfig(null);
    setSyncError(null);
    const demo = loadCachedSnapshot('demo') ?? buildDemoSnapshot();
    setSnapshot(demo);
    showToast('Disconnected Google Sheet — back in Demo Mode', { type: 'info' });
  }, [showToast]);

  const handleResetDemo = useCallback(() => {
    clearDemoSnapshot();
    const fresh = buildDemoSnapshot(referenceDate);
    persistSnapshot(fresh, false);
    showToast('Reset demo portfolio', { type: 'info' });
  }, [persistSnapshot, referenceDate, showToast]);

  const visibleCreditCount = useMemo(
    () => groups.reduce((acc, group) => acc + group.items.length, 0),
    [groups],
  );

  const allGroupsCollapsed = useMemo(
    () => groups.length > 0 && groups.every((group) => Boolean(collapsedGroups[group.id])),
    [groups, collapsedGroups],
  );

  const setGroupOpen = useCallback((groupId: string, open: boolean) => {
    setCollapsedGroups((prev) => {
      if (open) {
        if (!prev[groupId]) return prev;
        const next = { ...prev };
        delete next[groupId];
        return next;
      }
      if (prev[groupId]) return prev;
      return { ...prev, [groupId]: true };
    });
  }, []);

  const handleToggleAllGroups = useCallback(() => {
    if (groups.length === 0) return;
    setCollapsedGroups((prev) => {
      const shouldExpand = groups.every((group) => Boolean(prev[group.id]));
      const next = { ...prev };
      for (const group of groups) {
        if (shouldExpand) {
          delete next[group.id];
        } else {
          next[group.id] = true;
        }
      }
      return next;
    });
  }, [groups]);

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(prefs.theme);
    updatePrefs({ theme: THEME_ORDER[(idx + 1) % THEME_ORDER.length] });
  };

  const sidebarCards = useMemo<SidebarCardSummary[]>(() => {
    const countsByCard = new Map<
      string,
      { actionableCount: number; urgentCount: number; remainingAmount: number }
    >();
    for (const item of items) {
      if (item.bucket === 'ignored' || item.bucket === 'completed' || item.bucket === 'autopilot') {
        continue;
      }
      const prev = countsByCard.get(item.card.card_id) ?? {
        actionableCount: 0,
        urgentCount: 0,
        remainingAmount: 0,
      };
      prev.actionableCount += 1;
      if (item.bucket === 'urgent') prev.urgentCount += 1;
      prev.remainingAmount = roundCents(
        prev.remainingAmount +
          (prefs.valueMode === 'personal' ? item.personalRemaining : item.remainingAmount),
      );
      countsByCard.set(item.card.card_id, prev);
    }

    return activeCards.map((card) => {
      const stats = countsByCard.get(card.card_id) ?? {
        actionableCount: 0,
        urgentCount: 0,
        remainingAmount: 0,
      };
      return { card, ...stats };
    });
  }, [activeCards, items, prefs.valueMode]);

  const selectedCardSummary = useMemo(
    () =>
      selectedCard
        ? sidebarCards.find((entry) => entry.card.card_id === selectedCard.card_id) ?? null
        : null,
    [selectedCard, sidebarCards],
  );

  const catalogDiffs = useMemo(
    () => computePortfolioCatalogDiffs(snapshot.cards, snapshot.credits, referenceDate),
    [snapshot.cards, snapshot.credits, referenceDate],
  );

  const hasActiveFilters =
    Boolean(effectiveFilters.search.trim()) ||
    effectiveFilters.cardId !== 'all' ||
    effectiveFilters.frequency !== 'all';

  return (
    <div className="isolate relative flex min-h-dvh bg-canvas">
      <AppSidebar
        collapsed={prefs.sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onToggleCollapsed={toggleSidebarCollapsed}
        onMobileOpenChange={setMobileSidebarOpen}
        cards={sidebarCards}
        totalActionableCount={summary.actionableCount}
        activeCardId={selectedCard ? selectedCard.card_id : 'all'}
        onSelectCard={(cardId) => updateFilters({ cardId })}
        activeCardCount={activeCards.length}
        catalogUpdateCount={catalogDiffs.length}
        onOpenCards={() =>
          setCardDrawerState({
            open: true,
            initialView: catalogDiffs.length > 0 ? 'updates' : 'wallet',
            editCardId: null,
          })
        }
        syncConfig={syncConfig}
        isSyncing={isSyncing}
        syncError={syncError}
        onSyncNow={() => {
          if (syncConfig) void performSync(syncConfig, false);
        }}
        theme={prefs.theme}
        onSelectTheme={(theme) => updatePrefs({ theme })}
        onCycleTheme={cycleTheme}
        isSimulatingDate={Boolean(simulatedDate)}
        onOpenSettings={openSettings}
      />

      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom,0px))]">
        <Header
          syncError={syncError}
          catalogUpdateCount={catalogDiffs.length}
          activeCard={selectedCard}
          isSimulatingDate={Boolean(simulatedDate)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onClearCardFilter={() => updateFilters({ cardId: 'all' })}
          onOpenGeneralSettings={() => openSettings('general')}
        />

        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 pt-5 sm:px-6 lg:px-8 lg:pt-6">
          {selectedCard ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b pb-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="size-3 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                  style={{ backgroundColor: selectedCard.accent || 'var(--muted-foreground)' }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h1 className="truncate font-heading text-base font-semibold tracking-[-0.02em] text-foreground sm:text-lg">
                    {selectedCard.name}
                  </h1>
                  <p className="truncate text-xs text-muted-foreground tabular-nums">
                    {selectedCard.issuer} · {formatCurrency(selectedCard.annual_fee)} AF
                    {selectedCardSummary && selectedCardSummary.actionableCount > 0
                      ? ` · ${formatCurrency(selectedCardSummary.remainingAmount)} left`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setCardDrawerState({
                      open: true,
                      initialView: 'edit',
                      editCardId: selectedCard.card_id,
                    })
                  }
                >
                  <Pencil className="size-3.5" />
                  <span>Edit Card</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => updateFilters({ cardId: 'all' })}
                >
                  <X className="size-3.5" />
                  <span>All Cards</span>
                </Button>
              </div>
            </div>
          ) : (
            <h1 className="sr-only">Card Ledger</h1>
          )}

          {simulatedDate && (
            <Alert variant="info" role="status" className="items-center">
              <Calendar />
              <AlertDescription className="text-xs leading-relaxed sm:text-[13px]">
                <p className="m-0">
                  <strong className="font-medium text-foreground">Previewing ledger</strong> as of{' '}
                  <span className="font-mono text-foreground">{simulatedDate}</span> — cycles and
                  expirations reflect this date.
                </p>
              </AlertDescription>
              <AlertAction>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openSettings('general')}
                >
                  Change
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSimulatedDate(null)}
                >
                  Reset to today
                </Button>
              </AlertAction>
            </Alert>
          )}

          {syncError && (
            <Alert variant="error" className="items-center">
              <AlertCircle />
              <AlertDescription className="text-foreground">
                <p className="m-0">{syncError}</p>
              </AlertDescription>
              {syncConfig && (
                <AlertAction>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void performSync(syncConfig, false)}
                  >
                    Retry
                  </Button>
                </AlertAction>
              )}
            </Alert>
          )}

          {!syncConfig && (
            <Alert className="items-center bg-background shadow-xs/5">
              <Database className="text-warning" />
              <AlertDescription className="text-xs leading-relaxed sm:text-[13px]">
                <p className="m-0">
                  <strong className="font-medium text-foreground">Demo Portfolio</strong> — try
                  checking off credits, adding cards from the{' '}
                  <strong className="font-medium text-foreground">Manage Cards</strong> catalog, or
                  clicking <strong className="font-medium text-foreground">Uber Cash</strong> to
                  inspect the{' '}
                  <span className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    12=35
                  </span>{' '}
                  December override.
                </p>
              </AlertDescription>
              <AlertAction>
                <Button size="sm" onClick={() => openSettings('sync')}>
                  Connect Sheet
                </Button>
              </AlertAction>
            </Alert>
          )}

          {catalogDiffs.length > 0 && !dismissedUpdatesBanner && (
            <Alert variant="warning" role="status" className="items-center">
              <Sparkles />
              <AlertDescription className="text-xs leading-relaxed sm:text-[13px]">
                <p className="m-0">
                  <strong className="font-medium text-foreground">
                    Catalog updates available for {catalogDiffs.length}{' '}
                    {catalogDiffs.length === 1 ? 'card' : 'cards'}
                  </strong>{' '}
                  ({catalogDiffs.map((d) => d.card.short_name).join(', ')}) — verified{' '}
                  <span className="font-mono text-foreground">{CARD_CATALOG.lastAudited}</span>.
                </p>
              </AlertDescription>
              <AlertAction>
                <Button
                  id="btn-review-catalog-updates"
                  size="sm"
                  onClick={() =>
                    setCardDrawerState({ open: true, initialView: 'updates', editCardId: null })
                  }
                >
                  Review Updates
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => setDismissedUpdatesBanner(true)}
                  aria-label="Dismiss catalog updates banner"
                >
                  <X className="size-3.5" />
                </Button>
              </AlertAction>
            </Alert>
          )}

          <SummaryStrip
            summary={scopedSummary}
            valueMode={prefs.valueMode}
            urgentDaysThreshold={prefs.urgentDaysThreshold}
            selectedCard={selectedCard}
          />

          <ControlBar
            cards={snapshot.cards}
            prefs={prefs}
            filters={effectiveFilters}
            counts={visibilityCounts}
            searchInputRef={searchInputRef}
            onUpdatePrefs={updatePrefs}
            onUpdateFilters={updateFilters}
          />

        <section className="flex flex-col gap-3" aria-label="Credits action queue">
          {groups.length === 0 ? (
            <Frame>
              <FramePanel className="p-0">
                <Empty className="py-14">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <CreditCard />
                    </EmptyMedia>
                    <EmptyTitle className="text-base font-semibold">
                      {snapshot.cards.length === 0
                        ? 'No cards added yet'
                        : snapshot.credits.length === 0
                          ? 'No credits tracked yet'
                          : 'No credits match these filters'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {snapshot.cards.length === 0
                        ? 'Add your first card from the verified 2026 catalog to pre-fill its annual fee and perks.'
                        : snapshot.credits.length === 0
                          ? 'Add a card from the catalog to start tracking its statement credits.'
                          : hasActiveFilters
                            ? 'Try clearing your search or switching card/cycle filters.'
                            : 'Toggle Completed, Autopilot, or Ignored chips above to inspect non-actionable perks.'}
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {hasActiveFilters && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setFilters({ search: '', cardId: 'all', frequency: 'all' })}
                        >
                          <RotateCcw className="size-3.5" />
                          <span>Clear filters</span>
                        </Button>
                      )}
                      {(snapshot.cards.length === 0 || snapshot.credits.length === 0) && (
                        <Button
                          size="sm"
                          onClick={() =>
                            setCardDrawerState({
                              open: true,
                              initialView: 'catalog',
                              editCardId: null,
                            })
                          }
                        >
                          <CreditCard className="size-3.5" />
                          <span>Add Card</span>
                        </Button>
                      )}
                    </div>
                  </EmptyContent>
                </Empty>
              </FramePanel>
            </Frame>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="text-xs text-muted-foreground tabular-nums">
                  {groups.length > 1 ? (
                    <>
                      {groups.length}{' '}
                      {prefs.groupBy === 'card'
                        ? 'cards'
                        : prefs.groupBy === 'frequency'
                          ? 'cycles'
                          : 'groups'}{' '}
                      ·{' '}
                    </>
                  ) : null}
                  {visibleCreditCount} {visibleCreditCount === 1 ? 'credit' : 'credits'}
                </p>

                <Button
                  id="btn-toggle-all-groups"
                  size="xs"
                  variant="ghost"
                  onClick={handleToggleAllGroups}
                  className="-me-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  {allGroupsCollapsed ? (
                    <ChevronsUpDown className="size-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronsDownUp className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {allGroupsCollapsed
                      ? groups.length === 1
                        ? 'Expand'
                        : 'Expand all'
                      : groups.length === 1
                        ? 'Collapse'
                        : 'Collapse all'}
                  </span>
                </Button>
              </div>

              <div className="flex flex-col gap-4">
                {groups.map((group) => {
                  const isOpen = !collapsedGroups[group.id];
                  const groupRemaining =
                    prefs.valueMode === 'personal' ? group.remainingPersonal : group.remainingFace;
                  const ytdForCard =
                    group.cardMeta &&
                    (prefs.valueMode === 'personal'
                      ? group.cardMeta.ytdPersonal
                      : group.cardMeta.ytdFace);

                  return (
                    <Collapsible
                      key={group.id}
                      open={isOpen}
                      onOpenChange={(open) => setGroupOpen(group.id, open)}
                    >
                      <Frame>
                        <FrameHeader className="flex-row items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
                          <CollapsibleTrigger className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-ring">
                            <ChevronDown
                              className={cn(
                                'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                                !isOpen && '-rotate-90',
                              )}
                            />
                            {group.accent && (
                              <span
                                className="size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                                style={{ backgroundColor: group.accent }}
                                aria-hidden="true"
                              />
                            )}
                            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <h2 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                                {group.title}
                              </h2>
                              <Badge size="sm" variant="secondary" className="font-mono tabular-nums">
                                {group.items.length}
                              </Badge>
                              {group.subtitle && (
                                <span className="hidden text-xs text-muted-foreground sm:inline">
                                  {group.subtitle}
                                </span>
                              )}
                            </div>
                          </CollapsibleTrigger>

                          <div className="flex shrink-0 items-center gap-2">
                            {group.cardMeta && ytdForCard !== undefined && (
                              <Badge
                                size="sm"
                                variant="outline"
                                className="hidden font-mono text-muted-foreground tabular-nums sm:inline-flex"
                                title="Year-to-date captured credits vs annual fee"
                              >
                                YTD {formatCurrency(ytdForCard)} / {formatCurrency(group.cardMeta.annualFee)}{' '}
                                AF
                              </Badge>
                            )}
                            {groupRemaining > 0 && (
                              <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
                                {formatCurrency(groupRemaining)} left
                              </span>
                            )}
                            {prefs.groupBy === 'card' && group.cardMeta && (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() =>
                                        setCardDrawerState({
                                          open: true,
                                          initialView: 'edit',
                                          editCardId: group.id,
                                        })
                                      }
                                      aria-label={`Edit ${group.title}`}
                                    />
                                  }
                                >
                                  <Pencil className="size-3" />
                                </TooltipTrigger>
                                <TooltipPopup>Edit {group.title}</TooltipPopup>
                              </Tooltip>
                            )}
                          </div>
                        </FrameHeader>

                        <CollapsiblePanel>
                          <FramePanel className="overflow-hidden divide-y divide-border p-0">
                            {group.items.map((item) => (
                              <CreditRow
                                key={item.credit.credit_id}
                                item={item}
                                valueMode={prefs.valueMode}
                                hideCardName={prefs.groupBy === 'card'}
                                onQuickUse={handleQuickUse}
                                onOpenDetail={(clicked, initialTab = 'log') =>
                                  setDrawerState({
                                    open: true,
                                    creditId: clicked.credit.credit_id,
                                    initialTab,
                                  })
                                }
                              />
                            ))}
                          </FramePanel>
                        </CollapsiblePanel>
                      </Frame>
                    </Collapsible>
                  );
                })}
              </div>
            </>
          )}
        </section>
        </main>
      </div>

      <CreditDrawer
        open={drawerState.open && Boolean(activeDrawerItem)}
        item={activeDrawerItem}
        initialTab={drawerState.initialTab}
        cards={snapshot.cards}
        referenceDate={referenceDate}
        onOpenChange={(open) => {
          if (!open) setDrawerState((s) => ({ ...s, open: false }));
        }}
        onLogUsage={handleLogUsage}
        onDeleteLog={handleDeleteLog}
        onSaveCredit={handleSaveCredit}
      />

      <CardDrawer
        open={cardDrawerState.open}
        initialView={cardDrawerState.initialView}
        editCardId={cardDrawerState.editCardId}
        cards={snapshot.cards}
        credits={snapshot.credits}
        catalogDiffs={catalogDiffs}
        referenceDate={referenceDate}
        onOpenChange={(open) => {
          if (!open) setCardDrawerState((s) => ({ ...s, open: false }));
        }}
        onSaveCard={handleSaveCard}
        onAddCardWithCredits={handleAddCardWithCredits}
        onApplyCatalogDiff={handleApplyCatalogDiff}
      />

      <SettingsDrawer
        open={settingsDrawerState.open}
        initialTab={settingsDrawerState.initialTab}
        prefs={prefs}
        referenceDate={referenceDate}
        isSimulatingDate={Boolean(simulatedDate)}
        syncConfig={syncConfig}
        isSyncing={isSyncing}
        syncError={syncError}
        onOpenChange={(open) => {
          if (!open) setSettingsDrawerState((s) => ({ ...s, open: false }));
        }}
        onUpdatePrefs={updatePrefs}
        onChangeSimulatedDate={setSimulatedDate}
        onConnect={handleConnectSheet}
        onDisconnect={handleDisconnectSheet}
        onSyncNow={async () => {
          if (syncConfig) await performSync(syncConfig, false);
        }}
        onResetDemo={handleResetDemo}
      />

      <PairingConfirmModal
        pending={pendingPairing}
        existingConfig={syncConfig}
        onConfirm={handleConfirmPairing}
        onCancel={() => setPendingPairing(null)}
      />
    </div>
  );
}

export default App;
