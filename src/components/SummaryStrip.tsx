import { useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Frame, FramePanel } from '@/components/ui/frame';
import { Progress, ProgressIndicator, ProgressTrack } from '@/components/ui/progress';
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { Card, SummaryMetrics, ValueLens } from '../types';
import { formatCurrency } from '../lib/periods';

interface SummaryStripProps {
  summary: SummaryMetrics;
  valueMode: ValueLens;
  urgentDaysThreshold: number;
  selectedCard?: Card | null;
}

interface MetricInfoTooltipProps {
  label: string;
  description: string;
  detail: string;
}

function MetricInfoTooltip({ label, description, detail }: MetricInfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const openedByHoverRef = useRef(false);
  const tooltipId = useId();

  return (
    <Tooltip
      open={open}
      onOpenChange={(nextOpen, eventDetails) => {
        openedByHoverRef.current = nextOpen && eventDetails.reason === 'trigger-hover';
        setOpen(nextOpen);
      }}
    >
      <TooltipTrigger
        type="button"
        delay={150}
        closeOnClick={false}
        aria-label={`Explain ${label}`}
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => {
          if (!open) {
            openedByHoverRef.current = false;
            setOpen(true);
          } else if (!openedByHoverRef.current) {
            setOpen(false);
          }
        }}
        className="relative inline-flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground/65 transition-colors outline-none before:absolute before:-inset-1.5 before:content-[''] hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:text-foreground"
      >
        <Info className="size-3" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipPopup
        id={tooltipId}
        role="tooltip"
        side="top"
        sideOffset={6}
        className="max-w-64 text-left text-pretty shadow-lg/10"
      >
        <div className="space-y-1 px-1 py-1.5">
          <p className="m-0 text-[11px] font-semibold tracking-[0.01em] text-popover-foreground">
            {label}
          </p>
          <p className="m-0 text-[11px] leading-relaxed text-popover-foreground/90">
            {description}
          </p>
          <p className="m-0 text-[11px] leading-relaxed text-muted-foreground tabular-nums">
            {detail}
          </p>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

export function SummaryStrip({
  summary,
  valueMode,
  urgentDaysThreshold,
  selectedCard = null,
}: SummaryStripProps) {
  const remaining = valueMode === 'personal' ? summary.remainingPersonal : summary.remainingFace;
  const urgent = valueMode === 'personal' ? summary.urgentPersonal : summary.urgentFace;
  const capturedPeriod =
    valueMode === 'personal' ? summary.capturedPeriodPersonal : summary.capturedPeriodFace;
  const capturedYtd =
    valueMode === 'personal' ? summary.capturedYtdPersonal : summary.capturedYtdFace;

  const totalPeriodPool = remaining + capturedPeriod;
  const hasCycleCredits = totalPeriodPool > 0;
  const periodCapturePct = hasCycleCredits
    ? Math.min(100, Math.round((capturedPeriod / totalPeriodPool) * 100))
    : 0;

  const hasAnnualFee = summary.totalAnnualFees > 0;
  const netVsFees = capturedYtd - summary.totalAnnualFees;
  const feeOffsetPct = hasAnnualFee
    ? Math.min(100, Math.round((capturedYtd / summary.totalAnnualFees) * 100))
    : null;

  const lensLabel = valueMode === 'personal' ? 'My Val' : 'Face';
  const expiringLabel = `Expiring ≤ ${urgentDaysThreshold}d`;
  const ytdLabel = selectedCard ? 'YTD vs. Fee' : 'YTD vs. Fees';

  const remainingDescription =
    valueMode === 'personal'
      ? 'Unclaimed value left across active credits in their current cycles, weighted by your personal value %.'
      : 'Unclaimed face value left across active credits in their current cycles.';
  const remainingDetail = `Excludes completed, autopilot, and ignored credits. The ${lensLabel} lens applies to all four totals.`;

  const expiringDescription = `Unused ${
    valueMode === 'personal' ? 'personal value' : 'balance'
  } on active credits whose current cycle resets within ${urgentDaysThreshold} days.`;
  const expiringDetail = `Excludes completed, autopilot, and ignored credits. Adjust the ${urgentDaysThreshold}-day window in Settings.`;

  const capturedCycleDescription =
    "Value captured so far in each credit's current active cycle (monthly, quarterly, semiannual, annual, or multi-year).";
  const autopilotSuffix = summary.autopilotCount > 0 ? ` (${summary.autopilotCount})` : '';
  const capturedCycleDetail = hasCycleCredits
    ? `${periodCapturePct}% = ${formatCurrency(capturedPeriod)} of ${formatCurrency(totalPeriodPool)} available this cycle. Includes autopilot credits${autopilotSuffix} automatically; excludes ignored.`
    : 'Includes autopilot credits automatically; excludes ignored credits.';

  const ytdValuePhrase = valueMode === 'personal' ? 'personal value' : 'credit value';
  const ytdDescription = hasAnnualFee
    ? `Total ${ytdValuePhrase} logged this calendar year across past and current cycles, compared against ${
        selectedCard ? "this card's annual fee" : 'combined annual fees'
      } (AF).`
    : `Total ${ytdValuePhrase} logged this calendar year across past and current cycles. ${
        selectedCard ? 'This card has' : 'Active cards have'
      } no annual fee.`;
  const ytdDetail = hasAnnualFee
    ? 'Top-right % shows fee offset (capped at 100%); parentheses show net value above or below AF. Counts logged usage only; excludes ignored.'
    : 'Counts logged usage only; excludes ignored credits.';

  return (
    <section
      aria-label={selectedCard ? `${selectedCard.name} credit summary` : 'Portfolio credit summary'}
    >
      <Frame>
        <FramePanel className="overflow-hidden p-0">
          <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
            <div className="flex flex-col justify-between gap-1.5 bg-background px-3.5 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-[11px] font-medium tracking-normal text-muted-foreground sm:tracking-[0.02em]">
                    Remaining
                  </span>
                  <MetricInfoTooltip
                    label="Remaining"
                    description={remainingDescription}
                    detail={remainingDetail}
                  />
                </div>
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                  {lensLabel}
                </span>
              </div>
              <div className="text-2xl font-semibold tracking-[-0.03em] text-foreground tabular-nums sm:text-[1.7rem]">
                {formatCurrency(remaining)}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                {summary.actionableCount} active{' '}
                {summary.actionableCount === 1 ? 'credit' : 'credits'}
              </div>
            </div>

            <div className="flex flex-col justify-between gap-1.5 bg-background px-3.5 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-[11px] font-medium tracking-normal text-muted-foreground sm:tracking-[0.02em]">
                    {expiringLabel}
                  </span>
                  <MetricInfoTooltip
                    label={expiringLabel}
                    description={expiringDescription}
                    detail={expiringDetail}
                  />
                </div>
              </div>
              <div
                className={cn(
                  'text-2xl font-semibold tracking-[-0.03em] tabular-nums sm:text-[1.7rem]',
                  summary.urgentCount > 0
                    ? urgent >= 50
                      ? 'text-destructive-foreground'
                      : 'text-warning-foreground'
                    : 'text-success-foreground',
                )}
              >
                {summary.urgentCount > 0 ? formatCurrency(urgent) : '$0'}
              </div>
              <div className="text-xs text-muted-foreground">
                {summary.urgentCount > 0
                  ? `${summary.urgentCount} ${summary.urgentCount === 1 ? 'needs' : 'need'} attention`
                  : 'Nothing expiring soon'}
              </div>
            </div>

            <div className="flex flex-col justify-between gap-1.5 bg-background px-3.5 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-[11px] font-medium tracking-normal text-muted-foreground sm:tracking-[0.02em]">
                    Captured Cycle
                  </span>
                  <MetricInfoTooltip
                    label="Captured Cycle"
                    description={capturedCycleDescription}
                    detail={capturedCycleDetail}
                  />
                </div>
                <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
                  {hasCycleCredits ? `${periodCapturePct}%` : '—'}
                </span>
              </div>
              <div
                className={cn(
                  'text-2xl font-semibold tracking-[-0.03em] tabular-nums sm:text-[1.7rem]',
                  hasCycleCredits ? 'text-success-foreground' : 'text-foreground',
                )}
              >
                {formatCurrency(capturedPeriod)}
              </div>
              <Progress value={periodCapturePct} className="pt-1" aria-label="Cycle capture progress">
                <ProgressTrack className="h-1.5 bg-muted">
                  <ProgressIndicator className="rounded-full bg-success" />
                </ProgressTrack>
              </Progress>
            </div>

            <div className="flex flex-col justify-between gap-1.5 bg-background px-3.5 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-[11px] font-medium tracking-normal text-muted-foreground sm:tracking-[0.02em]">
                    {ytdLabel}
                  </span>
                  <MetricInfoTooltip
                    label={ytdLabel}
                    description={ytdDescription}
                    detail={ytdDetail}
                  />
                </div>
                <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
                  {feeOffsetPct !== null ? `${feeOffsetPct}%` : 'No AF'}
                </span>
              </div>
              <div
                className={cn(
                  'text-2xl font-semibold tracking-[-0.03em] tabular-nums sm:text-[1.7rem]',
                  hasAnnualFee
                    ? netVsFees >= 0
                      ? 'text-success-foreground'
                      : 'text-foreground'
                    : capturedYtd > 0
                      ? 'text-success-foreground'
                      : 'text-foreground',
                )}
              >
                {formatCurrency(capturedYtd)}
              </div>
              <div className="text-[11px] leading-tight text-muted-foreground tabular-nums sm:text-xs">
                {hasAnnualFee ? (
                  <>
                    of {formatCurrency(summary.totalAnnualFees)} AF ({netVsFees >= 0 ? '+' : ''}
                    {formatCurrency(netVsFees)})
                  </>
                ) : (
                  'No annual fee'
                )}
              </div>
            </div>
          </div>
        </FramePanel>
      </Frame>
    </section>
  );
}
