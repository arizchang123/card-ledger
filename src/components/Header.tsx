import { CreditCard, Monitor, Moon, RefreshCw, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { SyncConfig, ThemeMode } from '../types';

interface HeaderProps {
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
}

export function Header({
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
}: HeaderProps) {
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const themeLabel =
    theme === 'dark' ? 'Theme: Dark' : theme === 'light' ? 'Theme: Light' : 'Theme: System';

  const statusDotClass = syncError
    ? 'bg-destructive'
    : syncConfig
      ? 'bg-success'
      : 'bg-warning';

  return (
    <header className="sticky top-0 z-30 border-b bg-canvas/85 backdrop-blur-md pt-[env(safe-area-inset-top,0px)]">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="grid size-7.5 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-xs/10"
            aria-hidden="true"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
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
          <h1 className="shrink-0 whitespace-nowrap font-heading text-[0.95rem] font-semibold tracking-[-0.02em] text-foreground">
            Card Ledger
          </h1>
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  id="btn-sync-status"
                  variant="outline"
                  size="sm"
                  onClick={onOpenSync}
                  className="max-w-28 rounded-full px-2.5 sm:max-w-48"
                />
              }
            >
              <span
                className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
                aria-hidden="true"
              />
              <span className="truncate text-xs font-medium">
                {syncConfig ? (
                  syncConfig.sheetTitle || 'Google Sheet'
                ) : (
                  <>
                    Demo<span className="hidden sm:inline"> · Connect</span>
                  </>
                )}
              </span>
            </TooltipTrigger>
            <TooltipPopup>
              {syncConfig
                ? `Connected to ${syncConfig.sheetTitle || 'Google Sheet'}`
                : 'Using local demo data — click to connect your Google Sheet'}
            </TooltipPopup>
          </Tooltip>

          {syncConfig && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    id="btn-sync-refresh"
                    variant="outline"
                    size="icon-sm"
                    onClick={onSyncNow}
                    disabled={isSyncing}
                    aria-label="Sync with Google Sheet"
                  />
                }
              >
                <RefreshCw className={cn('size-3.5', isSyncing && 'animate-spin')} />
              </TooltipTrigger>
              <TooltipPopup>Sync with Google Sheet (r)</TooltipPopup>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  id="btn-theme-toggle"
                  variant="outline"
                  size="icon-sm"
                  onClick={onCycleTheme}
                  aria-label={themeLabel}
                />
              }
            >
              <ThemeIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup>{themeLabel}</TooltipPopup>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  id="btn-manage-cards"
                  variant="outline"
                  size="sm"
                  onClick={onOpenCards}
                  className="gap-1.5"
                />
              }
            >
              <CreditCard className="size-3.5" />
              <span className="hidden sm:inline">Cards</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground tabular-nums">
                {cardCount}
              </span>
              {catalogUpdateCount > 0 && (
                <span
                  className="size-1.5 rounded-full bg-warning"
                  aria-label={`${catalogUpdateCount} catalog updates`}
                />
              )}
            </TooltipTrigger>
            <TooltipPopup>
              {catalogUpdateCount > 0
                ? `${catalogUpdateCount} ${catalogUpdateCount === 1 ? 'card has' : 'cards have'} catalog updates available`
                : 'Add or manage credit cards'}
            </TooltipPopup>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
