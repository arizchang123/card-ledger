import { Frame, FramePanel } from '@/components/ui/frame';
import { Progress, ProgressIndicator, ProgressTrack } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import type { Card, SummaryMetrics, ValueLens } from '../types';
import { formatCurrency } from '../lib/periods';

interface SummaryStripProps {
  summary: SummaryMetrics;
  valueMode: ValueLens;
  urgentDaysThreshold: number;
  selectedCard?: Card | null;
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

  return (
    <section
      aria-label={selectedCard ? `${selectedCard.name} credit summary` : 'Portfolio credit summary'}
    >
      <Frame>
        <FramePanel className="overflow-hidden p-0">
          <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
            <div className="flex flex-col justify-between gap-1.5 bg-background px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium tracking-[0.02em] text-muted-foreground">
                  Remaining
                </span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                  {valueMode === 'personal' ? 'My Val' : 'Face'}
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

            <div className="flex flex-col justify-between gap-1.5 bg-background px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium tracking-[0.02em] text-muted-foreground">
                  Expiring ≤ {urgentDaysThreshold}d
                </span>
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

            <div className="flex flex-col justify-between gap-1.5 bg-background px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium tracking-[0.02em] text-muted-foreground">
                  Captured Cycle
                </span>
                <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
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
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium tracking-[0.02em] text-muted-foreground">
                  {selectedCard ? 'YTD vs. Fee' : 'YTD vs. Fees'}
                </span>
                <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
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
