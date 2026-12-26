export type CreditFrequency =
  | 'monthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'multi_year';

export type ResetBasis = 'calendar' | 'anniversary';

export type TrackingMode = 'track' | 'autopilot' | 'ignore';

export type CardStatus = 'active' | 'closed' | 'downgraded';

export interface Card {
  card_id: string;
  name: string;
  short_name: string;
  issuer: string;
  /** Optional owner label preserved for Sheet compatibility; not shown in the UI. */
  owner?: string;
  status: CardStatus;
  /** YYYY-MM-DD account open date (used for anniversary-based resets). */
  open_date: string;
  annual_fee: number;
  /** Optional 1-12 month when the annual fee typically posts. */
  af_due_month?: number;
  /** Subtle muted card accent hex for visual swatching. */
  accent?: string;
  notes?: string;
  /** Optional reference to a bundled cardCatalog.json entry for perk/fee update checks. */
  catalog_id?: string;
}

export interface Credit {
  credit_id: string;
  card_id: string;
  name: string;
  category: string;
  /** Base allowance per period (in USD). */
  amount: number;
  frequency: CreditFrequency;
  reset_basis: ResetBasis;
  /** Used when frequency === 'multi_year' (e.g., 4 for Global Entry). */
  interval_years?: number;
  /**
   * Per-period override string, e.g. "12=35" (December is $35 instead of $15),
   * "Q4=100", "H2=75", or exact period keys like "2026-12=35".
   */
  period_overrides?: string;
  tracking_mode: TrackingMode;
  /** 0-100 percentage reflecting personal valuation vs face value. */
  personal_value_pct: number;
  enrollment_required?: boolean;
  /** Optional YYYY-MM-DD start date when this benefit became active. */
  effective_from?: string;
  /** Optional YYYY-MM-DD end date if the benefit was discontinued or replaced. */
  effective_to?: string;
  notes?: string;
}

export interface UsageLog {
  log_id: string;
  credit_id: string;
  /** YYYY-MM-DD */
  used_date: string;
  /** Period identifier such as "2026-12", "2026-Q4", "2026-H2", "2026", "ANNIV-2026". */
  period_key: string;
  amount_used: number;
  personal_value?: number;
  note?: string;
  created_at: string;
}

export interface PeriodWindow {
  key: string;
  label: string;
  /** Recurring slot token for override matching: "1".."12", "Q1".."Q4", "H1".."H2", or "ANNUAL". */
  slotKey: string;
  startDate: string;
  endDate: string;
  /** Inclusive calendar days left until endDate (0 means expires today). */
  daysLeft: number;
  totalDays: number;
  elapsedPct: number;
}

export type QueueBucket =
  | 'urgent'
  | 'this_month'
  | 'upcoming'
  | 'autopilot'
  | 'completed'
  | 'ignored';

export type UrgencyLevel =
  | 'critical'
  | 'soon'
  | 'normal'
  | 'done'
  | 'autopilot'
  | 'ignored';

export interface CreditStatusItem {
  credit: Credit;
  card: Card;
  period: PeriodWindow;
  allowance: number;
  overrideApplied: boolean;
  annualAllowance: number;
  usedAmount: number;
  remainingAmount: number;
  progressPct: number;
  personalAllowance: number;
  personalUsed: number;
  personalRemaining: number;
  ytdUsedAmount: number;
  ytdPersonalUsed: number;
  periodLogs: UsageLog[];
  bucket: QueueBucket;
  urgencyLevel: UrgencyLevel;
}

export type GroupByMode = 'urgency' | 'card' | 'frequency' | 'flat';
export type SortByMode = 'expiry' | 'remaining_desc' | 'card' | 'progress';
export type ValueLens = 'face' | 'personal';
export type ThemeMode = 'system' | 'light' | 'dark';

export interface PresentationPrefs {
  groupBy: GroupByMode;
  sortBy: SortByMode;
  valueMode: ValueLens;
  urgentDaysThreshold: number;
  showAutopilot: boolean;
  showCompleted: boolean;
  showIgnored: boolean;
  theme: ThemeMode;
  sidebarCollapsed: boolean;
}

export interface QueueFilters {
  search: string;
  cardId: string;
  frequency: CreditFrequency | 'all';
}

export interface SyncConfig {
  endpointUrl: string;
  secret: string;
  sheetTitle?: string;
  lastSyncedAt?: string;
}

export interface LedgerSnapshot {
  cards: Card[];
  credits: Credit[];
  usageLogs: UsageLog[];
  updatedAt: string;
  sheetTitle?: string;
}

export interface SummaryMetrics {
  actionableCount: number;
  urgentCount: number;
  completedCount: number;
  autopilotCount: number;
  remainingFace: number;
  remainingPersonal: number;
  urgentFace: number;
  urgentPersonal: number;
  capturedPeriodFace: number;
  capturedPeriodPersonal: number;
  capturedYtdFace: number;
  capturedYtdPersonal: number;
  totalAnnualFees: number;
}

export interface CreditGroup {
  id: string;
  title: string;
  subtitle?: string;
  accent?: string;
  items: CreditStatusItem[];
  remainingFace: number;
  remainingPersonal: number;
  cardMeta?: {
    annualFee: number;
    ytdFace: number;
    ytdPersonal: number;
    afDueMonth?: number;
  };
}

export interface CatalogCreditTemplate {
  template_id: string;
  name: string;
  category: string;
  amount: number;
  frequency: CreditFrequency;
  reset_basis: ResetBasis;
  interval_years?: number;
  period_overrides?: string;
  default_tracking_mode: TrackingMode;
  default_personal_value_pct: number;
  enrollment_required?: boolean;
  effective_from?: string;
  effective_to?: string;
  match_keywords?: string[];
  notes?: string;
}

export interface RetiredCatalogCredit {
  template_id: string;
  name: string;
  ended_on: string;
  match_keywords?: string[];
  note?: string;
}

export interface CatalogCard {
  catalog_id: string;
  default_card_id: string;
  name: string;
  short_name: string;
  issuer: string;
  annual_fee: number;
  accent: string;
  aliases?: string[];
  source_url: string;
  last_verified: string;
  notes?: string;
  credits: CatalogCreditTemplate[];
  retired_credits?: RetiredCatalogCredit[];
}

export interface CardCatalog {
  schemaVersion: number;
  catalogVersion: string;
  lastAudited: string;
  cards: CatalogCard[];
}

export interface CatalogCreditChange {
  existing: Credit;
  template: CatalogCreditTemplate;
  changedFields: string[];
}

export interface CatalogRetiredMatch {
  existing: Credit;
  retired: RetiredCatalogCredit;
}

export interface CardCatalogDiff {
  card: Card;
  catalogCard: CatalogCard;
  annualFeeChange?: {
    current: number;
    latest: number;
  };
  updatedCredits: CatalogCreditChange[];
  newCredits: CatalogCreditTemplate[];
  retiredCredits: CatalogRetiredMatch[];
  totalChanges: number;
}

