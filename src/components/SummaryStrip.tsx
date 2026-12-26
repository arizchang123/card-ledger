import type { SummaryMetrics, ValueLens } from '../types';
import { formatCurrency } from '../lib/periods';

interface SummaryStripProps {
  summary: SummaryMetrics;
  valueMode: ValueLens;
  urgentDaysThreshold: number;
}

export function SummaryStrip({
  summary,
  valueMode,
  urgentDaysThreshold,
}: SummaryStripProps) {
  const remaining = valueMode === 'personal' ? summary.remainingPersonal : summary.remainingFace;
  const urgent = valueMode === 'personal' ? summary.urgentPersonal : summary.urgentFace;
  const capturedPeriod =
    valueMode === 'personal' ? summary.capturedPeriodPersonal : summary.capturedPeriodFace;
  const capturedYtd =
    valueMode === 'personal' ? summary.capturedYtdPersonal : summary.capturedYtdFace;

  const totalPeriodPool = remaining + capturedPeriod;
  const periodCapturePct =
    totalPeriodPool > 0 ? Math.min(100, Math.round((capturedPeriod / totalPeriodPool) * 100)) : 100;

  const netVsFees = capturedYtd - summary.totalAnnualFees;
  const feeOffsetPct =
    summary.totalAnnualFees > 0
      ? Math.min(100, Math.round((capturedYtd / summary.totalAnnualFees) * 100))
      : 100;

  return (
    <section className="summary-strip" aria-label="Portfolio credit summary">
      <div className="summary-cell">
        <div className="summary-label">
          <span>Remaining</span>
          <span>{valueMode === 'personal' ? 'My Val' : 'Face'}</span>
        </div>
        <div className="summary-value">{formatCurrency(remaining)}</div>
        <div className="summary-sub">
          <span className="num">
            {summary.actionableCount} active {summary.actionableCount === 1 ? 'credit' : 'credits'}
          </span>
        </div>
      </div>

      <div className="summary-cell">
        <div className="summary-label">
          <span>Expiring ≤ {urgentDaysThreshold}d</span>
        </div>
        <div
          className={`summary-value ${
            summary.urgentCount > 0 ? (urgent >= 50 ? 'urgent' : 'soon') : 'emerald'
          }`}
        >
          {summary.urgentCount > 0 ? formatCurrency(urgent) : '$0'}
        </div>
        <div className="summary-sub">
          {summary.urgentCount > 0
            ? `${summary.urgentCount} ${summary.urgentCount === 1 ? 'needs' : 'need'} attention`
            : 'Nothing expiring soon'}
        </div>
      </div>

      <div className="summary-cell">
        <div className="summary-label">
          <span>Captured This Cycle</span>
          <span className="mono">{periodCapturePct}%</span>
        </div>
        <div className="summary-value emerald">{formatCurrency(capturedPeriod)}</div>
        <div className="mini-progress-track" aria-hidden="true">
          <div className="mini-progress-fill" style={{ width: `${periodCapturePct}%` }} />
        </div>
      </div>

      <div className="summary-cell">
        <div className="summary-label">
          <span>YTD vs. Annual Fees</span>
          <span className="mono">{feeOffsetPct}%</span>
        </div>
        <div className={`summary-value ${netVsFees >= 0 ? 'emerald' : ''}`}>
          {formatCurrency(capturedYtd)}
        </div>
        <div className="summary-sub">
          <span className="num">
            of {formatCurrency(summary.totalAnnualFees)} AF ({netVsFees >= 0 ? '+' : ''}
            {formatCurrency(netVsFees)})
          </span>
        </div>
      </div>
    </section>
  );
}
