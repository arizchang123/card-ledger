import { type FormEvent, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Drawer,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Frame, FramePanel } from '@/components/ui/frame';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useIsMobile } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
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
  open: boolean;
  item: CreditStatusItem | null;
  initialTab: 'log' | 'edit';
  cards: Card[];
  referenceDate: string;
  onOpenChange: (open: boolean) => void;
  onLogUsage: (args: {
    creditId: string;
    periodKey: string;
    amountUsed: number;
    usedDate: string;
    note: string;
    personalValuePct: number;
  }) => Promise<void>;
  onDeleteLog: (logId: string) => Promise<void>;
  onSaveCredit: (credit: Credit) => Promise<void>;
}

const FREQUENCY_OPTIONS: { value: CreditFrequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'semiannual', label: 'Semiannual (H1 / H2)' },
  { value: 'annual', label: 'Annual' },
  { value: 'multi_year', label: 'Multi-year' },
];

const BASIS_OPTIONS: { value: ResetBasis; label: string }[] = [
  { value: 'calendar', label: 'Calendar' },
  { value: 'anniversary', label: 'Cardmember Anniversary' },
];

const TRACKING_OPTIONS: { value: TrackingMode; label: string }[] = [
  { value: 'track', label: 'Track actively' },
  { value: 'autopilot', label: 'Autopilot' },
  { value: 'ignore', label: 'Ignore / Hide' },
];

export function CreditDrawer({
  open,
  item,
  initialTab,
  cards,
  referenceDate,
  onOpenChange,
  onLogUsage,
  onDeleteLog,
  onSaveCredit,
}: CreditDrawerProps) {
  const isMobile = useIsMobile();

  return (
    <Drawer
      open={open && Boolean(item)}
      onOpenChange={onOpenChange}
      position={isMobile ? 'bottom' : 'right'}
    >
      <DrawerPopup
        variant={isMobile ? 'default' : 'inset'}
        showBar={isMobile}
        showCloseButton={!isMobile}
        className={cn(
          isMobile
            ? '[--drawer-height:min(90dvh,760px)]'
            : 'sm:max-w-lg',
        )}
      >
        {item && (
          <CreditDrawerContent
            key={`${item.credit.credit_id}:${initialTab}:${referenceDate}:${open ? 'open' : 'closed'}`}
            item={item}
            initialTab={initialTab}
            cards={cards}
            referenceDate={referenceDate}
            onClose={() => onOpenChange(false)}
            onLogUsage={onLogUsage}
            onDeleteLog={onDeleteLog}
            onSaveCredit={onSaveCredit}
          />
        )}
      </DrawerPopup>
    </Drawer>
  );
}

interface CreditDrawerContentProps {
  item: CreditStatusItem;
  initialTab: 'log' | 'edit';
  cards: Card[];
  referenceDate: string;
  onClose: () => void;
  onLogUsage: CreditDrawerProps['onLogUsage'];
  onDeleteLog: CreditDrawerProps['onDeleteLog'];
  onSaveCredit: CreditDrawerProps['onSaveCredit'];
}

