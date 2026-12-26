import { type RefObject, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type {
  Card,
  CreditFrequency,
  GroupByMode,
  PresentationPrefs,
  QueueFilters,
  SortByMode,
} from '../types';

interface ControlBarProps {
  cards: Card[];
  prefs: PresentationPrefs;
  filters: QueueFilters;
  counts: {
    autopilot: number;
    completed: number;
    ignored: number;
  };
  referenceDate: string;
  isSimulatingDate: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onUpdatePrefs: (patch: Partial<PresentationPrefs>) => void;
  onUpdateFilters: (patch: Partial<QueueFilters>) => void;
  onChangeSimulatedDate: (dateIso: string | null) => void;
}

const GROUP_OPTIONS: { value: GroupByMode; label: string }[] = [
  { value: 'urgency', label: 'Urgency' },
  { value: 'card', label: 'Card' },
  { value: 'frequency', label: 'Cycle' },
  { value: 'flat', label: 'Flat' },
];

export function ControlBar({
  cards,
  prefs,
  filters,
  counts,
  referenceDate,
  isSimulatingDate,
  searchInputRef,
  onUpdatePrefs,
  onUpdateFilters,
  onChangeSimulatedDate,
}: ControlBarProps) {
  const [showTuning, setShowTuning] = useState(false);

  const activeCards = cards.filter((c) => c.status === 'active');

  return (
    <section className="control-bar" aria-label="Presentation and filter controls">
      <div className="control-row">
        <div className="control-group">
          <div className="segmented" role="group" aria-label="Group credits by">
            {GROUP_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                id={`group-by-${opt.value}`}
                type="button"
                className={prefs.groupBy === opt.value ? 'active' : ''}
                onClick={() => onUpdatePrefs({ groupBy: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="segmented" role="group" aria-label="Valuation lens">
            <button
              id="lens-face"
              type="button"
              className={prefs.valueMode === 'face' ? 'active' : ''}
              onClick={() => onUpdatePrefs({ valueMode: 'face' })}
              title="Show issuer face value"
            >
              Face
            </button>
            <button
              id="lens-personal"
              type="button"
              className={prefs.valueMode === 'personal' ? 'active' : ''}
              onClick={() => onUpdatePrefs({ valueMode: 'personal' })}
              title="Weight each credit by your personal valuation %"
            >
              My Value
            </button>
          </div>
        </div>

        <div className="control-group">
          <select
            id="select-sort-by"
            className="select-control"
            aria-label="Sort credits by"
            value={prefs.sortBy}
            onChange={(e) => onUpdatePrefs({ sortBy: e.target.value as SortByMode })}
          >
            <option value="expiry">Sort: Soonest expiry</option>
            <option value="remaining_desc">Sort: Highest remaining</option>
            <option value="card">Sort: Card name</option>
            <option value="progress">Sort: Lowest progress</option>
          </select>

          <div className="segmented" role="group" aria-label="Row density">
            <button
              id="density-comfortable"
              type="button"
              className={prefs.density === 'comfortable' ? 'active' : ''}
              onClick={() => onUpdatePrefs({ density: 'comfortable' })}
            >
              Comfort
            </button>
            <button
              id="density-compact"
              type="button"
              className={prefs.density === 'compact' ? 'active' : ''}
              onClick={() => onUpdatePrefs({ density: 'compact' })}
            >
              Compact
            </button>
          </div>

          <button
            id="btn-toggle-tuning"
            type="button"
            className={`btn ${showTuning || isSimulatingDate ? 'btn-primary' : ''}`}
            onClick={() => setShowTuning((v) => !v)}
            title="Tune urgency threshold or preview another date"
          >
            <SlidersHorizontal size={14} />
            <span>Tune</span>
          </button>
        </div>
      </div>

      <div className="control-row">
        <div className="control-group" style={{ flex: 1 }}>
          <div className="search-wrap">
            <Search size={14} className="search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              id="input-search"
              type="text"
              className="search-input"
              placeholder="Search credits, cards, notes… (/)"
              value={filters.search}
              onChange={(e) => onUpdateFilters({ search: e.target.value })}
            />
            {filters.search && (
              <button
                type="button"
                className="search-clear"
                onClick={() => onUpdateFilters({ search: '' })}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <select
            id="select-filter-card"
            className="select-control"
            aria-label="Filter by card"
            value={filters.cardId}
            onChange={(e) => onUpdateFilters({ cardId: e.target.value })}
          >
            <option value="all">All cards ({activeCards.length})</option>
            {activeCards.map((c) => (
              <option key={c.card_id} value={c.card_id}>
                {c.short_name}
              </option>
            ))}
          </select>

          <select
            id="select-filter-freq"
            className="select-control"
            aria-label="Filter by cycle"
            value={filters.frequency}
            onChange={(e) =>
              onUpdateFilters({ frequency: e.target.value as CreditFrequency | 'all' })
            }
          >
            <option value="all">All cycles</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="semiannual">Semiannual</option>
            <option value="annual">Annual</option>
            <option value="multi_year">Multi-year</option>
          </select>
        </div>

        <div className="control-group">
          <button
            id="toggle-autopilot"
            type="button"
            className={`toggle-chip ${prefs.showAutopilot ? 'active' : ''}`}
            onClick={() => onUpdatePrefs({ showAutopilot: !prefs.showAutopilot })}
          >
            <span>Autopilot</span>
            <span className="count">{counts.autopilot}</span>
          </button>

          <button
            id="toggle-completed"
            type="button"
            className={`toggle-chip ${prefs.showCompleted ? 'active' : ''}`}
            onClick={() => onUpdatePrefs({ showCompleted: !prefs.showCompleted })}
          >
            <span>Completed</span>
            <span className="count">{counts.completed}</span>
          </button>

          <button
            id="toggle-ignored"
            type="button"
            className={`toggle-chip ${prefs.showIgnored ? 'active' : ''}`}
            onClick={() => onUpdatePrefs({ showIgnored: !prefs.showIgnored })}
          >
            <span>Ignored</span>
            <span className="count">{counts.ignored}</span>
          </button>
        </div>
      </div>

      {showTuning && (
        <div className="tuning-panel">
          <div className="tuning-field">
            <label htmlFor="select-urgent-days">Urgent window:</label>
            <select
              id="select-urgent-days"
              className="select-control"
              value={prefs.urgentDaysThreshold}
              onChange={(e) => onUpdatePrefs({ urgentDaysThreshold: Number(e.target.value) })}
            >
              <option value={5}>≤ 5 days</option>
              <option value={7}>≤ 7 days</option>
              <option value={10}>≤ 10 days</option>
              <option value={14}>≤ 14 days</option>
              <option value={21}>≤ 21 days</option>
            </select>
          </div>

          <div className="tuning-field">
            <label htmlFor="input-preview-date">Preview date (test overrides/resets):</label>
            <input
              id="input-preview-date"
              type="date"
              value={referenceDate}
              onChange={(e) => onChangeSimulatedDate(e.target.value || null)}
            />
            {isSimulatingDate && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onChangeSimulatedDate(null)}
              >
                Reset to today
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
