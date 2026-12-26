import type { LedgerSnapshot, PresentationPrefs, SyncConfig } from '../types';

const KEYS = {
  SYNC_CONFIG: 'card_ledger_sync_config_v1',
  SNAPSHOT_LIVE: 'card_ledger_snapshot_live_v1',
  SNAPSHOT_DEMO: 'card_ledger_snapshot_demo_v1',
  PREFS: 'card_ledger_prefs_v1',
};

export const DEFAULT_PREFS: PresentationPrefs = {
  groupBy: 'urgency',
  sortBy: 'expiry',
  valueMode: 'face',
  urgentDaysThreshold: 10,
  showAutopilot: true,
  showCompleted: true,
  showIgnored: false,
  theme: 'system',
  sidebarCollapsed: false,
};

function safeRead<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

export function loadSyncConfig(): SyncConfig | null {
  const cfg = safeRead<SyncConfig>(KEYS.SYNC_CONFIG);
  if (!cfg || !cfg.endpointUrl || !cfg.secret) return null;
  return cfg;
}

export function saveSyncConfig(config: SyncConfig | null): void {
  if (!config) {
    try {
      window.localStorage.removeItem(KEYS.SYNC_CONFIG);
      window.localStorage.removeItem(KEYS.SNAPSHOT_LIVE);
    } catch {
      // ignore
    }
    return;
  }
  safeWrite(KEYS.SYNC_CONFIG, config);
}

export function loadCachedSnapshot(mode: 'live' | 'demo'): LedgerSnapshot | null {
  return safeRead<LedgerSnapshot>(mode === 'live' ? KEYS.SNAPSHOT_LIVE : KEYS.SNAPSHOT_DEMO);
}

export function saveCachedSnapshot(mode: 'live' | 'demo', snapshot: LedgerSnapshot): void {
  safeWrite(mode === 'live' ? KEYS.SNAPSHOT_LIVE : KEYS.SNAPSHOT_DEMO, snapshot);
}

export function clearLiveSnapshot(): void {
  try {
    window.localStorage.removeItem(KEYS.SNAPSHOT_LIVE);
  } catch {
    // ignore
  }
}

export function clearDemoSnapshot(): void {
  try {
    window.localStorage.removeItem(KEYS.SNAPSHOT_DEMO);
  } catch {
    // ignore
  }
}

export function loadPrefs(): PresentationPrefs {
  const stored = safeRead<Partial<PresentationPrefs>>(KEYS.PREFS);
  if (!stored) return { ...DEFAULT_PREFS };
  return {
    groupBy: stored.groupBy ?? DEFAULT_PREFS.groupBy,
    sortBy: stored.sortBy ?? DEFAULT_PREFS.sortBy,
    valueMode: stored.valueMode ?? DEFAULT_PREFS.valueMode,
    urgentDaysThreshold: stored.urgentDaysThreshold ?? DEFAULT_PREFS.urgentDaysThreshold,
    showAutopilot: stored.showAutopilot ?? DEFAULT_PREFS.showAutopilot,
    showCompleted: stored.showCompleted ?? DEFAULT_PREFS.showCompleted,
    showIgnored: stored.showIgnored ?? DEFAULT_PREFS.showIgnored,
    theme: stored.theme ?? DEFAULT_PREFS.theme,
    sidebarCollapsed: stored.sidebarCollapsed ?? DEFAULT_PREFS.sidebarCollapsed,
  };
}

export function savePrefs(prefs: PresentationPrefs): void {
  safeWrite(KEYS.PREFS, prefs);
}
