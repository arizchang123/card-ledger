import type {
  Card,
  Credit,
  CreditFrequency,
  CreditGroup,
  CreditStatusItem,
  PeriodWindow,
  PresentationPrefs,
  QueueBucket,
  QueueFilters,
  SummaryMetrics,
  UrgencyLevel,
  UsageLog,
} from '../types';

const MS_PER_DAY = 86_400_000;

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export function parseIsoDate(iso: string): DateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((iso || '').trim());
  if (!match) {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
    };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function formatIsoDate(parts: DateParts): string {
  const y = String(parts.year).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(now: Date = new Date()): string {
  return formatIsoDate({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toUtcMs(iso: string): number {
  const { year, month, day } = parseIsoDate(iso);
  return Date.UTC(year, month - 1, day);
}

/** Signed difference in whole calendar days: (toIso - fromIso). */
export function diffDays(fromIso: string, toIso: string): number {
  return Math.round((toUtcMs(toIso) - toUtcMs(fromIso)) / MS_PER_DAY);
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(toUtcMs(iso) + days * MS_PER_DAY);
  return formatIsoDate({
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  });
}

export function addYearsClamped(parts: DateParts, deltaYears: number): DateParts {
  const targetYear = parts.year + deltaYears;
  const maxDay = daysInMonth(targetYear, parts.month);
  return {
    year: targetYear,
    month: parts.month,
    day: Math.min(parts.day, maxDay),
  };
}

export function formatShortDate(iso: string): string {
  const { month, day } = parseIsoDate(iso);
  return `${MONTH_SHORT[month - 1]} ${day}`;
}

export function formatFullDate(iso: string): string {
  const trimmed = (iso || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return trimmed;
  }
  return `${MONTH_SHORT[month - 1]} ${day}, ${year}`;
}

/**
 * Parses a human-friendly override spec such as:
 *   "12=35"
 *   "12=35, 6=25"
 *   "dec:35; Q4=100; 2026-12=40"
 */
export function parsePeriodOverrides(raw?: string): Map<string, number> {
  const map = new Map<string, number>();
  if (!raw || !raw.trim()) return map;

  const trimmed = raw.trim();
  // Also accept raw JSON objects if someone typed {"12": 35} in Sheets.
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        const num = Number(v);
        if (Number.isFinite(num) && num >= 0) {
          map.set(normalizeOverrideKey(k), num);
        }
      }
      return map;
    } catch {
      // Fall through to token parser.
    }
  }

  const tokens = trimmed.split(/[,;\n]+/);
  for (const token of tokens) {
    const clean = token.trim();
    if (!clean) continue;
    const sepIndex = clean.search(/[=:]/);
    if (sepIndex <= 0) continue;
    const keyPart = clean.slice(0, sepIndex).trim();
    const valPart = clean
      .slice(sepIndex + 1)
      .trim()
      .replace(/^\$/, '');
    const amount = Number(valPart);
    if (!keyPart || !Number.isFinite(amount) || amount < 0) continue;
    map.set(normalizeOverrideKey(keyPart), amount);
  }

  return map;
}

function normalizeOverrideKey(rawKey: string): string {
  const k = rawKey.trim().toLowerCase();
  if (k in MONTH_NAME_TO_NUM) {
    return String(MONTH_NAME_TO_NUM[k]);
  }
  // Numeric month 01..12 -> "1".."12"
  if (/^0?[1-9]$|^1[0-2]$/.test(k)) {
    return String(Number(k));
  }
  return k.toUpperCase();
}

export function resolveAllowanceForPeriod(
  credit: Credit,
  period: Pick<PeriodWindow, 'key' | 'slotKey'>,
): { allowance: number; overrideApplied: boolean } {
  const overrides = parsePeriodOverrides(credit.period_overrides);
  const exactKey = period.key.toUpperCase();
  if (overrides.has(exactKey)) {
    const allowance = overrides.get(exactKey)!;
    return { allowance, overrideApplied: allowance !== credit.amount };
  }
  const slotKey = period.slotKey.toUpperCase();
  if (overrides.has(slotKey)) {
    const allowance = overrides.get(slotKey)!;
    return { allowance, overrideApplied: allowance !== credit.amount };
  }
  return { allowance: credit.amount, overrideApplied: false };
}

export function computeAnnualizedValue(credit: Credit): number {
  const overrides = parsePeriodOverrides(credit.period_overrides);
  const lookup = (slot: string) => overrides.get(slot) ?? credit.amount;

  switch (credit.frequency) {
    case 'monthly': {
      let sum = 0;
      for (let m = 1; m <= 12; m += 1) {
        sum += lookup(String(m));
      }
      return roundCents(sum);
    }
    case 'quarterly': {
      let sum = 0;
      for (let q = 1; q <= 4; q += 1) {
        sum += lookup(`Q${q}`);
      }
      return roundCents(sum);
    }
    case 'semiannual':
      return roundCents(lookup('H1') + lookup('H2'));
    case 'annual':
      return roundCents(lookup('ANNUAL'));
    case 'multi_year': {
      const years = Math.max(1, credit.interval_years || 4);
      return roundCents(credit.amount / years);
    }
  }
}

export function isCreditActiveOnDate(credit: Credit, dateIso: string): boolean {
  if (credit.effective_from && dateIso < credit.effective_from) {
    return false;
  }
  if (credit.effective_to && dateIso > credit.effective_to) {
    return false;
  }
  return true;
}

export function computeCurrentPeriod(
  credit: Credit,
  card: Card,
  referenceDateIso: string,
  allLogsForCredit: UsageLog[] = [],
): PeriodWindow {
  const ref = parseIsoDate(referenceDateIso);

  if (credit.frequency === 'monthly') {
    const lastDay = daysInMonth(ref.year, ref.month);
    const startDate = formatIsoDate({ year: ref.year, month: ref.month, day: 1 });
    const endDate = formatIsoDate({ year: ref.year, month: ref.month, day: lastDay });
    const key = `${ref.year}-${String(ref.month).padStart(2, '0')}`;
    return buildWindow({
      key,
      label: `${MONTH_SHORT[ref.month - 1]} ${ref.year}`,
      slotKey: String(ref.month),
      startDate,
      endDate,
      referenceDateIso,
    });
  }

  if (credit.frequency === 'quarterly') {
    const q = Math.floor((ref.month - 1) / 3) + 1;
    const startMonth = (q - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const startDate = formatIsoDate({ year: ref.year, month: startMonth, day: 1 });
    const endDate = formatIsoDate({
      year: ref.year,
      month: endMonth,
      day: daysInMonth(ref.year, endMonth),
    });
    return buildWindow({
      key: `${ref.year}-Q${q}`,
      label: `Q${q} ${ref.year}`,
      slotKey: `Q${q}`,
      startDate,
      endDate,
      referenceDateIso,
    });
  }

  if (credit.frequency === 'semiannual') {
    const half = ref.month <= 6 ? 1 : 2;
    const startDate = formatIsoDate({
      year: ref.year,
      month: half === 1 ? 1 : 7,
      day: 1,
    });
    const endMonth = half === 1 ? 6 : 12;
    const endDate = formatIsoDate({
      year: ref.year,
      month: endMonth,
      day: daysInMonth(ref.year, endMonth),
    });
    return buildWindow({
      key: `${ref.year}-H${half}`,
      label: `H${half} ${ref.year}`,
      slotKey: `H${half}`,
      startDate,
      endDate,
      referenceDateIso,
    });
  }

  if (credit.frequency === 'multi_year') {
    const intervalYears = Math.max(1, credit.interval_years || 4);
    // Anchor on the latest usage date if present so the user sees when eligibility refreshes.
    const sortedLogs = [...allLogsForCredit].sort((a, b) =>
      b.used_date.localeCompare(a.used_date),
    );
    const latestLog = sortedLogs[0];
    if (latestLog) {
      const usedParts = parseIsoDate(latestLog.used_date);
      const nextEligible = formatIsoDate(addYearsClamped(usedParts, intervalYears));
      if (referenceDateIso < nextEligible) {
        const endDate = addDaysIso(nextEligible, -1);
        return buildWindow({
          key: `MY-${usedParts.year}`,
          label: `${intervalYears}-Yr Cycle (${usedParts.year}–${usedParts.year + intervalYears})`,
          slotKey: 'MULTI_YEAR',
          startDate: latestLog.used_date,
          endDate,
          referenceDateIso,
        });
      }
    }
    // Ready to use right now — show current open cycle anchored on reference year.
    const startDate = formatIsoDate({ year: ref.year, month: 1, day: 1 });
    const endDate = formatIsoDate({ year: ref.year + intervalYears - 1, month: 12, day: 31 });
    return buildWindow({
      key: `MY-OPEN-${ref.year}`,
      label: `${intervalYears}-Yr Available`,
      slotKey: 'MULTI_YEAR',
      startDate,
      endDate,
      referenceDateIso,
    });
  }

  // Annual: either calendar year or cardmember anniversary year.
  if (credit.reset_basis === 'anniversary' && card.open_date) {
    const open = parseIsoDate(card.open_date);
    let startParts = addYearsClamped(open, ref.year - open.year);
    let startDate = formatIsoDate(startParts);
    if (referenceDateIso < startDate) {
      startParts = addYearsClamped(open, ref.year - open.year - 1);
      startDate = formatIsoDate(startParts);
    }
    const nextAnniv = formatIsoDate(addYearsClamped(startParts, 1));
    const endDate = addDaysIso(nextAnniv, -1);
    const endYearShort = String(parseIsoDate(endDate).year).slice(-2);
    return buildWindow({
      key: `ANNIV-${startParts.year}`,
      label: `Anniv ${startParts.year}–${endYearShort}`,
      slotKey: 'ANNUAL',
      startDate,
      endDate,
      referenceDateIso,
    });
  }

  // Calendar annual default.
  const startDate = formatIsoDate({ year: ref.year, month: 1, day: 1 });
  const endDate = formatIsoDate({ year: ref.year, month: 12, day: 31 });
  return buildWindow({
    key: String(ref.year),
    label: `${ref.year} Calendar`,
    slotKey: 'ANNUAL',
    startDate,
    endDate,
    referenceDateIso,
  });
}

function buildWindow(args: {
  key: string;
  label: string;
  slotKey: string;
  startDate: string;
  endDate: string;
  referenceDateIso: string;
}): PeriodWindow {
  const totalDays = Math.max(1, diffDays(args.startDate, args.endDate) + 1);
  const daysLeft = Math.max(0, diffDays(args.referenceDateIso, args.endDate));
  const elapsedDays = Math.min(
    totalDays,
    Math.max(0, diffDays(args.startDate, args.referenceDateIso) + 1),
  );
  const elapsedPct = Math.round((elapsedDays / totalDays) * 100);
  return {
    key: args.key,
    label: args.label,
    slotKey: args.slotKey,
    startDate: args.startDate,
    endDate: args.endDate,
    daysLeft,
    totalDays,
    elapsedPct,
  };
}

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function evaluateCredits(
  cards: Card[],
  credits: Credit[],
  usageLogs: UsageLog[],
  referenceDateIso: string = todayIsoDate(),
  urgentDaysThreshold = 10,
): { items: CreditStatusItem[]; summary: SummaryMetrics } {
  const cardMap = new Map<string, Card>();
  for (const card of cards) {
    cardMap.set(card.card_id, card);
  }

  const logsByCredit = new Map<string, UsageLog[]>();
  for (const log of usageLogs) {
    const list = logsByCredit.get(log.credit_id);
    if (list) list.push(log);
    else logsByCredit.set(log.credit_id, [log]);
  }

  const refYear = String(parseIsoDate(referenceDateIso).year);
  const items: CreditStatusItem[] = [];

  for (const credit of credits) {
    const card = cardMap.get(credit.card_id);
    if (!card || card.status !== 'active') continue;
    if (!isCreditActiveOnDate(credit, referenceDateIso)) continue;

    const allLogs = logsByCredit.get(credit.credit_id) ?? [];
    const period = computeCurrentPeriod(credit, card, referenceDateIso, allLogs);
    const { allowance, overrideApplied } = resolveAllowanceForPeriod(credit, period);
    const annualAllowance = computeAnnualizedValue(credit);

    const periodLogs = allLogs
      .filter(
        (l) =>
          l.period_key === period.key ||
          (l.used_date >= period.startDate && l.used_date <= period.endDate),
      )
      .sort((a, b) => b.used_date.localeCompare(a.used_date));

    const pct = Math.min(100, Math.max(0, credit.personal_value_pct ?? 100)) / 100;

    const usedRaw = periodLogs.reduce((acc, l) => acc + (Number(l.amount_used) || 0), 0);
    const usedAmount = roundCents(usedRaw);
    const remainingAmount = roundCents(Math.max(0, allowance - usedAmount));
    const progressPct =
      allowance > 0 ? Math.min(100, Math.round((usedAmount / allowance) * 100)) : 100;

    const personalAllowance = roundCents(allowance * pct);
    const personalUsed = roundCents(
      periodLogs.reduce(
        (acc, l) =>
          acc +
          (typeof l.personal_value === 'number' && Number.isFinite(l.personal_value)
            ? l.personal_value
            : (Number(l.amount_used) || 0) * pct),
        0,
      ),
    );
    const personalRemaining = roundCents(Math.max(0, personalAllowance - personalUsed));

    const ytdLogs = allLogs.filter((l) => l.used_date.startsWith(`${refYear}-`));
    const ytdUsedAmount = roundCents(
      ytdLogs.reduce((acc, l) => acc + (Number(l.amount_used) || 0), 0),
    );
    const ytdPersonalUsed = roundCents(
      ytdLogs.reduce(
        (acc, l) =>
          acc +
          (typeof l.personal_value === 'number' && Number.isFinite(l.personal_value)
            ? l.personal_value
            : (Number(l.amount_used) || 0) * pct),
        0,
      ),
    );

    const { bucket, urgencyLevel } = classifyCredit({
      credit,
      remainingAmount,
      daysLeft: period.daysLeft,
      urgentDaysThreshold,
    });

    items.push({
      credit,
      card,
      period,
      allowance,
      overrideApplied,
      annualAllowance,
      usedAmount,
      remainingAmount,
      progressPct,
      personalAllowance,
      personalUsed,
      personalRemaining,
      ytdUsedAmount,
      ytdPersonalUsed,
      periodLogs,
      bucket,
      urgencyLevel,
    });
  }

  const summary = computeSummary(cards, items);
  return { items, summary };
}

function classifyCredit(args: {
  credit: Credit;
  remainingAmount: number;
  daysLeft: number;
  urgentDaysThreshold: number;
}): { bucket: QueueBucket; urgencyLevel: UrgencyLevel } {
  const { credit, remainingAmount, daysLeft, urgentDaysThreshold } = args;

  if (credit.tracking_mode === 'ignore') {
    return { bucket: 'ignored', urgencyLevel: 'ignored' };
  }
  if (credit.tracking_mode === 'autopilot') {
    return { bucket: 'autopilot', urgencyLevel: 'autopilot' };
  }
  if (remainingAmount <= 0.005) {
    return { bucket: 'completed', urgencyLevel: 'done' };
  }
  if (daysLeft <= urgentDaysThreshold) {
    return {
      bucket: 'urgent',
      urgencyLevel: daysLeft <= 5 ? 'critical' : 'soon',
    };
  }
  if (daysLeft <= 31 || credit.frequency === 'monthly') {
    return { bucket: 'this_month', urgencyLevel: 'normal' };
  }
  return { bucket: 'upcoming', urgencyLevel: 'normal' };
}

export function computeSummary(cards: Card[], items: CreditStatusItem[]): SummaryMetrics {
  const activeCards = cards.filter((c) => c.status === 'active');
  const activeCardIds = new Set(activeCards.map((c) => c.card_id));

  let actionableCount = 0;
  let urgentCount = 0;
  let completedCount = 0;
  let autopilotCount = 0;
  let remainingFace = 0;
  let remainingPersonal = 0;
  let urgentFace = 0;
  let urgentPersonal = 0;
  let capturedPeriodFace = 0;
  let capturedPeriodPersonal = 0;
  let capturedYtdFace = 0;
  let capturedYtdPersonal = 0;

  for (const item of items) {
    if (!activeCardIds.has(item.card.card_id)) continue;
    if (item.bucket === 'ignored') continue;

    capturedPeriodFace += Math.min(item.usedAmount, item.allowance);
    capturedPeriodPersonal += Math.min(item.personalUsed, item.personalAllowance);
    capturedYtdFace += item.ytdUsedAmount;
    capturedYtdPersonal += item.ytdPersonalUsed;

    if (item.bucket === 'autopilot') {
      autopilotCount += 1;
      // Autopilot perks are assumed captured automatically for current-period snapshot if not explicitly logged.
      if (item.usedAmount === 0) {
        capturedPeriodFace += item.allowance;
        capturedPeriodPersonal += item.personalAllowance;
      }
      continue;
    }

    if (item.bucket === 'completed') {
      completedCount += 1;
      continue;
    }

    actionableCount += 1;
    remainingFace += item.remainingAmount;
    remainingPersonal += item.personalRemaining;

    if (item.bucket === 'urgent') {
      urgentCount += 1;
      urgentFace += item.remainingAmount;
      urgentPersonal += item.personalRemaining;
    }
  }

  const totalAnnualFees = activeCards.reduce((acc, c) => acc + (Number(c.annual_fee) || 0), 0);

  return {
    actionableCount,
    urgentCount,
    completedCount,
    autopilotCount,
    remainingFace: roundCents(remainingFace),
    remainingPersonal: roundCents(remainingPersonal),
    urgentFace: roundCents(urgentFace),
    urgentPersonal: roundCents(urgentPersonal),
    capturedPeriodFace: roundCents(capturedPeriodFace),
    capturedPeriodPersonal: roundCents(capturedPeriodPersonal),
    capturedYtdFace: roundCents(capturedYtdFace),
    capturedYtdPersonal: roundCents(capturedYtdPersonal),
    totalAnnualFees: roundCents(totalAnnualFees),
  };
}

const BUCKET_META: Record<QueueBucket, { title: string; subtitle: string; order: number }> = {
  urgent: {
    title: 'Expiring Soon',
    subtitle: 'Use before the current cycle resets',
    order: 0,
  },
  this_month: {
    title: 'This Month',
    subtitle: 'Active monthly or near-term credits',
    order: 1,
  },
  upcoming: {
    title: 'Later This Cycle',
    subtitle: 'Quarterly, semiannual, annual, and multi-year credits',
    order: 2,
  },
  autopilot: {
    title: 'On Autopilot',
    subtitle: 'Captured automatically via recurring bills',
    order: 3,
  },
  completed: {
    title: 'Completed',
    subtitle: 'Fully captured for the current period',
    order: 4,
  },
  ignored: {
    title: 'Ignored',
    subtitle: 'Hidden perks you choose not to chase',
    order: 5,
  },
};

const FREQ_META: Record<CreditFrequency, { title: string; order: number }> = {
  monthly: { title: 'Monthly Credits', order: 0 },
  quarterly: { title: 'Quarterly Credits', order: 1 },
  semiannual: { title: 'Semiannual Credits', order: 2 },
  annual: { title: 'Annual Credits', order: 3 },
  multi_year: { title: 'Multi-Year Credits', order: 4 },
};

export function groupAndSortCredits(
  items: CreditStatusItem[],
  prefs: PresentationPrefs,
  filters: QueueFilters,
): CreditGroup[] {
  const query = filters.search.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (item.bucket === 'autopilot' && !prefs.showAutopilot) return false;
    if (item.bucket === 'completed' && !prefs.showCompleted) return false;
    if (item.bucket === 'ignored' && !prefs.showIgnored) return false;

    if (filters.cardId !== 'all' && item.card.card_id !== filters.cardId) return false;
    if (filters.frequency !== 'all' && item.credit.frequency !== filters.frequency) return false;

    if (query) {
      const hay = `${item.credit.name} ${item.credit.category} ${item.card.name} ${item.card.short_name} ${item.credit.notes ?? ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }

    return true;
  });

  const sorted = [...filtered].sort((a, b) => compareItems(a, b, prefs));

  if (prefs.groupBy === 'flat') {
    if (sorted.length === 0) return [];
    return [makeGroup('all', 'All Matching Credits', `${sorted.length} items`, sorted)];
  }

  if (prefs.groupBy === 'urgency') {
    const byBucket = new Map<QueueBucket, CreditStatusItem[]>();
    for (const item of sorted) {
      const list = byBucket.get(item.bucket);
      if (list) list.push(item);
      else byBucket.set(item.bucket, [item]);
    }
    return [...byBucket.entries()]
      .sort(([a], [b]) => BUCKET_META[a].order - BUCKET_META[b].order)
      .map(([bucket, groupItems]) =>
        makeGroup(
          bucket,
          BUCKET_META[bucket].title,
          BUCKET_META[bucket].subtitle,
          groupItems,
        ),
      );
  }

  if (prefs.groupBy === 'frequency') {
    const byFreq = new Map<CreditFrequency, CreditStatusItem[]>();
    for (const item of sorted) {
      const list = byFreq.get(item.credit.frequency);
      if (list) list.push(item);
      else byFreq.set(item.credit.frequency, [item]);
    }
    return [...byFreq.entries()]
      .sort(([a], [b]) => FREQ_META[a].order - FREQ_META[b].order)
      .map(([freq, groupItems]) =>
        makeGroup(freq, FREQ_META[freq].title, `${groupItems.length} credits`, groupItems),
      );
  }

  // Group by Card (include annual fee vs YTD captured metadata!).
  const byCard = new Map<string, CreditStatusItem[]>();
  for (const item of sorted) {
    const list = byCard.get(item.card.card_id);
    if (list) list.push(item);
    else byCard.set(item.card.card_id, [item]);
  }

  // Compute YTD across ALL non-ignored items per card so card header ROI stays accurate even if Completed is collapsed.
  const cardYtdTotals = new Map<string, { face: number; personal: number }>();
  for (const item of items) {
    if (item.bucket === 'ignored') continue;
    const prev = cardYtdTotals.get(item.card.card_id) ?? { face: 0, personal: 0 };
    prev.face = roundCents(prev.face + item.ytdUsedAmount);
    prev.personal = roundCents(prev.personal + item.ytdPersonalUsed);
    cardYtdTotals.set(item.card.card_id, prev);
  }

  return [...byCard.entries()]
    .map(([cardId, groupItems]) => {
      const card = groupItems[0].card;
      const ytd = cardYtdTotals.get(cardId) ?? { face: 0, personal: 0 };
      const group = makeGroup(cardId, card.name, card.issuer, groupItems, card.accent);
      group.cardMeta = {
        annualFee: card.annual_fee,
        ytdFace: ytd.face,
        ytdPersonal: ytd.personal,
        afDueMonth: card.af_due_month,
      };
      return group;
    })
    .sort((a, b) => b.remainingFace - a.remainingFace || a.title.localeCompare(b.title));
}

function compareItems(
  a: CreditStatusItem,
  b: CreditStatusItem,
  prefs: PresentationPrefs,
): number {
  const valA = prefs.valueMode === 'personal' ? a.personalRemaining : a.remainingAmount;
  const valB = prefs.valueMode === 'personal' ? b.personalRemaining : b.remainingAmount;

  switch (prefs.sortBy) {
    case 'expiry':
      return (
        a.period.daysLeft - b.period.daysLeft ||
        valB - valA ||
        a.credit.name.localeCompare(b.credit.name)
      );
    case 'remaining_desc':
      return (
        valB - valA ||
        a.period.daysLeft - b.period.daysLeft ||
        a.credit.name.localeCompare(b.credit.name)
      );
    case 'card':
      return (
        a.card.name.localeCompare(b.card.name) ||
        a.period.daysLeft - b.period.daysLeft ||
        a.credit.name.localeCompare(b.credit.name)
      );
    case 'progress':
      return (
        a.progressPct - b.progressPct ||
        a.period.daysLeft - b.period.daysLeft ||
        valB - valA
      );
  }
}

function makeGroup(
  id: string,
  title: string,
  subtitle: string,
  items: CreditStatusItem[],
  accent?: string,
): CreditGroup {
  let remainingFace = 0;
  let remainingPersonal = 0;
  for (const item of items) {
    if (item.bucket !== 'autopilot' && item.bucket !== 'ignored') {
      remainingFace += item.remainingAmount;
      remainingPersonal += item.personalRemaining;
    }
  }
  return {
    id,
    title,
    subtitle,
    accent,
    items,
    remainingFace: roundCents(remainingFace),
    remainingPersonal: roundCents(remainingPersonal),
  };
}

export function formatCurrency(amount: number): string {
  const abs = Math.abs(amount);
  const hasCents = Math.abs(abs - Math.round(abs)) > 0.004;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  });
  return amount < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatDaysLeft(daysLeft: number): string {
  if (daysLeft <= 0) return 'Expires today';
  if (daysLeft === 1) return '1 day left';
  return `${daysLeft}d left`;
}
