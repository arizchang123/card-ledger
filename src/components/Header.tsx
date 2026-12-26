import { CreditCard, Monitor, Moon, Plus, RefreshCw, Sun } from 'lucide-react';
import type { SyncConfig, ThemeMode } from '../types';
import { formatShortDate, parseIsoDate } from '../lib/periods';

interface HeaderProps {
  referenceDate: string;
  isSimulatingDate: boolean;
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  syncError: string | null;
  theme: ThemeMode;
  cardCount: number;
  catalogUpdateCount: number;
  onCycleTheme: () => void;
  onOpenSync: () => void;
  onSyncNow: () => void;
  onOpenCards: () => void;
  onAddCredit: () => void;
}

export function Header({
  referenceDate,
  isSimulatingDate,
  syncConfig,
  isSyncing,
  syncError,
  theme,
  cardCount,
  catalogUpdateCount,
  onCycleTheme,
  onOpenSync,
  onSyncNow,
  onOpenCards,
  onAddCredit,
}: HeaderProps) {
  const { year } = parseIsoDate(referenceDate);
  const dateLabel = `${formatShortDate(referenceDate)}, ${year}`;

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const themeLabel =
    theme === 'dark' ? 'Theme: Dark' : theme === 'light' ? 'Theme: Light' : 'Theme: System';

  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <rect
                x="2.5"
                y="5"
                width="19"
                height="14"
                rx="3"
                stroke="currentColor"
                strokeWidth="2.1"
              />
              <path d="M2.5 10.2h19" stroke="currentColor" strokeWidth="2.1" />
              <path
                d="M6.5 14.8h5"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div className="brand-title-wrap">
            <h1 className="brand-title">Card Ledger</h1>
            <span
              className={`date-chip ${isSimulatingDate ? 'simulating' : ''}`}
              title={
                isSimulatingDate
                  ? 'Previewing a simulated date (reset in Customize)'
                  : 'Current local date'
              }
            >
              {isSimulatingDate ? `Preview: ${dateLabel}` : dateLabel}
            </span>
          </div>
        </div>

        <div className="header-actions">
          <button
            id="btn-sync-status"
            type="button"
            className="sync-pill"
            onClick={onOpenSync}
            title={
              syncConfig
                ? `Connected to ${syncConfig.sheetTitle || 'Google Sheet'}`
                : 'Using local demo data — click to connect your Google Sheet'
            }
          >
            <span
              className={`status-dot ${syncError ? 'error' : syncConfig ? 'live' : 'demo'}`}
              aria-hidden="true"
            />
            <span className="sync-pill-label">
              {syncConfig ? syncConfig.sheetTitle || 'Google Sheet' : 'Demo · Connect'}
            </span>
          </button>

          {syncConfig && (
            <button
              id="btn-sync-refresh"
              type="button"
              className="btn btn-icon"
              onClick={onSyncNow}
              disabled={isSyncing}
              title="Sync with Google Sheet (shortcut: r)"
              aria-label="Sync with Google Sheet"
            >
              <RefreshCw size={15} className={isSyncing ? 'spin' : ''} />
            </button>
          )}

          <button
            id="btn-theme-toggle"
            type="button"
            className="btn btn-icon"
            onClick={onCycleTheme}
            title={themeLabel}
            aria-label={themeLabel}
          >
            <ThemeIcon size={15} />
          </button>

          <button
            id="btn-manage-cards"
            type="button"
            className="btn"
            onClick={onOpenCards}
            title={
              catalogUpdateCount > 0
                ? `${catalogUpdateCount} ${catalogUpdateCount === 1 ? 'card has' : 'cards have'} catalog updates available`
                : 'Add or manage credit cards'
            }
          >
            <CreditCard size={15} />
            <span className="header-btn-label">Cards</span>
            <span className="btn-count mono">{cardCount}</span>
            {catalogUpdateCount > 0 && (
              <span className="update-dot" aria-label={`${catalogUpdateCount} catalog updates`} />
            )}
          </button>

          <button
            id="btn-add-credit"
            type="button"
            className="btn btn-primary"
            onClick={onAddCredit}
          >
            <Plus size={15} />
            <span className="header-btn-label">Credit</span>
          </button>
        </div>
      </div>
    </header>
  );
}
