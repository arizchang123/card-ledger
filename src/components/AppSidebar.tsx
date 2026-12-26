import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  CreditCard,
  Database,
  Layers,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerClose,
  DrawerPopup,
  DrawerSwipeArea,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Kbd } from '@/components/ui/kbd';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { Card, SyncConfig, ThemeMode } from '../types';
import { formatCurrency } from '../lib/periods';
import type { SettingsDrawerTab } from './SettingsDrawer';

export interface SidebarCardSummary {
  card: Card;
  actionableCount: number;
  urgentCount: number;
  remainingAmount: number;
}

interface AppSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapsed: () => void;
  onMobileOpenChange: (open: boolean) => void;
  cards: SidebarCardSummary[];
  totalActionableCount: number;
  activeCardId: string;
  onSelectCard: (cardId: string) => void;
  activeCardCount: number;
  catalogUpdateCount: number;
  onOpenCards: () => void;
  syncConfig: SyncConfig | null;
  isSyncing: boolean;
  syncError: string | null;
  onSyncNow: () => void;
  theme: ThemeMode;
  onSelectTheme: (theme: ThemeMode) => void;
  onCycleTheme: () => void;
  isSimulatingDate: boolean;
  onOpenSettings: (tab: SettingsDrawerTab) => void;
}

const THEME_OPTIONS: { value: ThemeMode; label: string; Icon: typeof Monitor }[] = [
  { value: 'system', label: 'System theme', Icon: Monitor },
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
];

function formatRelativeTime(isoTimestamp: string | undefined, nowMs: number): string | null {
  if (!isoTimestamp) return null;
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'grid size-7.5 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-xs/10',
        className,
      )}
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
  );
}

export function AppSidebar(props: AppSidebarProps) {
  const { collapsed, mobileOpen, onMobileOpenChange } = props;

  // Periodic minute tick so relative "Synced Xm ago" timestamps stay fresh.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!props.syncConfig?.lastSyncedAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [props.syncConfig?.lastSyncedAt]);

  return (
    <>
      {/* Desktop persistent collapsible sidebar */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'sticky top-0 z-20 hidden h-dvh shrink-0 flex-col border-r bg-background/85 backdrop-blur-md transition-[width] duration-200 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-none lg:flex',
          collapsed ? 'w-[60px]' : 'w-[248px]',
        )}
      >
        <SidebarInner {...props} mode="desktop" collapsed={collapsed} nowMs={nowMs} />
      </aside>

      {/* Mobile swipeable left drawer */}
      <Drawer
        open={mobileOpen}
        onOpenChange={onMobileOpenChange}
        position="left"
      >
        <DrawerSwipeArea position="left" className="w-5 lg:hidden" />
        <DrawerPopup
          variant="default"
          showBar={false}
          className="w-[min(84vw,296px)] max-w-[296px] bg-background p-0 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] lg:hidden"
        >
          <SidebarInner
            {...props}
            mode="mobile"
            collapsed={false}
            nowMs={nowMs}
            onCloseMobile={() => onMobileOpenChange(false)}
          />
        </DrawerPopup>
      </Drawer>
    </>
  );
}

interface SidebarInnerProps extends AppSidebarProps {
  mode: 'desktop' | 'mobile';
  nowMs: number;
  onCloseMobile?: () => void;
}

