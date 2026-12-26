import { Check, Plus, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { CreditStatusItem, UrgencyLevel, ValueLens } from '../types';
import { formatCurrency, formatDaysLeft, formatShortDate } from '../lib/periods';

interface CreditRowProps {
  item: CreditStatusItem;
  valueMode: ValueLens;
  hideCardName?: boolean;
  onQuickUse: (item: CreditStatusItem) => void;
  onOpenDetail: (item: CreditStatusItem, initialTab?: 'log' | 'edit') => void;
}

const FREQ_LABEL: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  semiannual: 'Semiannual',
  annual: 'Annual',
  multi_year: 'Multi-yr',
};

function urgencyBadgeVariant(level: UrgencyLevel) {
  switch (level) {
    case 'critical':
      return 'error' as const;
    case 'soon':
      return 'warning' as const;
    case 'done':
      return 'success' as const;
    case 'autopilot':
      return 'info' as const;
    default:
      return 'secondary' as const;
  }
}

export function CreditRow({
  item,
  valueMode,
  hideCardName = false,
  onQuickUse,
  onOpenDetail,
}: CreditRowProps) {
  const { credit, card, period, bucket, urgencyLevel, overrideApplied } = item;

  const isPersonal = valueMode === 'personal';
  const allowance = isPersonal ? item.personalAllowance : item.allowance;
  const used = isPersonal ? item.personalUsed : item.usedAmount;
  const remaining = isPersonal ? item.personalRemaining : item.remainingAmount;

  const isDone = bucket === 'completed';
  const isAutopilot = bucket === 'autopilot';
  const isIgnored = bucket === 'ignored';
  const isActionable = !isDone && !isAutopilot && !isIgnored;

  const fillPct = isAutopilot ? 100 : item.progressPct;
  const visibleFill = Math.max(isActionable && used === 0 ? 0 : fillPct, 0);

  const timingLabel = isDone
    ? `Resets ${formatShortDate(period.endDate)}`
    : isAutopilot
      ? 'Autopilot'
      : isIgnored
        ? 'Ignored'
        : formatDaysLeft(period.daysLeft);

  const progressFillClass = isAutopilot ? 'bg-info' : 'bg-success';

  return (
    <div
      className={cn(
        'group grid grid-cols-1 gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40 sm:px-5 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_auto] md:items-center md:gap-5',
        (isDone || isIgnored) && 'opacity-72 hover:opacity-100',
      )}
      data-credit-id={credit.credit_id}
    >
      {/* Identity column */}
      <div
        className="flex min-w-0 cursor-pointer items-stretch gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        role="button"
        tabIndex={0}
        onClick={() => onOpenDetail(item, 'log')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenDetail(item, 'log');
          }
        }}
      >
        <span
          className="my-0.5 w-1 shrink-0 rounded-full"
          style={{ backgroundColor: card.accent || 'var(--muted-foreground)' }}
          aria-hidden="true"
        />

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium tracking-[-0.01em] text-foreground">
              {credit.name}
            </span>

            {overrideApplied && (
              <Badge
                size="sm"
                variant="warning"
                className="font-mono"
                title={`Period override active (${credit.period_overrides}): base ${formatCurrency(credit.amount)} -> ${formatCurrency(item.allowance)} for ${period.label}`}
              >
                <Sparkles className="size-2.5" />
                <span>{formatCurrency(item.allowance)} override</span>
              </Badge>
            )}

            {credit.enrollment_required && isActionable && (
              <Badge
                size="sm"
                variant="outline"
                className="text-muted-foreground"
                title="Requires issuer enrollment before using"
              >
                Enroll
              </Badge>
            )}

            {isPersonal && credit.personal_value_pct < 100 && (
              <Badge size="sm" variant="secondary" className="font-mono tabular-nums">
                {credit.personal_value_pct}% val
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            {!hideCardName && (
              <>
                <span className="font-medium text-foreground/80">{card.short_name}</span>
                <span aria-hidden="true" className="opacity-45">
                  ·
                </span>
              </>
            )}
            <span>{FREQ_LABEL[credit.frequency] || credit.frequency}</span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span>{period.label}</span>
            {credit.reset_basis === 'anniversary' && (
              <>
                <span aria-hidden="true" className="opacity-45">
                  ·
                </span>
                <span>Anniv</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Ledger progress & timing column */}
      <div
        className="flex cursor-pointer flex-col gap-2 pl-4 md:pl-0"
        onClick={() => onOpenDetail(item, 'log')}
        role="button"
        tabIndex={-1}
      >
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums">
            {isDone ? (
              <span className="text-[13px] font-semibold text-success-foreground">
                {formatCurrency(allowance)} used
              </span>
            ) : isAutopilot ? (
              <>
                <span className="text-[13px] font-semibold text-foreground">
                  {formatCurrency(allowance)}
                </span>
                <span className="text-xs text-muted-foreground">/ {period.key}</span>
              </>
            ) : (
              <>
                <span className="text-[13px] font-semibold text-foreground">
                  {formatCurrency(remaining)} left
                </span>
                <span className="text-xs text-muted-foreground">
                  of {formatCurrency(allowance)}
                  {used > 0 ? ` (${formatCurrency(used)} used)` : ''}
                </span>
              </>
            )}
          </div>

          <Badge
            size="sm"
            variant={urgencyBadgeVariant(urgencyLevel)}
            className="shrink-0 font-mono tabular-nums"
          >
            {timingLabel}
          </Badge>
        </div>

        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          aria-hidden="true"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-300 ease-out',
              progressFillClass,
            )}
            style={{ width: `${visibleFill}%` }}
          />
        </div>
      </div>

      {/* Quick actions column */}
      <div className="flex items-center justify-end gap-1.5 pl-4 md:pl-0">
        {isActionable ? (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onQuickUse(item)}
              title={`Mark remaining ${formatCurrency(item.remainingAmount)} as used`}
              className="flex-1 border-success/28 bg-success/8 text-success-foreground shadow-none before:hidden hover:border-success hover:bg-success hover:text-white md:flex-none dark:border-success/30 dark:bg-success/14 dark:hover:bg-success dark:hover:text-stone-950"
            >
              <Check className="size-3.5" strokeWidth={2.5} />
              <span className="text-xs font-medium tabular-nums">
                Use {formatCurrency(item.remainingAmount)}
              </span>
            </Button>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="outline"
                    onClick={() => onOpenDetail(item, 'log')}
                    aria-label={`Log partial usage for ${credit.name}`}
                  />
                }
              >
                <Plus className="size-3.5" />
              </TooltipTrigger>
              <TooltipPopup>Log partial amount, history, or edit</TooltipPopup>
            </Tooltip>
          </>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => onOpenDetail(item, isDone ? 'log' : 'edit')}
          >
            {isDone ? 'History' : 'Details'}
          </Button>
        )}
      </div>
    </div>
  );
}
