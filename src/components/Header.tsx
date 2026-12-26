import { PanelLeft, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Card } from '../types';
import { BrandMark } from './AppSidebar';

interface HeaderProps {
  syncError: string | null;
  catalogUpdateCount: number;
  activeCard: Card | null;
  isSimulatingDate: boolean;
  onOpenMobileSidebar: () => void;
  onClearCardFilter: () => void;
  onOpenGeneralSettings: () => void;
}

export function Header({
  syncError,
  catalogUpdateCount,
  activeCard,
  isSimulatingDate,
  onOpenMobileSidebar,
  onClearCardFilter,
  onOpenGeneralSettings,
}: HeaderProps) {
  const menuBadgeClass = syncError
    ? 'bg-destructive'
    : catalogUpdateCount > 0
      ? 'bg-warning'
      : null;

  return (
    <header className="sticky top-0 z-30 border-b bg-canvas/85 backdrop-blur-md pt-[env(safe-area-inset-top,0px)] lg:hidden">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            id="btn-mobile-sidebar"
            variant="ghost"
            size="icon-sm"
            onClick={onOpenMobileSidebar}
            aria-label="Open navigation menu"
            className="relative -ms-1.5 text-muted-foreground hover:text-foreground"
          >
            <PanelLeft className="size-4.5" />
            {menuBadgeClass && (
              <span
                className={`absolute top-1 right-1 size-1.5 rounded-full ring-2 ring-canvas ${menuBadgeClass}`}
                aria-hidden="true"
              />
            )}
          </Button>

          <button
            type="button"
            onClick={onClearCardFilter}
            className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark />
            <span className="truncate font-heading text-[0.95rem] font-semibold tracking-[-0.02em] text-foreground">
              Card Ledger
            </span>
          </button>
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          {isSimulatingDate && (
            <Badge
              variant="info"
              size="sm"
              render={<button type="button" onClick={onOpenGeneralSettings} />}
              className="font-mono"
            >
              Preview
            </Badge>
          )}

          {activeCard && (
            <button
              type="button"
              onClick={onClearCardFilter}
              aria-label={`Clear ${activeCard.short_name} filter`}
              className="inline-flex h-7 max-w-36 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-background px-2.5 text-xs font-medium text-foreground shadow-xs/5 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className="size-2 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                style={{ backgroundColor: activeCard.accent || 'var(--muted-foreground)' }}
                aria-hidden="true"
              />
              <span className="truncate">{activeCard.short_name}</span>
              <X className="size-3 shrink-0 text-muted-foreground" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
