import { Check, Plus, Sparkles } from 'lucide-react';
import type { CreditStatusItem, DensityMode, ValueLens } from '../types';
import { formatCurrency, formatDaysLeft, formatShortDate } from '../lib/periods';

interface CreditRowProps {
  item: CreditStatusItem;
  valueMode: ValueLens;
  density: DensityMode;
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

export function CreditRow({
  item,
  valueMode,
  density,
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

  const timingLabel = isDone
    ? `Resets ${formatShortDate(period.endDate)}`
    : isAutopilot
      ? 'Autopilot'
      : isIgnored
        ? 'Ignored'
        : formatDaysLeft(period.daysLeft);

  return (
    <div
      className={`credit-row ${density === 'compact' ? 'compact' : ''} ${isDone || isIgnored ? 'is-done' : ''}`}
      data-credit-id={credit.credit_id}
    >
      <div
        className="credit-main"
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
          className="card-accent-bar"
          style={{ background: card.accent || 'var(--ink-muted)' }}
          aria-hidden="true"
        />

        <div className="credit-text">
          <div className="credit-title-line">
            <span className="credit-name">{credit.name}</span>
            {overrideApplied && (
              <span
                className="tag tag-override"
                title={`Period override active (${credit.period_overrides}): base ${formatCurrency(credit.amount)} -> ${formatCurrency(item.allowance)} for ${period.label}`}
              >
                <Sparkles size={10} />
                <span>
                  {formatCurrency(item.allowance)} override
                </span>
              </span>
            )}
            {credit.enrollment_required && isActionable && (
              <span className="tag tag-enroll" title="Requires issuer enrollment before using">
                Enroll
              </span>
            )}
            {isPersonal && credit.personal_value_pct < 100 && (
              <span className="tag tag-personal">{credit.personal_value_pct}% val</span>
            )}
          </div>

          <div className="credit-meta">
            {!hideCardName && (
              <>
                <span>{card.short_name}</span>
                <span className="meta-sep">·</span>
              </>
            )}
            <span>{FREQ_LABEL[credit.frequency] || credit.frequency}</span>
            <span className="meta-sep">·</span>
            <span>{period.label}</span>
            {credit.reset_basis === 'anniversary' && (
              <>
                <span className="meta-sep">·</span>
                <span>Anniv</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div
        className="credit-progress-col"
        onClick={() => onOpenDetail(item, 'log')}
        role="button"
        tabIndex={-1}
      >
        <div className="credit-amounts-line">
          <div>
            {isDone ? (
              <span className="amount-primary done">
                {formatCurrency(allowance)} used
              </span>
            ) : isAutopilot ? (
              <span className="amount-primary">
                {formatCurrency(allowance)}
                <span className="amount-of">/ {period.key}</span>
              </span>
            ) : (
              <>
                <span className="amount-primary">{formatCurrency(remaining)} left</span>
                <span className="amount-of">
                  of {formatCurrency(allowance)}
                  {used > 0 ? ` (${formatCurrency(used)} used)` : ''}
                </span>
              </>
            )}
          </div>

          <span className={`days-pill ${urgencyLevel}`}>{timingLabel}</span>
        </div>

        <div className="progress-track" aria-hidden="true">
          <div
            className={`progress-fill ${
              isAutopilot
                ? 'autopilot'
                : isActionable && (urgencyLevel === 'critical' || urgencyLevel === 'soon')
                  ? urgencyLevel
                  : ''
            }`}
            style={{ width: `${Math.max(isActionable && used === 0 ? 0 : fillPct, 0)}%` }}
          />
        </div>
      </div>

      <div className="credit-actions">
        {isActionable ? (
          <>
            <button
              type="button"
              className="btn-quick-use"
              onClick={() => onQuickUse(item)}
              title={`Mark remaining ${formatCurrency(item.remainingAmount)} as used`}
            >
              <Check size={14} strokeWidth={2.5} />
              <span>Use {formatCurrency(item.remainingAmount)}</span>
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => onOpenDetail(item, 'log')}
              title="Log partial amount, view history, or edit credit"
              aria-label={`Log partial usage for ${credit.name}`}
            >
              <Plus size={15} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onOpenDetail(item, isDone ? 'log' : 'edit')}
          >
            {isDone ? 'History' : 'Details'}
          </button>
        )}
      </div>
    </div>
  );
}
