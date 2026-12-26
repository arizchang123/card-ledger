import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  CreditCard,
  Database,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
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
  evaluateCredits,
  formatCurrency,
  groupAndSortCredits,
  roundCents,
  todayIsoDate,
} from './lib/periods';
import {
  extractPairingFromHash,
  remoteDeleteUsage,
  remoteLogUsage,
  remoteUpsertCard,
  remoteUpsertCardBundle,
  remoteUpsertCredit,
  syncFromSheet,
} from './lib/api';
import {
  clearDemoSnapshot,
  loadCachedSnapshot,
  loadPrefs,
  loadSyncConfig,
  saveCachedSnapshot,
  savePrefs,
  saveSyncConfig,
} from './lib/storage';
import { Header } from './components/Header';
import { SummaryStrip } from './components/SummaryStrip';
import { ControlBar } from './components/ControlBar';
import { CreditRow } from './components/CreditRow';
import { CreditDrawer } from './components/CreditDrawer';
import { CardDrawer, type CardDrawerTab } from './components/CardDrawer';
import { SyncDrawer } from './components/SyncDrawer';

interface ToastState {
  id: number;
  message: string;
  undoLogId?: string;
}

const THEME_ORDER: ThemeMode[] = ['system', 'light', 'dark'];

export function App() {
  const [prefs, setPrefs] = useState<PresentationPrefs>(() => loadPrefs());
  const [filters, setFilters] = useState<QueueFilters>({
    search: '',
    cardId: 'all',
    frequency: 'all',
  });
  const [simulatedDate, setSimulatedDate] = useState<string | null>(null);
  const referenceDate = simulatedDate ?? todayIsoDate();

  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(() => {
    const paired = extractPairingFromHash(window.location.hash);
    if (paired) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      const nextCfg: SyncConfig = {
        endpointUrl: paired.endpointUrl,
        secret: paired.secret,
      };
      saveSyncConfig(nextCfg);
      return nextCfg;
    }
    return loadSyncConfig();
  });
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
    mode: 'detail' | 'create';
    creditId: string | null;
    defaultCardId?: string | null;
    initialTab: 'log' | 'edit';
  }>({ open: false, mode: 'detail', creditId: null, defaultCardId: null, initialTab: 'log' });
  const [cardDrawerState, setCardDrawerState] = useState<{
    open: boolean;
    initialView: CardDrawerTab;
    editCardId: string | null;
  }>({ open: false, initialView: 'wallet', editCardId: null });
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [dismissedUpdatesBanner, setDismissedUpdatesBanner] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, undoLogId?: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, undoLogId });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4800);
  }, []);

  // Apply light/dark theme cleanly.
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (prefs.theme === 'system') {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        root.dataset.theme = prefersDark ? 'dark' : 'light';
      } else {
        root.dataset.theme = prefs.theme;
      }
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

  const updateFilters = useCallback((patch: Partial<QueueFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const persistSnapshot = useCallback(
    (next: LedgerSnapshot, isLive: boolean) => {
      setSnapshot(next);
      saveCachedSnapshot(isLive ? 'live' : 'demo', next);
    },
    [],
  );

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
          showToast(`Synced ${remote.credits.length} credits from ${updatedCfg.sheetTitle || 'Sheet'}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setSyncError(msg);
        if (!silent) showToast(`Sync failed: ${msg}`);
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

  // Desktop keyboard shortcuts: "/" focuses search, "r" syncs, "Escape" closes drawers.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (drawerState.open) setDrawerState((s) => ({ ...s, open: false }));
        if (cardDrawerState.open) setCardDrawerState((s) => ({ ...s, open: false }));
        if (syncDrawerOpen) setSyncDrawerOpen(false);
        return;
      }

      if (inInput) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'r' && !e.metaKey && !e.ctrlKey && syncConfig && !isSyncing) {
        e.preventDefault();
        void performSync(syncConfig, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerState.open, cardDrawerState.open, syncDrawerOpen, syncConfig, isSyncing, performSync]);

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

  const visibilityCounts = useMemo(() => {
    let autopilot = 0;
    let completed = 0;
    let ignored = 0;
    for (const i of items) {
      if (i.bucket === 'autopilot') autopilot += 1;
      else if (i.bucket === 'completed') completed += 1;
      else if (i.bucket === 'ignored') ignored += 1;
    }
    return { autopilot, completed, ignored };
  }, [items]);

  const groups = useMemo(
    () => groupAndSortCredits(items, prefs, filters),
    [items, prefs, filters],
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
        log_id: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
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
      showToast(`Logged ${formatCurrency(log.amount_used)} for ${creditName}`, log.log_id);

      if (syncConfig) {
        try {
          await remoteLogUsage(syncConfig, log);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not save to Sheet: ${msg}`);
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
      showToast('Removed usage entry');

      if (syncConfig) {
        try {
          await remoteDeleteUsage(syncConfig, logId);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not delete in Sheet: ${msg}`);
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleSaveCredit = useCallback(
    async (credit: Credit, isNew: boolean) => {
      const prevSnapshot = snapshot;
      const nextCredits = isNew
        ? [...snapshot.credits, credit]
        : snapshot.credits.map((c) => (c.credit_id === credit.credit_id ? credit : c));

      const nextSnapshot: LedgerSnapshot = {
        ...snapshot,
        credits: nextCredits,
        updatedAt: new Date().toISOString(),
      };
      persistSnapshot(nextSnapshot, Boolean(syncConfig));
      showToast(isNew ? `Added ${credit.name}` : `Updated ${credit.name}`);

      if (syncConfig) {
        try {
          await remoteUpsertCredit(syncConfig, credit);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not update Sheet: ${msg}`);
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
      showToast(isNew ? `Added ${card.short_name}` : `Updated ${card.short_name}`);

      if (syncConfig) {
        try {
          await remoteUpsertCard(syncConfig, card);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not update Sheet: ${msg}`);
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
      );

      if (syncConfig) {
        try {
          await remoteUpsertCardBundle(syncConfig, card, newCredits);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not save card to Sheet: ${msg}`);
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
      );

      if (syncConfig) {
        try {
          await remoteUpsertCardBundle(syncConfig, cardUpdate, creditUpdates);
          setSyncError(null);
        } catch (err) {
          persistSnapshot(prevSnapshot, true);
          const msg = err instanceof Error ? err.message : String(err);
          setSyncError(msg);
          showToast(`Could not apply updates to Sheet: ${msg}`);
        }
      }
    },
    [snapshot, syncConfig, persistSnapshot, showToast],
  );

  const handleConnectSheet = useCallback(
    async (cfg: SyncConfig) => {
      setSyncConfig(cfg);
      saveSyncConfig(cfg);
      await performSync(cfg, false);
    },
    [performSync],
  );

  const handleDisconnectSheet = useCallback(() => {
    setSyncConfig(null);
    saveSyncConfig(null);
    setSyncError(null);
    const demo = loadCachedSnapshot('demo') ?? buildDemoSnapshot();
    setSnapshot(demo);
    showToast('Disconnected Google Sheet — back in Demo Mode');
  }, [showToast]);

  const handleResetDemo = useCallback(() => {
    clearDemoSnapshot();
    const fresh = buildDemoSnapshot(referenceDate);
    persistSnapshot(fresh, false);
    showToast('Reset demo portfolio');
  }, [persistSnapshot, referenceDate, showToast]);

  const toggleGroupCollapsed = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(prefs.theme);
    updatePrefs({ theme: THEME_ORDER[(idx + 1) % THEME_ORDER.length] });
  };

  const activeCardCount = useMemo(
    () => snapshot.cards.filter((c) => c.status === 'active').length,
    [snapshot.cards],
  );

  const catalogDiffs = useMemo(
    () => computePortfolioCatalogDiffs(snapshot.cards, snapshot.credits, referenceDate),
    [snapshot.cards, snapshot.credits, referenceDate],
  );

  const hasActiveFilters =
    Boolean(filters.search.trim()) || filters.cardId !== 'all' || filters.frequency !== 'all';

  return (
    <div className="app-shell">
      <Header
        referenceDate={referenceDate}
        isSimulatingDate={Boolean(simulatedDate)}
        syncConfig={syncConfig}
        isSyncing={isSyncing}
        syncError={syncError}
        theme={prefs.theme}
        cardCount={activeCardCount}
        catalogUpdateCount={catalogDiffs.length}
        onCycleTheme={cycleTheme}
        onOpenSync={() => setSyncDrawerOpen(true)}
        onSyncNow={() => {
          if (syncConfig) void performSync(syncConfig, false);
        }}
        onOpenCards={() =>
          setCardDrawerState({
            open: true,
            initialView: catalogDiffs.length > 0 ? 'updates' : 'wallet',
            editCardId: null,
          })
        }
        onAddCredit={() =>
          setDrawerState({
            open: true,
            mode: 'create',
            creditId: null,
            defaultCardId: filters.cardId !== 'all' ? filters.cardId : null,
            initialTab: 'edit',
          })
        }
      />

      <main className="main-container">
        {syncError && (
          <div className="inline-banner error" role="alert">
            <div className="inline-banner-text">
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{syncError}</span>
            </div>
            {syncConfig && (
              <button
                type="button"
                className="btn"
                onClick={() => void performSync(syncConfig, false)}
              >
                Retry
              </button>
            )}
          </div>
        )}

        {!syncConfig && (
          <div className="inline-banner">
            <div className="inline-banner-text">
              <Database size={15} style={{ flexShrink: 0, color: 'var(--amber)' }} />
              <span>
                <strong>Demo Portfolio</strong> — try checking off credits, adding cards from the{' '}
                <strong>Cards</strong> catalog, or clicking <strong>Uber Cash</strong> to inspect
                the <span className="mono">12=35</span> December override.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setSyncDrawerOpen(true)}
            >
              Connect Sheet
            </button>
          </div>
        )}

        {catalogDiffs.length > 0 && !dismissedUpdatesBanner && (
          <div className="inline-banner updates" role="status">
            <div className="inline-banner-text">
              <Sparkles size={15} style={{ flexShrink: 0, color: 'var(--amber)' }} />
              <span>
                <strong>
                  Catalog updates available for {catalogDiffs.length}{' '}
                  {catalogDiffs.length === 1 ? 'card' : 'cards'}
                </strong>{' '}
                ({catalogDiffs.map((d) => d.card.short_name).join(', ')}) — verified{' '}
                <span className="mono">{CARD_CATALOG.lastAudited}</span>.
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                id="btn-review-catalog-updates"
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  setCardDrawerState({ open: true, initialView: 'updates', editCardId: null })
                }
              >
                Review Updates
              </button>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                onClick={() => setDismissedUpdatesBanner(true)}
                aria-label="Dismiss catalog updates banner"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        <SummaryStrip
          summary={summary}
          valueMode={prefs.valueMode}
          urgentDaysThreshold={prefs.urgentDaysThreshold}
        />

        <ControlBar
          cards={snapshot.cards}
          prefs={prefs}
          filters={filters}
          counts={visibilityCounts}
          referenceDate={referenceDate}
          isSimulatingDate={Boolean(simulatedDate)}
          searchInputRef={searchInputRef}
          onUpdatePrefs={updatePrefs}
          onUpdateFilters={updateFilters}
          onChangeSimulatedDate={setSimulatedDate}
        />

        <section className="queue-sections" aria-label="Credits action queue">
          {groups.length === 0 ? (
            <div className="empty-state">
              <h3>
                {snapshot.cards.length === 0
                  ? 'No cards added yet'
                  : snapshot.credits.length === 0
                    ? 'No credits tracked yet'
                    : 'No credits match these filters'}
              </h3>
              <p>
                {snapshot.cards.length === 0
                  ? 'Add your first card from the verified 2026 catalog to pre-fill its annual fee and perks.'
                  : snapshot.credits.length === 0
                    ? 'Add a card from the catalog or create a custom statement credit to start tracking.'
                    : hasActiveFilters
                      ? 'Try clearing your search or switching card/cycle filters.'
                      : 'Toggle Completed, Autopilot, or Ignored chips above to inspect non-actionable perks.'}
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setFilters({ search: '', cardId: 'all', frequency: 'all' })}
                  >
                    <RotateCcw size={14} />
                    <span>Clear filters</span>
                  </button>
                )}
                {(snapshot.cards.length === 0 || snapshot.credits.length === 0) && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        setCardDrawerState({
                          open: true,
                          initialView: 'catalog',
                          editCardId: null,
                        })
                      }
                    >
                      <CreditCard size={14} />
                      <span>Add Card</span>
                    </button>
                    {activeCardCount > 0 && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          setDrawerState({
                            open: true,
                            mode: 'create',
                            creditId: null,
                            defaultCardId: null,
                            initialTab: 'edit',
                          })
                        }
                      >
                        <Plus size={14} />
                        <span>Add Credit</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            groups.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.id]);
              const groupRemaining =
                prefs.valueMode === 'personal' ? group.remainingPersonal : group.remainingFace;
              const ytdForCard =
                group.cardMeta &&
                (prefs.valueMode === 'personal'
                  ? group.cardMeta.ytdPersonal
                  : group.cardMeta.ytdFace);

              return (
                <article key={group.id} className="queue-group">
                  <div className={`group-header ${isCollapsed ? 'collapsed' : ''}`}>
                    <button
                      type="button"
                      className="group-header-toggle"
                      onClick={() => toggleGroupCollapsed(group.id)}
                      aria-expanded={!isCollapsed}
                    >
                      <div className="group-header-left">
                        <ChevronDown
                          size={16}
                          className={`group-chevron ${isCollapsed ? 'collapsed' : ''}`}
                        />
                        {group.accent && (
                          <span
                            className="group-swatch"
                            style={{ background: group.accent }}
                            aria-hidden="true"
                          />
                        )}
                        <div className="group-title-wrap">
                          <h2 className="group-title">{group.title}</h2>
                          <span className="group-count">{group.items.length}</span>
                          {group.subtitle && <span className="group-subtitle">{group.subtitle}</span>}
                        </div>
                      </div>
                    </button>

                    <div className="group-header-right">
                      {group.cardMeta && ytdForCard !== undefined && (
                        <span
                          className="group-roi-pill"
                          title="Year-to-date captured credits vs annual fee"
                        >
                          YTD {formatCurrency(ytdForCard)} / {formatCurrency(group.cardMeta.annualFee)} AF
                        </span>
                      )}
                      {groupRemaining > 0 && (
                        <span className="group-total">{formatCurrency(groupRemaining)} left</span>
                      )}
                      {prefs.groupBy === 'card' && group.cardMeta && (
                        <button
                          type="button"
                          className="group-edit-btn"
                          onClick={() =>
                            setCardDrawerState({
                              open: true,
                              initialView: 'edit',
                              editCardId: group.id,
                            })
                          }
                          title={`Edit ${group.title}`}
                          aria-label={`Edit ${group.title}`}
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="credit-list">
                      {group.items.map((item) => (
                        <CreditRow
                          key={item.credit.credit_id}
                          item={item}
                          valueMode={prefs.valueMode}
                          density={prefs.density}
                          hideCardName={prefs.groupBy === 'card'}
                          onQuickUse={handleQuickUse}
                          onOpenDetail={(clicked, initialTab = 'log') =>
                            setDrawerState({
                              open: true,
                              mode: 'detail',
                              creditId: clicked.credit.credit_id,
                              defaultCardId: null,
                              initialTab,
                            })
                          }
                        />
                      ))}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      </main>

      {drawerState.open && (drawerState.mode === 'create' || activeDrawerItem) && (
        <CreditDrawer
          key={`${drawerState.mode}:${drawerState.creditId ?? 'new'}:${drawerState.defaultCardId ?? ''}:${drawerState.initialTab}:${referenceDate}`}
          mode={drawerState.mode}
          item={activeDrawerItem}
          initialTab={drawerState.initialTab}
          defaultCardId={drawerState.defaultCardId}
          cards={snapshot.cards}
          referenceDate={referenceDate}
          onClose={() => setDrawerState((s) => ({ ...s, open: false }))}
          onOpenAddCard={() =>
            setCardDrawerState({ open: true, initialView: 'catalog', editCardId: null })
          }
          onLogUsage={handleLogUsage}
          onDeleteLog={handleDeleteLog}
          onSaveCredit={handleSaveCredit}
        />
      )}

      {cardDrawerState.open && (
        <CardDrawer
          key={`${cardDrawerState.initialView}:${cardDrawerState.editCardId ?? 'none'}`}
          initialView={cardDrawerState.initialView}
          editCardId={cardDrawerState.editCardId}
          cards={snapshot.cards}
          credits={snapshot.credits}
          catalogDiffs={catalogDiffs}
          referenceDate={referenceDate}
          onClose={() => setCardDrawerState((s) => ({ ...s, open: false }))}
          onSaveCard={handleSaveCard}
          onAddCardWithCredits={handleAddCardWithCredits}
          onApplyCatalogDiff={handleApplyCatalogDiff}
          onAddCreditForCard={(cardId) => {
            setCardDrawerState((s) => ({ ...s, open: false }));
            setDrawerState({
              open: true,
              mode: 'create',
              creditId: null,
              defaultCardId: cardId,
              initialTab: 'edit',
            });
          }}
        />
      )}

      {syncDrawerOpen && (
        <SyncDrawer
          syncConfig={syncConfig}
          isSyncing={isSyncing}
          onClose={() => setSyncDrawerOpen(false)}
          onConnect={handleConnectSheet}
          onDisconnect={handleDisconnectSheet}
          onSyncNow={async () => {
            if (syncConfig) await performSync(syncConfig, false);
          }}
          onResetDemo={handleResetDemo}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.undoLogId && (
            <button
              type="button"
              className="toast-undo"
              onClick={() => {
                const targetId = toast.undoLogId!;
                setToast(null);
                void handleDeleteLog(targetId);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