function SidebarInner({
  mode,
  collapsed,
  nowMs,
  onToggleCollapsed,
  onCloseMobile,
  cards,
  totalActionableCount,
  activeCardId,
  onSelectCard,
  activeCardCount,
  catalogUpdateCount,
  onOpenCards,
  syncConfig,
  isSyncing,
  syncError,
  onSyncNow,
  theme,
  onSelectTheme,
  onCycleTheme,
  isSimulatingDate,
  onOpenSettings,
}: SidebarInnerProps) {
  const isMobileDrawer = mode === 'mobile';
  const idPrefix = isMobileDrawer ? 'mobile-' : '';

  const hasMultipleOwners = useMemo(() => {
    const owners = new Set(
      cards.map((entry) => entry.card.owner.trim().toLowerCase()).filter(Boolean),
    );
    return owners.size > 1;
  }, [cards]);

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const themeLabel =
    theme === 'dark' ? 'Theme: Dark' : theme === 'light' ? 'Theme: Light' : 'Theme: System';

  const statusDotClass = syncError
    ? 'bg-destructive'
    : syncConfig
      ? 'bg-success'
      : 'bg-warning';

  const relativeSynced = formatRelativeTime(syncConfig?.lastSyncedAt, nowMs);
  const statusSubtext = syncError
    ? 'Sync error · Inspect'
    : isSyncing
      ? 'Syncing with Sheet…'
      : syncConfig
        ? relativeSynced
          ? `Synced ${relativeSynced}`
          : 'Live Google Sheet'
        : 'Local sandbox · Connect';

  const handleCardClick = (cardId: string) => {
    if (cardId !== 'all' && activeCardId === cardId) {
      onSelectCard('all');
    } else {
      onSelectCard(cardId);
    }
    onCloseMobile?.();
  };

  const handleOpenCards = () => {
    onCloseMobile?.();
    onOpenCards();
  };

  const handleOpenSettings = (tab: SettingsDrawerTab) => {
    onCloseMobile?.();
    onOpenSettings(tab);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Brand header */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b',
          collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-3.5',
        )}
      >
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={() => onSelectCard('all')}
                  aria-label="Card Ledger — show all cards"
                  className="cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <BrandMark />
            </TooltipTrigger>
            <TooltipPopup side="right" sideOffset={10}>
              Card Ledger
            </TooltipPopup>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={() => handleCardClick('all')}
            className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark />
            {isMobileDrawer ? (
              <DrawerTitle className="truncate font-heading text-[0.95rem] font-semibold tracking-[-0.02em] text-foreground">
                Card Ledger
              </DrawerTitle>
            ) : (
              <span className="truncate font-heading text-[0.95rem] font-semibold tracking-[-0.02em] text-foreground">
                Card Ledger
              </span>
            )}
          </button>
        )}

        {isMobileDrawer ? (
          <DrawerClose
            aria-label="Close navigation"
            render={<Button size="icon-sm" variant="ghost" />}
          >
            <X className="size-4" />
          </DrawerClose>
        ) : !collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  id="btn-sidebar-collapse"
                  size="icon-sm"
                  variant="ghost"
                  onClick={onToggleCollapsed}
                  aria-label="Collapse sidebar"
                  className="text-muted-foreground hover:text-foreground"
                />
              }
            >
              <PanelLeftClose className="size-4" />
            </TooltipTrigger>
            <TooltipPopup side="right" sideOffset={8}>
              Collapse sidebar (⌘B)
            </TooltipPopup>
          </Tooltip>
        ) : null}
      </div>

      {/* Expand trigger when collapsed to desktop icon rail */}
      {!isMobileDrawer && collapsed && (
        <div className="flex justify-center px-2 pt-2.5 pb-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  id="btn-sidebar-expand"
                  size="icon"
                  variant="ghost"
                  onClick={onToggleCollapsed}
                  aria-label="Expand sidebar"
                  className="size-9 text-muted-foreground hover:text-foreground"
                />
              }
            >
              <PanelLeftOpen className="size-4" />
            </TooltipTrigger>
            <TooltipPopup side="right" sideOffset={10}>
              Expand sidebar (⌘B)
            </TooltipPopup>
          </Tooltip>
        </div>
      )}

      {/* Middle scrollable workspace navigation & portfolio card filters */}
      <ScrollArea scrollFade className="flex-1">
        <div className={cn('flex flex-col py-2.5', collapsed ? 'items-center px-2' : 'px-2.5')}>
          {/* Manage Cards trigger */}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    id={`${idPrefix}btn-manage-cards`}
                    type="button"
                    onClick={handleOpenCards}
                    aria-label="Manage Cards"
                    className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <CreditCard className="size-4" />
                {catalogUpdateCount > 0 && (
                  <span
                    className="absolute top-1.5 right-1.5 size-2 rounded-full bg-warning ring-2 ring-background"
                    aria-hidden="true"
                  />
                )}
              </TooltipTrigger>
              <TooltipPopup side="right" sideOffset={10}>
                {catalogUpdateCount > 0
                  ? `Manage Cards (${activeCardCount}) · ${catalogUpdateCount} catalog ${catalogUpdateCount === 1 ? 'update' : 'updates'}`
                  : `Manage Cards (${activeCardCount})`}
              </TooltipPopup>
            </Tooltip>
          ) : (
            <button
              id={`${idPrefix}btn-manage-cards`}
              type="button"
              onClick={handleOpenCards}
              className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-input bg-popover px-2.5 text-left text-[13px] font-medium text-foreground shadow-xs/5 transition-[background-color,border-color] outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring dark:bg-input/32 dark:hover:bg-input/55"
            >
              <CreditCard className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">Manage Cards</span>
              <span className="ms-auto flex shrink-0 items-center gap-1.5">
                {catalogUpdateCount > 0 && (
                  <span
                    className="size-1.5 rounded-full bg-warning"
                    aria-label={`${catalogUpdateCount} catalog updates available`}
                  />
                )}
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground tabular-nums">
                  {activeCardCount}
                </span>
              </span>
            </button>
          )}

          <Separator className={cn('my-2.5', collapsed ? 'w-7' : 'w-full')} />

          {/* Portfolio card quick-filter list */}
          <nav aria-label="Filter ledger by card" className="flex w-full flex-col gap-0.5">
            {!collapsed && (
              <div className="flex items-center justify-between px-2.5 pb-1.5">
                <span className="text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
                  Portfolio
                </span>
                {activeCardId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => handleCardClick('all')}
                    className="cursor-pointer rounded px-1 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* All Cards item */}
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      id={`${idPrefix}sidebar-card-all`}
                      type="button"
                      aria-current={activeCardId === 'all' ? 'true' : undefined}
                      onClick={() => handleCardClick('all')}
                      aria-label="All Cards"
                      className={cn(
                        'mx-auto grid size-9 cursor-pointer place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        activeCardId === 'all'
                          ? 'bg-accent text-foreground ring-1 ring-border shadow-xs/5'
                          : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                      )}
                    />
                  }
                >
                  <Layers className="size-4" />
                </TooltipTrigger>
                <TooltipPopup side="right" sideOffset={10}>
                  All Cards · {totalActionableCount} active{' '}
                  {totalActionableCount === 1 ? 'credit' : 'credits'}
                </TooltipPopup>
              </Tooltip>
            ) : (
              <button
                id={`${idPrefix}sidebar-card-all`}
                type="button"
                aria-current={activeCardId === 'all' ? 'true' : undefined}
                onClick={() => handleCardClick('all')}
                className={cn(
                  'flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  activeCardId === 'all'
                    ? 'bg-accent font-medium text-foreground shadow-xs/5'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                )}
              >
                <Layers className="size-3.5 shrink-0 opacity-80" />
                <span className="truncate">All Cards</span>
                <span className="ms-auto font-mono text-[11px] text-muted-foreground tabular-nums">
                  {totalActionableCount}
                </span>
              </button>
            )}

            {/* Individual active card quick-filters */}
            {cards.map((entry) => {
              const { card, actionableCount, urgentCount, remainingAmount } = entry;
              const isSelected = activeCardId === card.card_id;
              const showOwnerTag =
                hasMultipleOwners &&
                Boolean(card.owner.trim()) &&
                !card.short_name.toLowerCase().includes(card.owner.trim().toLowerCase());
              const cardTitle = showOwnerTag
                ? `${card.short_name} · ${card.owner.trim()}`
                : card.short_name;

              if (collapsed) {
                return (
                  <Tooltip key={card.card_id}>
                    <TooltipTrigger
                      render={
                        <button
                          id={`${idPrefix}sidebar-card-${card.card_id}`}
                          type="button"
                          aria-current={isSelected ? 'true' : undefined}
                          aria-label={cardTitle}
                          onClick={() => handleCardClick(card.card_id)}
                          className={cn(
                            'relative mx-auto grid size-9 cursor-pointer place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            isSelected
                              ? 'bg-accent ring-1 ring-border shadow-xs/5'
                              : 'hover:bg-accent/70',
                          )}
                        />
                      }
                    >
                      <span
                        className={cn(
                          'size-3 rounded-full ring-1 ring-black/15 transition-transform dark:ring-white/20',
                          isSelected && 'scale-110 ring-2 ring-foreground/45',
                        )}
                        style={{ backgroundColor: card.accent || 'var(--muted-foreground)' }}
                        aria-hidden="true"
                      />
                      {urgentCount > 0 && (
                        <span
                          className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-warning ring-1 ring-background"
                          aria-hidden="true"
                        />
                      )}
                    </TooltipTrigger>
                    <TooltipPopup side="right" sideOffset={10}>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">{cardTitle}</span>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {actionableCount > 0
                            ? `${actionableCount} left · ${formatCurrency(remainingAmount)}`
                            : 'All credits captured'}
                        </span>
                      </div>
                    </TooltipPopup>
                  </Tooltip>
                );
              }

              return (
                <button
                  key={card.card_id}
                  id={`${idPrefix}sidebar-card-${card.card_id}`}
                  type="button"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => handleCardClick(card.card_id)}
                  className={cn(
                    'flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected
                      ? 'bg-accent font-medium text-foreground shadow-xs/5'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                    style={{ backgroundColor: card.accent || 'var(--muted-foreground)' }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <span>{card.short_name}</span>
                    {showOwnerTag && (
                      <span className="ml-1.5 text-[11px] font-normal text-muted-foreground/80">
                        {card.owner.trim()}
                      </span>
                    )}
                  </span>
                  {actionableCount > 0 ? (
                    <span
                      className={cn(
                        'shrink-0 font-mono text-[11px] tabular-nums',
                        urgentCount > 0
                          ? 'font-medium text-warning-foreground'
                          : 'text-muted-foreground',
                      )}
                      title={`${actionableCount} active · ${formatCurrency(remainingAmount)} remaining`}
                    >
                      {actionableCount}
                    </span>
                  ) : (
                    <Check
                      className="size-3 shrink-0 text-success-foreground/75"
                      aria-label="All credits captured"
                    />
                  )}
                </button>
              );
            })}

            {!collapsed && cards.length === 0 && (
              <p className="px-2.5 py-2 text-xs text-muted-foreground">No active cards yet</p>
            )}
          </nav>
        </div>
      </ScrollArea>

      {/* Bottom utility footer: Sheets status, Refresh, Theme, Settings */}
      <div
        className={cn(
          'flex shrink-0 flex-col gap-1.5 border-t bg-background/60 p-2.5',
          collapsed && 'items-center px-2',
        )}
      >
        {/* Sheets backend status */}
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  id={`${idPrefix}btn-sync-status`}
                  type="button"
                  onClick={() => handleOpenSettings('sync')}
                  aria-label={
                    syncConfig
                      ? `Google Sheets backend: ${syncConfig.sheetTitle || 'Connected'}`
                      : 'Demo Mode — connect Google Sheet'
                  }
                  className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <Database className="size-4" />
              <span
                className={cn(
                  'absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-background',
                  statusDotClass,
                )}
                aria-hidden="true"
              />
            </TooltipTrigger>
            <TooltipPopup side="right" sideOffset={10}>
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-foreground">
                  {syncConfig ? syncConfig.sheetTitle || 'Google Sheet' : 'Demo Mode'}
                </span>
                <span className="text-[11px] text-muted-foreground">{statusSubtext}</span>
              </div>
            </TooltipPopup>
          </Tooltip>
        ) : (
          <button
            id={`${idPrefix}btn-sync-status`}
            type="button"
            onClick={() => handleOpenSettings('sync')}
            className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-border/80 bg-canvas/75 px-2.5 py-2 text-left transition-[background-color,border-color] outline-none hover:border-input hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring dark:bg-canvas/55"
          >
            <span
              className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-foreground">
                {syncConfig ? syncConfig.sheetTitle || 'Google Sheet' : 'Demo Mode'}
              </div>
              <div
                className={cn(
                  'truncate text-[11px]',
                  syncError ? 'text-destructive-foreground' : 'text-muted-foreground',
                )}
              >
                {statusSubtext}
              </div>
            </div>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5" />
          </button>
        )}

        {/* Refresh action */}
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex">
                  <button
                    id={`${idPrefix}btn-sync-refresh`}
                    type="button"
                    onClick={onSyncNow}
                    disabled={!syncConfig || isSyncing}
                    aria-label="Sync with Google Sheet"
                    className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45"
                  >
                    <RefreshCw className={cn('size-4', isSyncing && 'animate-spin')} />
                  </button>
                </span>
              }
            />
            <TooltipPopup side="right" sideOffset={10}>
              {syncConfig
                ? isSyncing
                  ? 'Syncing with Google Sheet…'
                  : 'Refresh from Google Sheet (R)'
                : 'Connect a Google Sheet to refresh'}
            </TooltipPopup>
          </Tooltip>
        ) : syncConfig ? (
          <button
            id={`${idPrefix}btn-sync-refresh`}
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            className="flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-muted-foreground disabled:opacity-55"
          >
            <RefreshCw
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground',
                isSyncing && 'animate-spin text-foreground',
              )}
            />
            <span className="truncate">{isSyncing ? 'Syncing…' : 'Refresh'}</span>
            <Kbd className="ms-auto hidden lg:inline-flex">R</Kbd>
          </button>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="w-full">
                  <button
                    id={`${idPrefix}btn-sync-refresh`}
                    type="button"
                    disabled
                    className="flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium text-muted-foreground opacity-55 outline-none"
                  >
                    <RefreshCw className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">Refresh</span>
                    <span className="ms-auto font-mono text-[10px] text-muted-foreground/75">
                      Demo
                    </span>
                  </button>
                </span>
              }
            />
            <TooltipPopup side="right" sideOffset={8}>
              Connect a Google Sheet to enable live refresh
            </TooltipPopup>
          </Tooltip>
        )}

        {/* Theme switcher */}
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  id={`${idPrefix}btn-theme-toggle`}
                  type="button"
                  onClick={onCycleTheme}
                  aria-label={themeLabel}
                  className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <ThemeIcon className="size-4" />
            </TooltipTrigger>
            <TooltipPopup side="right" sideOffset={10}>
              {themeLabel} · Click to cycle
            </TooltipPopup>
          </Tooltip>
        ) : (
          <div className="flex h-8.5 items-center justify-between gap-2 px-2.5">
            <span className="flex items-center gap-2.5 text-[13px] font-medium text-foreground">
              <ThemeIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span>Theme</span>
            </span>
            <SegmentedControl
              size="sm"
              role="group"
              aria-label="Theme preference"
              className="shrink-0"
            >
              {THEME_OPTIONS.map(({ value, label, Icon }) => (
                <SegmentedControlItem
                  key={value}
                  id={`${idPrefix}btn-theme-${value}`}
                  data-checked={theme === value ? '' : undefined}
                  aria-pressed={theme === value}
                  aria-label={label}
                  title={label}
                  onClick={() => onSelectTheme(value)}
                  className="h-6.5 w-7 px-0"
                >
                  <Icon className="size-3.5" />
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>
        )}

        {/* Settings button */}
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  id={`${idPrefix}btn-settings`}
                  type="button"
                  onClick={() => handleOpenSettings('general')}
                  aria-label="Settings"
                  className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <Settings className="size-4" />
              {isSimulatingDate && (
                <span
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-info ring-2 ring-background"
                  aria-hidden="true"
                />
              )}
            </TooltipTrigger>
            <TooltipPopup side="right" sideOffset={10}>
              {isSimulatingDate ? 'Settings · Preview date active' : 'Settings'}
            </TooltipPopup>
          </Tooltip>
        ) : (
          <button
            id={`${idPrefix}btn-settings`}
            type="button"
            onClick={() => handleOpenSettings('general')}
            className="flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">Settings</span>
            {isSimulatingDate && (
              <span className="ms-auto rounded bg-info/12 px-1.5 py-0.5 font-mono text-[10px] leading-none text-info-foreground">
                Preview
              </span>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
