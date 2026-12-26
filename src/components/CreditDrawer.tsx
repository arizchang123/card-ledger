import { type FormEvent, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type {
  Card,
  Credit,
  CreditFrequency,
  CreditStatusItem,
  ResetBasis,
  TrackingMode,
} from '../types';
import {
  computeAnnualizedValue,
  formatCurrency,
  formatShortDate,
  resolveAllowanceForPeriod,
  roundCents,
} from '../lib/periods';

interface CreditDrawerProps {
  mode: 'detail' | 'create';
  item: CreditStatusItem | null;
  initialTab: 'log' | 'edit';
  defaultCardId?: string | null;
  cards: Card[];
  referenceDate: string;
  onClose: () => void;
  onOpenAddCard?: () => void;
  onLogUsage: (args: {
    creditId: string;
    periodKey: string;
    amountUsed: number;
    usedDate: string;
    note: string;
    personalValuePct: number;
  }) => Promise<void>;
  onDeleteLog: (logId: string) => Promise<void>;
  onSaveCredit: (credit: Credit, isNew: boolean) => Promise<void>;
}

export function CreditDrawer({
  mode,
  item,
  initialTab,
  defaultCardId,
  cards,
  referenceDate,
  onClose,
  onOpenAddCard,
  onLogUsage,
  onDeleteLog,
  onSaveCredit,
}: CreditDrawerProps) {
  const [tab, setTab] = useState<'log' | 'edit'>(mode === 'create' ? 'edit' : initialTab);
  const [saving, setSaving] = useState(false);

  // Log usage form state
  const [logAmount, setLogAmount] = useState<string>(
    item && item.remainingAmount > 0 ? String(item.remainingAmount) : '',
  );
  const [logDate, setLogDate] = useState<string>(referenceDate);
  const [logNote, setLogNote] = useState<string>('');

  // Edit/create credit form state
  const activeCards = cards.filter((c) => c.status === 'active');
  const [cardId, setCardId] = useState<string>(
    item?.credit.card_id ?? defaultCardId ?? activeCards[0]?.card_id ?? '',
  );
  const [name, setName] = useState<string>(item?.credit.name ?? '');
  const [category, setCategory] = useState<string>(item?.credit.category ?? 'Travel');
  const [amount, setAmount] = useState<string>(item ? String(item.credit.amount) : '15');
  const [frequency, setFrequency] = useState<CreditFrequency>(
    item?.credit.frequency ?? 'monthly',
  );
  const [resetBasis, setResetBasis] = useState<ResetBasis>(
    item?.credit.reset_basis ?? 'calendar',
  );
  const [intervalYears, setIntervalYears] = useState<string>(
    String(item?.credit.interval_years ?? 4),
  );
  const [periodOverrides, setPeriodOverrides] = useState<string>(
    item?.credit.period_overrides ?? '',
  );
  const [trackingMode, setTrackingMode] = useState<TrackingMode>(
    item?.credit.tracking_mode ?? 'track',
  );
  const [personalValuePct, setPersonalValuePct] = useState<string>(
    String(item?.credit.personal_value_pct ?? 100),
  );
  const [enrollmentRequired, setEnrollmentRequired] = useState<boolean>(
    Boolean(item?.credit.enrollment_required),
  );
  const [effectiveFrom, setEffectiveFrom] = useState<string>(
    item?.credit.effective_from ?? '',
  );
  const [effectiveTo, setEffectiveTo] = useState<string>(item?.credit.effective_to ?? '');
  const [notes, setNotes] = useState<string>(item?.credit.notes ?? '');

  // Live preview of override + annualized total while editing!
  const previewDraftCredit: Credit = {
    credit_id: item?.credit.credit_id ?? 'draft',
    card_id: cardId,
    name: name || 'Credit',
    category,
    amount: Math.max(0, Number(amount) || 0),
    frequency,
    reset_basis: resetBasis,
    interval_years: frequency === 'multi_year' ? Math.max(1, Number(intervalYears) || 4) : undefined,
    period_overrides: periodOverrides.trim() || undefined,
    tracking_mode: trackingMode,
    personal_value_pct: Math.min(100, Math.max(0, Number(personalValuePct) || 0)),
    enrollment_required: enrollmentRequired,
    effective_from: effectiveFrom || undefined,
    effective_to: effectiveTo || undefined,
    notes: notes.trim() || undefined,
  };

  const previewAnnual = computeAnnualizedValue(previewDraftCredit);
  const previewCurrentPeriod = item
    ? resolveAllowanceForPeriod(previewDraftCredit, item.period)
    : null;

  async function handleLogSubmit(e: FormEvent) {
    e.preventDefault();
    if (!item) return;
    const numeric = roundCents(Number(logAmount));
    if (!Number.isFinite(numeric) || numeric <= 0) return;

    setSaving(true);
    try {
      await onLogUsage({
        creditId: item.credit.credit_id,
        periodKey: item.period.key,
        amountUsed: numeric,
        usedDate: logDate || referenceDate,
        note: logNote.trim(),
        personalValuePct: item.credit.personal_value_pct,
      });
      setLogNote('');
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveCreditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !cardId) return;
    setSaving(true);
    try {
      const slug = name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 24);
      const id =
        mode === 'create'
          ? `${cardId}-${slug || 'credit'}-${Math.random().toString(36).slice(2, 6)}`
          : item!.credit.credit_id;

      await onSaveCredit({ ...previewDraftCredit, credit_id: id, name: name.trim() }, mode === 'create');
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'create' ? 'Add credit' : item?.credit.name}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <div className="drawer-header">
          <div>
            <h2 className="drawer-title">
              {mode === 'create' ? 'Add Credit' : item?.credit.name}
            </h2>
            <p className="drawer-subtitle">
              {mode === 'create'
                ? 'Saved to your Credits tab (or local demo store)'
                : `${item?.card.name} · ${item?.period.label} (${formatShortDate(item!.period.startDate)} – ${formatShortDate(item!.period.endDate)})`}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close drawer"
          >
            <X size={18} />
          </button>
        </div>

        {mode === 'detail' && (
          <div className="drawer-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'log'}
              className={`drawer-tab ${tab === 'log' ? 'active' : ''}`}
              onClick={() => setTab('log')}
            >
              Log & History ({item?.periodLogs.length ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'edit'}
              className={`drawer-tab ${tab === 'edit' ? 'active' : ''}`}
              onClick={() => setTab('edit')}
            >
              Customize Credit
            </button>
          </div>
        )}

        <div className="drawer-body">
          {mode === 'detail' && item && tab === 'log' ? (
            <>
              <div className="stat-grid">
                <div className="stat-box">
                  <div className="stat-box-label">Allowance</div>
                  <div className="stat-box-val">{formatCurrency(item.allowance)}</div>
                </div>
                <div className="stat-box">
                  <div className="stat-box-label">Used</div>
                  <div className="stat-box-val">{formatCurrency(item.usedAmount)}</div>
                </div>
                <div className="stat-box">
                  <div className="stat-box-label">Remaining</div>
                  <div className="stat-box-val">{formatCurrency(item.remainingAmount)}</div>
                </div>
              </div>

              {item.credit.notes && (
                <p className="field-hint" style={{ margin: 0, lineHeight: 1.5 }}>
                  {item.credit.notes}
                </p>
              )}

              <form className="form-section" onSubmit={handleLogSubmit}>
                <h3 className="form-section-title">Log Usage for {item.period.label}</h3>

                <div className="field-grid-2">
                  <div className="field">
                    <label htmlFor="log-amount">Amount ($)</label>
                    <input
                      id="log-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      className="mono"
                      value={logAmount}
                      onChange={(e) => setLogAmount(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="log-date">Date</label>
                    <input
                      id="log-date"
                      type="date"
                      required
                      className="mono"
                      value={logDate}
                      onChange={(e) => setLogDate(e.target.value)}
                    />
                  </div>
                </div>

                {item.remainingAmount > 0 && (
                  <div className="quick-amount-row">
                    <button
                      type="button"
                      className="quick-amount-btn"
                      onClick={() => setLogAmount(String(item.remainingAmount))}
                    >
                      Remaining ({formatCurrency(item.remainingAmount)})
                    </button>
                    {item.remainingAmount >= 10 && (
                      <button
                        type="button"
                        className="quick-amount-btn"
                        onClick={() => setLogAmount(String(roundCents(item.remainingAmount / 2)))}
                      >
                        Half ({formatCurrency(roundCents(item.remainingAmount / 2))})
                      </button>
                    )}
                    {item.allowance !== item.remainingAmount && (
                      <button
                        type="button"
                        className="quick-amount-btn"
                        onClick={() => setLogAmount(String(item.allowance))}
                      >
                        Full ({formatCurrency(item.allowance)})
                      </button>
                    )}
                  </div>
                )}

                <div className="field">
                  <label htmlFor="log-note">Note (optional)</label>
                  <input
                    id="log-note"
                    type="text"
                    value={logNote}
                    onChange={(e) => setLogNote(e.target.value)}
                    placeholder="e.g., Uber Eats pickup, United TravelBank…"
                  />
                </div>

                <button
                  id="btn-submit-log"
                  type="submit"
                  className="btn btn-emerald"
                  disabled={saving || !logAmount || Number(logAmount) <= 0}
                >
                  {saving ? 'Saving…' : 'Record Usage'}
                </button>
              </form>

              <div className="form-section">
                <h3 className="form-section-title">
                  Logged in {item.period.label} ({item.periodLogs.length})
                </h3>
                {item.periodLogs.length === 0 ? (
                  <p className="field-hint" style={{ margin: 0 }}>
                    No usage recorded for this cycle yet.
                  </p>
                ) : (
                  <div className="log-history-list">
                    {item.periodLogs.map((log) => (
                      <div key={log.log_id} className="log-history-item">
                        <div className="log-history-meta">
                          <span className="log-history-amount">
                            {formatCurrency(log.amount_used)} · {formatShortDate(log.used_date)}
                          </span>
                          {log.note && <span className="log-history-note">{log.note}</span>}
                        </div>
                        <button
                          type="button"
                          className="btn btn-icon btn-danger-ghost"
                          onClick={() => onDeleteLog(log.log_id)}
                          title="Delete this log entry"
                          aria-label={`Delete log of ${formatCurrency(log.amount_used)}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <form id="credit-edit-form" className="form-section" onSubmit={handleSaveCreditSubmit}>
              <div className="field-grid-2">
                <div className="field">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <label htmlFor="edit-card">Card</label>
                    {onOpenAddCard && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          onClose();
                          onOpenAddCard();
                        }}
                      >
                        + Add card
                      </button>
                    )}
                  </div>
                  {activeCards.length === 0 ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        onClose();
                        onOpenAddCard?.();
                      }}
                    >
                      No active cards — Add Card first
                    </button>
                  ) : (
                    <select
                      id="edit-card"
                      value={cardId}
                      onChange={(e) => setCardId(e.target.value)}
                      required
                    >
                      {activeCards.map((c) => (
                        <option key={c.card_id} value={c.card_id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="edit-category">Category</label>
                  <input
                    id="edit-category"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Travel, Dining, Shopping…"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="edit-name">Credit Name</label>
                <input
                  id="edit-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Uber Cash"
                />
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="edit-amount">Base Amount ($)</label>
                  <input
                    id="edit-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    className="mono"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="edit-frequency">Reset Cycle</label>
                  <select
                    id="edit-frequency"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as CreditFrequency)}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="semiannual">Semiannual (H1 / H2)</option>
                    <option value="annual">Annual</option>
                    <option value="multi_year">Multi-year</option>
                  </select>
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="edit-basis">Reset Basis</label>
                  <select
                    id="edit-basis"
                    value={resetBasis}
                    onChange={(e) => setResetBasis(e.target.value as ResetBasis)}
                  >
                    <option value="calendar">Calendar</option>
                    <option value="anniversary">Cardmember Anniversary</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="edit-mode">Tracking Mode</label>
                  <select
                    id="edit-mode"
                    value={trackingMode}
                    onChange={(e) => setTrackingMode(e.target.value as TrackingMode)}
                  >
                    <option value="track">Track actively</option>
                    <option value="autopilot">Autopilot</option>
                    <option value="ignore">Ignore / Hide</option>
                  </select>
                </div>
              </div>

              {frequency === 'multi_year' && (
                <div className="field">
                  <label htmlFor="edit-interval">Interval (Years)</label>
                  <input
                    id="edit-interval"
                    type="number"
                    min="1"
                    max="10"
                    className="mono"
                    value={intervalYears}
                    onChange={(e) => setIntervalYears(e.target.value)}
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="edit-overrides">Period Overrides (optional)</label>
                <input
                  id="edit-overrides"
                  type="text"
                  className="mono"
                  value={periodOverrides}
                  onChange={(e) => setPeriodOverrides(e.target.value)}
                  placeholder="e.g., 12=35 or Q4=100 or 2026-12=35"
                />
                <span className="field-hint highlight">
                  Annualized: {formatCurrency(previewAnnual)}/yr
                  {previewCurrentPeriod
                    ? ` · ${item!.period.label}: ${formatCurrency(previewCurrentPeriod.allowance)}${previewCurrentPeriod.overrideApplied ? ' (override)' : ''}`
                    : ''}
                </span>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="edit-personal-pct">My Valuation (%)</label>
                  <input
                    id="edit-personal-pct"
                    type="number"
                    min="0"
                    max="100"
                    className="mono"
                    value={personalValuePct}
                    onChange={(e) => setPersonalValuePct(e.target.value)}
                  />
                </div>

                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      paddingBottom: 9,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={enrollmentRequired}
                      onChange={(e) => setEnrollmentRequired(e.target.checked)}
                      style={{ width: 'auto' }}
                    />
                    <span>Enrollment required</span>
                  </label>
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="edit-effective-from">Effective From (optional)</label>
                  <input
                    id="edit-effective-from"
                    type="date"
                    className="mono"
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="edit-effective-to">Effective To (optional)</label>
                  <input
                    id="edit-effective-to"
                    type="date"
                    className="mono"
                    value={effectiveTo}
                    onChange={(e) => setEffectiveTo(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="edit-notes">Notes</label>
                <textarea
                  id="edit-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Terms, merchant rules, or personal reminders…"
                />
              </div>
            </form>
          )}
        </div>

        {(mode === 'create' || tab === 'edit') && (
          <div className="drawer-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              id="btn-save-credit"
              type="submit"
              form="credit-edit-form"
              className="btn btn-primary"
              disabled={saving || !name.trim() || !cardId}
            >
              {saving ? 'Saving…' : mode === 'create' ? 'Add Credit' : 'Save Changes'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
