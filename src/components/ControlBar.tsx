import { type RefObject, useMemo, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Frame, FramePanel } from '@/components/ui/frame';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Kbd } from '@/components/ui/kbd';
import { Label } from '@/components/ui/label';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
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

const SORT_ITEMS: { value: SortByMode; label: string }[] = [
  { value: 'expiry', label: 'Sort: Soonest expiry' },
  { value: 'remaining_desc', label: 'Sort: Highest remaining' },
  { value: 'card', label: 'Sort: Card name' },
  { value: 'progress', label: 'Sort: Lowest progress' },
];

const FREQUENCY_ITEMS: { value: CreditFrequency | 'all'; label: string }[] = [
  { value: 'all', label: 'All cycles' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'semiannual', label: 'Semiannual' },
  { value: 'annual', label: 'Annual' },
  { value: 'multi_year', label: 'Multi-year' },
];

const URGENT_DAY_ITEMS = [
  { value: '5', label: '≤ 5 days' },
  { value: '7', label: '≤ 7 days' },
  { value: '10', label: '≤ 10 days' },
  { value: '14', label: '≤ 14 days' },
  { value: '21', label: '≤ 21 days' },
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

  const activeCards = useMemo(() => cards.filter((c) => c.status === 'active'), [cards]);

  const cardFilterItems = useMemo(
    () => [
      { value: 'all', label: `All cards (${activeCards.length})` },
      ...activeCards.map((c) => ({ value: c.card_id, label: c.short_name })),
    ],
    [activeCards],
  );

  return (
    <section className="flex flex-col gap-2.5" aria-label="Presentation and filter controls">
      {/* Row 1: Group, Valuation Lens, Sort, Tune */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SegmentedControl
            size="sm"
            role="group"
            aria-label="Group credits by"
            className="w-full sm:w-fit"
          >
            {GROUP_OPTIONS.map((opt) => (
              <SegmentedControlItem
                key={opt.value}
                id={`group-by-${opt.value}`}
                data-checked={prefs.groupBy === opt.value ? '' : undefined}
                aria-pressed={prefs.groupBy === opt.value}
                onClick={() => onUpdatePrefs({ groupBy: opt.value })}
                className="flex-1 text-xs sm:flex-none sm:text-sm"
              >
                {opt.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>

          <SegmentedControl
            size="sm"
            role="group"
            aria-label="Valuation lens"
            className="hidden sm:flex"
          >
            <SegmentedControlItem
              id="lens-face"
              data-checked={prefs.valueMode === 'face' ? '' : undefined}
              aria-pressed={prefs.valueMode === 'face'}
              onClick={() => onUpdatePrefs({ valueMode: 'face' })}
              title="Show issuer face value"
            >
              Face
            </SegmentedControlItem>
            <SegmentedControlItem
              id="lens-personal"
              data-checked={prefs.valueMode === 'personal' ? '' : undefined}
              aria-pressed={prefs.valueMode === 'personal'}
              onClick={() => onUpdatePrefs({ valueMode: 'personal' })}
              title="Weight each credit by your personal valuation %"
            >
              My Value
            </SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            size="sm"
            role="group"
            aria-label="Valuation lens"
            className="shrink-0 sm:hidden"
          >
            <SegmentedControlItem
              data-checked={prefs.valueMode === 'face' ? '' : undefined}
              aria-pressed={prefs.valueMode === 'face'}
              onClick={() => onUpdatePrefs({ valueMode: 'face' })}
              className="text-xs"
              title="Show issuer face value"
            >
              Face
            </SegmentedControlItem>
            <SegmentedControlItem
              data-checked={prefs.valueMode === 'personal' ? '' : undefined}
              aria-pressed={prefs.valueMode === 'personal'}
              onClick={() => onUpdatePrefs({ valueMode: 'personal' })}
              className="text-xs"
              title="Weight each credit by your personal valuation %"
            >
              My Val
            </SegmentedControlItem>
          </SegmentedControl>

          <Select
            items={SORT_ITEMS}
            value={prefs.sortBy}
            onValueChange={(value) => {
              if (value) onUpdatePrefs({ sortBy: value as SortByMode });
            }}
          >
            <SelectTrigger
              id="select-sort-by"
              size="sm"
              aria-label="Sort credits by"
              className="min-w-0 flex-1 text-xs sm:w-auto sm:min-w-42 sm:flex-none sm:text-sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {SORT_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>

          <Button
            id="btn-toggle-tuning"
            size="sm"
            variant={showTuning || isSimulatingDate ? 'default' : 'outline'}
            onClick={() => setShowTuning((v) => !v)}
            title="Tune urgency threshold or preview another date"
            className="shrink-0"
          >
            <SlidersHorizontal className="size-3.5" />
            <span className="hidden sm:inline">Tune</span>
            {isSimulatingDate && (
              <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {/* Row 2: Search, Card/Cycle filters, Visibility toggles */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <InputGroup className="min-w-52 flex-1 sm:max-w-sm">
            <InputGroupAddon align="inline-start">
              <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              ref={searchInputRef}
              id="input-search"
              size="sm"
              type="text"
              placeholder="Search credits, cards, notes…"
              value={filters.search}
              onChange={(e) => onUpdateFilters({ search: e.target.value })}
            />
            <InputGroupAddon align="inline-end">
              {filters.search ? (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => onUpdateFilters({ search: '' })}
                  aria-label="Clear search"
                >
                  <X className="size-3" />
                </Button>
              ) : (
                <Kbd className="hidden sm:inline-flex">/</Kbd>
              )}
            </InputGroupAddon>
          </InputGroup>

          <div className="flex flex-1 items-center gap-2 sm:flex-none">
            <Select
              items={cardFilterItems}
              value={filters.cardId}
              onValueChange={(value) => {
                if (value) onUpdateFilters({ cardId: value });
              }}
            >
              <SelectTrigger
                id="select-filter-card"
                size="sm"
                aria-label="Filter by card"
                className="min-w-0 flex-1 sm:w-auto sm:min-w-34"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                {cardFilterItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>

            <Select
              items={FREQUENCY_ITEMS}
              value={filters.frequency}
              onValueChange={(value) => {
                if (value) onUpdateFilters({ frequency: value as CreditFrequency | 'all' });
              }}
            >
              <SelectTrigger
                id="select-filter-freq"
                size="sm"
                aria-label="Filter by cycle"
                className="min-w-0 flex-1 sm:w-auto sm:min-w-30"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                {FREQUENCY_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <FilterToggleChip
            id="toggle-autopilot"
            label="Autopilot"
            count={counts.autopilot}
            active={prefs.showAutopilot}
            onClick={() => onUpdatePrefs({ showAutopilot: !prefs.showAutopilot })}
          />
          <FilterToggleChip
            id="toggle-completed"
            label="Completed"
            count={counts.completed}
            active={prefs.showCompleted}
            onClick={() => onUpdatePrefs({ showCompleted: !prefs.showCompleted })}
          />
          <FilterToggleChip
            id="toggle-ignored"
            label="Ignored"
            count={counts.ignored}
            active={prefs.showIgnored}
            onClick={() => onUpdatePrefs({ showIgnored: !prefs.showIgnored })}
          />
        </div>
      </div>

      {showTuning && (
        <Frame>
          <FramePanel className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Label htmlFor="select-urgent-days" className="text-xs text-muted-foreground">
                Urgent window
              </Label>
              <Select
                items={URGENT_DAY_ITEMS}
                value={String(prefs.urgentDaysThreshold)}
                onValueChange={(value) => {
                  if (value) onUpdatePrefs({ urgentDaysThreshold: Number(value) });
                }}
              >
                <SelectTrigger id="select-urgent-days" size="sm" className="w-28 min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup alignItemWithTrigger={false}>
                  {URGENT_DAY_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Label htmlFor="input-preview-date" className="text-xs text-muted-foreground">
                Preview date
              </Label>
              <Input
                id="input-preview-date"
                size="sm"
                type="date"
                className="w-40 font-mono text-xs"
                value={referenceDate}
                onChange={(e) => onChangeSimulatedDate(e.target.value || null)}
              />
              {isSimulatingDate && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => onChangeSimulatedDate(null)}
                >
                  Reset to today
                </Button>
              )}
            </div>
          </FramePanel>
        </Frame>
      )}
    </section>
  );
}

function FilterToggleChip({
  id,
  label,
  count,
  active,
  onClick,
}: {
  id: string;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      id={id}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-[background-color,border-color,color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-canvas sm:h-7',
        active
          ? 'border-foreground/18 bg-foreground/6 text-foreground shadow-xs/5 dark:border-foreground/22 dark:bg-foreground/10'
          : 'border-transparent bg-transparent text-muted-foreground hover:border-input hover:bg-background/80 hover:text-foreground',
      )}
    >
      <span
        className={cn(
          'size-1.5 rounded-full transition-colors',
          active ? 'bg-foreground' : 'bg-muted-foreground/35',
        )}
        aria-hidden="true"
      />
      <span>{label}</span>
      <span
        className={cn(
          'rounded px-1 py-0.5 font-mono text-[10px] leading-none tabular-nums',
          active ? 'bg-background/80 text-foreground dark:bg-background/60' : 'bg-muted text-muted-foreground',
        )}
      >
        {count}
      </span>
    </button>
  );
}