function CreditDrawerContent({
  item,
  initialTab,
  cards,
  referenceDate,
  onClose,
  onLogUsage,
  onDeleteLog,
  onSaveCredit,
}: CreditDrawerContentProps) {
  const [tab, setTab] = useState<'log' | 'edit'>(initialTab);
  const [saving, setSaving] = useState(false);

  // Log usage form state
  const [logAmount, setLogAmount] = useState<string>(
    item.remainingAmount > 0 ? String(item.remainingAmount) : '',
  );
  const [logDate, setLogDate] = useState<string>(referenceDate);
  const [logNote, setLogNote] = useState<string>('');

  // Edit credit form state
  const activeCards = useMemo(() => cards.filter((c) => c.status === 'active'), [cards]);
  const cardSelectItems = useMemo(
    () => activeCards.map((c) => ({ value: c.card_id, label: c.name })),
    [activeCards],
  );

  const [cardId, setCardId] = useState<string>(item.credit.card_id);
  const [name, setName] = useState<string>(item.credit.name);
  const [category, setCategory] = useState<string>(item.credit.category);
  const [amount, setAmount] = useState<string>(String(item.credit.amount));
  const [frequency, setFrequency] = useState<CreditFrequency>(item.credit.frequency);
  const [resetBasis, setResetBasis] = useState<ResetBasis>(item.credit.reset_basis);
  const [intervalYears, setIntervalYears] = useState<string>(
    String(item.credit.interval_years ?? 4),
  );
  const [periodOverrides, setPeriodOverrides] = useState<string>(
    item.credit.period_overrides ?? '',
  );
  const [trackingMode, setTrackingMode] = useState<TrackingMode>(item.credit.tracking_mode);
  const [personalValuePct, setPersonalValuePct] = useState<string>(
    String(item.credit.personal_value_pct),
  );
  const [enrollmentRequired, setEnrollmentRequired] = useState<boolean>(
    Boolean(item.credit.enrollment_required),
  );
  const [effectiveFrom, setEffectiveFrom] = useState<string>(item.credit.effective_from ?? '');
  const [effectiveTo, setEffectiveTo] = useState<string>(item.credit.effective_to ?? '');
  const [notes, setNotes] = useState<string>(item.credit.notes ?? '');

  // Live preview of override + annualized total while editing
  const previewDraftCredit: Credit = {
    credit_id: item.credit.credit_id,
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
  const previewCurrentPeriod = resolveAllowanceForPeriod(previewDraftCredit, item.period);

  async function handleLogSubmit(e: FormEvent) {
    e.preventDefault();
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
      await onSaveCredit({ ...previewDraftCredit, name: name.trim() });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <DrawerHeader className="gap-1.5 pb-3">
        <div className="flex items-center gap-2 pr-8">
          <span
            className="size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
            style={{ backgroundColor: item.card.accent || 'var(--muted-foreground)' }}
            aria-hidden="true"
          />
          <DrawerTitle className="truncate text-base font-semibold tracking-[-0.015em]">
            {item.credit.name}
          </DrawerTitle>
        </div>
        <DrawerDescription className="text-xs">
          {item.card.name} · {item.period.label} ({formatShortDate(item.period.startDate)} –{' '}
          {formatShortDate(item.period.endDate)})
        </DrawerDescription>

        <div className="pt-2">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as 'log' | 'edit')}
            className="w-full"
          >
            <TabsList className="w-full" size="sm">
              <TabsTab value="log">Log &amp; History ({item.periodLogs.length})</TabsTab>
              <TabsTab value="edit">Customize Credit</TabsTab>
            </TabsList>
          </Tabs>
        </div>
      </DrawerHeader>

      <DrawerPanel className="space-y-5">
        {tab === 'log' ? (
          <>
            <Frame>
              <FramePanel className="overflow-hidden p-0">
                <div className="grid grid-cols-3 gap-px bg-border">
                  <div className="bg-background px-3 py-2.5">
                    <div className="text-[11px] font-medium text-muted-foreground">Allowance</div>
                    <div className="mt-0.5 text-base font-semibold tracking-[-0.02em] tabular-nums">
                      {formatCurrency(item.allowance)}
                    </div>
                  </div>
                  <div className="bg-background px-3 py-2.5">
                    <div className="text-[11px] font-medium text-muted-foreground">Used</div>
                    <div className="mt-0.5 text-base font-semibold tracking-[-0.02em] text-success-foreground tabular-nums">
                      {formatCurrency(item.usedAmount)}
                    </div>
                  </div>
                  <div className="bg-background px-3 py-2.5">
                    <div className="text-[11px] font-medium text-muted-foreground">Remaining</div>
                    <div className="mt-0.5 text-base font-semibold tracking-[-0.02em] tabular-nums">
                      {formatCurrency(item.remainingAmount)}
                    </div>
                  </div>
                </div>
              </FramePanel>
            </Frame>

            {item.credit.notes && (
              <p className="rounded-lg border bg-muted/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                {item.credit.notes}
              </p>
            )}

            <form className="space-y-4" onSubmit={handleLogSubmit}>
              <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Log Usage for {item.period.label}
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="log-amount">Amount ($)</Label>
                  <Input
                    id="log-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    className="font-mono"
                    value={logAmount}
                    onChange={(e) => setLogAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="log-date">Date</Label>
                  <Input
                    id="log-date"
                    type="date"
                    required
                    className="font-mono"
                    value={logDate}
                    onChange={(e) => setLogDate(e.target.value)}
                  />
                </div>
              </div>

              {item.remainingAmount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="outline"
                    className="font-mono"
                    onClick={() => setLogAmount(String(item.remainingAmount))}
                  >
                    Remaining ({formatCurrency(item.remainingAmount)})
                  </Button>
                  {item.remainingAmount >= 10 && (
                    <Button
                      size="xs"
                      variant="outline"
                      className="font-mono"
                      onClick={() => setLogAmount(String(roundCents(item.remainingAmount / 2)))}
                    >
                      Half ({formatCurrency(roundCents(item.remainingAmount / 2))})
                    </Button>
                  )}
                  {item.allowance !== item.remainingAmount && (
                    <Button
                      size="xs"
                      variant="outline"
                      className="font-mono"
                      onClick={() => setLogAmount(String(item.allowance))}
                    >
                      Full ({formatCurrency(item.allowance)})
                    </Button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="log-note">Note (optional)</Label>
                <Input
                  id="log-note"
                  type="text"
                  value={logNote}
                  onChange={(e) => setLogNote(e.target.value)}
                  placeholder="e.g., Uber Eats pickup, United TravelBank…"
                />
              </div>

              <Button
                id="btn-submit-log"
                type="submit"
                loading={saving}
                disabled={saving || !logAmount || Number(logAmount) <= 0}
                className="w-full border-success bg-success text-white hover:bg-success/90 dark:text-stone-950"
              >
                {saving ? 'Saving…' : 'Record Usage'}
              </Button>
            </form>

            <div className="space-y-2.5 pt-1">
              <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Logged in {item.period.label} ({item.periodLogs.length})
              </h3>
              {item.periodLogs.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No usage recorded for this cycle yet.
                </p>
              ) : (
                <Frame>
                  <FramePanel className="overflow-hidden divide-y divide-border p-0">
                    {item.periodLogs.map((log) => (
                      <div
                        key={log.log_id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                            {formatCurrency(log.amount_used)} · {formatShortDate(log.used_date)}
                          </span>
                          {log.note && (
                            <span className="truncate text-xs text-muted-foreground">
                              {log.note}
                            </span>
                          )}
                        </div>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive-foreground"
                          onClick={() => void onDeleteLog(log.log_id)}
                          title="Delete this log entry"
                          aria-label={`Delete log of ${formatCurrency(log.amount_used)}`}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ))}
                  </FramePanel>
                </Frame>
              )}
            </div>
          </>
        ) : (
          <form id="credit-edit-form" className="space-y-4" onSubmit={handleSaveCreditSubmit}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-card">Card</Label>
                <Select
                  items={cardSelectItems}
                  value={cardId}
                  onValueChange={(v) => {
                    if (v) setCardId(v);
                  }}
                >
                  <SelectTrigger id="edit-card" className="min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {cardSelectItems.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-category">Category</Label>
                <Input
                  id="edit-category"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Travel, Dining, Shopping…"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-name">Credit Name</Label>
              <Input
                id="edit-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Uber Cash"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-amount">Base Amount ($)</Label>
                <Input
                  id="edit-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="font-mono"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-frequency">Reset Cycle</Label>
                <Select
                  items={FREQUENCY_OPTIONS}
                  value={frequency}
                  onValueChange={(v) => {
                    if (v) setFrequency(v as CreditFrequency);
                  }}
                >
                  <SelectTrigger id="edit-frequency" className="min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {FREQUENCY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-basis">Reset Basis</Label>
                <Select
                  items={BASIS_OPTIONS}
                  value={resetBasis}
                  onValueChange={(v) => {
                    if (v) setResetBasis(v as ResetBasis);
                  }}
                >
                  <SelectTrigger id="edit-basis" className="min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {BASIS_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-mode">Tracking Mode</Label>
                <Select
                  items={TRACKING_OPTIONS}
                  value={trackingMode}
                  onValueChange={(v) => {
                    if (v) setTrackingMode(v as TrackingMode);
                  }}
                >
                  <SelectTrigger id="edit-mode" className="min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {TRACKING_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            </div>

            {frequency === 'multi_year' && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-interval">Interval (Years)</Label>
                <Input
                  id="edit-interval"
                  type="number"
                  min="1"
                  max="10"
                  className="font-mono"
                  value={intervalYears}
                  onChange={(e) => setIntervalYears(e.target.value)}
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-overrides">Period Overrides (optional)</Label>
              <Input
                id="edit-overrides"
                type="text"
                className="font-mono"
                value={periodOverrides}
                onChange={(e) => setPeriodOverrides(e.target.value)}
                placeholder="e.g., 12=35 or Q4=100 or 2026-12=35"
              />
              <span className="font-mono text-xs text-success-foreground tabular-nums">
                Annualized: {formatCurrency(previewAnnual)}/yr · {item.period.label}:{' '}
                {formatCurrency(previewCurrentPeriod.allowance)}
                {previewCurrentPeriod.overrideApplied ? ' (override)' : ''}
              </span>
            </div>

            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-personal-pct">My Valuation (%)</Label>
                <Input
                  id="edit-personal-pct"
                  type="number"
                  min="0"
                  max="100"
                  className="font-mono"
                  value={personalValuePct}
                  onChange={(e) => setPersonalValuePct(e.target.value)}
                />
              </div>

              <label className="flex h-9 cursor-pointer items-center gap-2.5 text-sm text-foreground sm:h-8">
                <Checkbox
                  checked={enrollmentRequired}
                  onCheckedChange={(checked) => setEnrollmentRequired(Boolean(checked))}
                />
                <span>Enrollment required</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-effective-from">Effective From (optional)</Label>
                <Input
                  id="edit-effective-from"
                  type="date"
                  className="font-mono"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-effective-to">Effective To (optional)</Label>
                <Input
                  id="edit-effective-to"
                  type="date"
                  className="font-mono"
                  value={effectiveTo}
                  onChange={(e) => setEffectiveTo(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-notes">Notes</Label>
              <Textarea
                id="edit-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Terms, merchant rules, or personal reminders…"
              />
            </div>
          </form>
        )}
      </DrawerPanel>

      {tab === 'edit' && (
        <DrawerFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            id="btn-save-credit"
            type="submit"
            form="credit-edit-form"
            loading={saving}
            disabled={saving || !name.trim() || !cardId}
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
        </DrawerFooter>
      )}
    </>
  );
}
