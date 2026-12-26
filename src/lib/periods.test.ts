import { describe, expect, it } from 'vitest';
import type { Card, Credit, PresentationPrefs, UsageLog } from '../types';
import {
  computeAnnualizedValue,
  computeCurrentPeriod,
  computeSummary,
  evaluateCredits,
  formatFullDate,
  groupAndSortCredits,
  parsePeriodOverrides,
  resolveAllowanceForPeriod,
} from './periods';

const platCard: Card = {
  card_id: 'amex-plat',
  name: 'Platinum Card',
  short_name: 'Amex Plat',
  issuer: 'American Express',
  status: 'active',
  open_date: '2022-03-15',
  annual_fee: 695,
  af_due_month: 3,
};

const csrCard: Card = {
  card_id: 'chase-csr',
  name: 'Sapphire Reserve',
  short_name: 'CSR',
  issuer: 'Chase',
  status: 'active',
  open_date: '2023-05-20',
  annual_fee: 550,
  af_due_month: 6,
};

const uberCredit: Credit = {
  credit_id: 'plat-uber',
  card_id: 'amex-plat',
  name: 'Uber Cash',
  category: 'Rideshare & Dining',
  amount: 15,
  frequency: 'monthly',
  reset_basis: 'calendar',
  period_overrides: '12=35',
  tracking_mode: 'track',
  personal_value_pct: 90,
};

const csrTravelCredit: Credit = {
  credit_id: 'csr-travel',
  card_id: 'chase-csr',
  name: 'Annual Travel Credit',
  category: 'Travel',
  amount: 300,
  frequency: 'annual',
  reset_basis: 'anniversary',
  tracking_mode: 'track',
  personal_value_pct: 100,
};

const defaultPrefs: PresentationPrefs = {
  groupBy: 'urgency',
  sortBy: 'expiry',
  valueMode: 'face',
  urgentDaysThreshold: 10,
  showAutopilot: true,
  showCompleted: true,
  showIgnored: false,
  theme: 'system',
  sidebarCollapsed: false,
};

describe('parsePeriodOverrides & Amex Plat December Uber credit', () => {
  it('parses shorthand, month names, and JSON overrides', () => {
    expect(parsePeriodOverrides('12=35').get('12')).toBe(35);
    expect(parsePeriodOverrides('dec:35, Q4=100; 2026-12=$40').get('12')).toBe(35);
    expect(parsePeriodOverrides('dec:35, Q4=100; 2026-12=$40').get('Q4')).toBe(100);
    expect(parsePeriodOverrides('dec:35, Q4=100; 2026-12=$40').get('2026-12')).toBe(40);
    expect(parsePeriodOverrides('{"12": 35}').get('12')).toBe(35);
  });

  it('resolves $15 in November and $35 in December with $200 annual total', () => {
    const novPeriod = computeCurrentPeriod(uberCredit, platCard, '2026-11-18');
    const decPeriod = computeCurrentPeriod(uberCredit, platCard, '2026-12-25');

    expect(novPeriod.key).toBe('2026-11');
    expect(resolveAllowanceForPeriod(uberCredit, novPeriod)).toEqual({
      allowance: 15,
      overrideApplied: false,
    });

    expect(decPeriod.key).toBe('2026-12');
    expect(decPeriod.daysLeft).toBe(6);
    expect(resolveAllowanceForPeriod(uberCredit, decPeriod)).toEqual({
      allowance: 35,
      overrideApplied: true,
    });

    expect(computeAnnualizedValue(uberCredit)).toBe(200);
  });

  it('prioritizes exact period overrides over recurring slot overrides', () => {
    const specialUber: Credit = {
      ...uberCredit,
      period_overrides: '12=35, 2026-12=45',
    };
    const dec2026 = computeCurrentPeriod(specialUber, platCard, '2026-12-10');
    const dec2027 = computeCurrentPeriod(specialUber, platCard, '2027-12-10');
    expect(resolveAllowanceForPeriod(specialUber, dec2026).allowance).toBe(45);
    expect(resolveAllowanceForPeriod(specialUber, dec2027).allowance).toBe(35);
  });
});

describe('anniversary, semiannual, quarterly, and multi-year windows', () => {
  it('computes cardmember anniversary window before and after anniversary date', () => {
    const beforeAnniv = computeCurrentPeriod(csrTravelCredit, csrCard, '2026-04-10');
    expect(beforeAnniv.key).toBe('ANNIV-2025');
    expect(beforeAnniv.startDate).toBe('2025-05-20');
    expect(beforeAnniv.endDate).toBe('2026-05-19');

    const afterAnniv = computeCurrentPeriod(csrTravelCredit, csrCard, '2026-12-25');
    expect(afterAnniv.key).toBe('ANNIV-2026');
    expect(afterAnniv.startDate).toBe('2026-05-20');
    expect(afterAnniv.endDate).toBe('2027-05-19');
  });

  it('computes semiannual and quarterly periods accurately', () => {
    const saks: Credit = {
      credit_id: 'plat-saks',
      card_id: 'amex-plat',
      name: 'Saks Credit',
      category: 'Shopping',
      amount: 50,
      frequency: 'semiannual',
      reset_basis: 'calendar',
      tracking_mode: 'track',
      personal_value_pct: 80,
    };
    const h1 = computeCurrentPeriod(saks, platCard, '2026-03-01');
    expect(h1.key).toBe('2026-H1');
    expect(h1.endDate).toBe('2026-06-30');

    const h2 = computeCurrentPeriod(saks, platCard, '2026-12-25');
    expect(h2.key).toBe('2026-H2');
    expect(h2.daysLeft).toBe(6);

    const quarterly: Credit = { ...saks, credit_id: 'q', frequency: 'quarterly' };
    const q4 = computeCurrentPeriod(quarterly, platCard, '2026-12-25');
    expect(q4.key).toBe('2026-Q4');
    expect(q4.startDate).toBe('2026-10-01');
    expect(q4.endDate).toBe('2026-12-31');
  });

  it('tracks multi-year cycle from last logged usage date', () => {
    const ge: Credit = {
      credit_id: 'csr-ge',
      card_id: 'chase-csr',
      name: 'Global Entry',
      category: 'Travel',
      amount: 120,
      frequency: 'multi_year',
      reset_basis: 'calendar',
      interval_years: 4,
      tracking_mode: 'track',
      personal_value_pct: 100,
    };
    const logs: UsageLog[] = [
      {
        log_id: 'l1',
        credit_id: 'csr-ge',
        used_date: '2024-07-10',
        period_key: 'MY-2024',
        amount_used: 120,
        created_at: '2024-07-10T00:00:00Z',
      },
    ];
    const window = computeCurrentPeriod(ge, csrCard, '2026-12-25', logs);
    expect(window.key).toBe('MY-2024');
    expect(window.endDate).toBe('2028-07-09');
  });
});

describe('evaluateCredits & Action Queue grouping', () => {
  it('computes partial usage, urgency buckets, personal value, and effective dates', () => {
    const retiredCredit: Credit = {
      ...uberCredit,
      credit_id: 'retired',
      name: 'Old Perk',
      effective_to: '2026-06-30',
    };
    const autopilotCredit: Credit = {
      ...uberCredit,
      credit_id: 'plat-digital',
      name: 'Digital Entertainment',
      amount: 20,
      period_overrides: '',
      tracking_mode: 'autopilot',
      personal_value_pct: 100,
    };
    const logs: UsageLog[] = [
      {
        log_id: 'u1',
        credit_id: 'plat-uber',
        used_date: '2026-12-08',
        period_key: '2026-12',
        amount_used: 15,
        created_at: '2026-12-08T12:00:00Z',
      },
      {
        log_id: 'u2',
        credit_id: 'csr-travel',
        used_date: '2026-08-14',
        period_key: 'ANNIV-2026',
        amount_used: 180,
        created_at: '2026-08-14T12:00:00Z',
      },
    ];

    const { items, summary } = evaluateCredits(
      [platCard, csrCard],
      [uberCredit, csrTravelCredit, retiredCredit, autopilotCredit],
      logs,
      '2026-12-25',
      10,
    );

    // Retired perk is excluded.
    expect(items.find((i) => i.credit.credit_id === 'retired')).toBeUndefined();

    // Uber Cash in Dec is $35, $15 used -> $20 remaining, urgent (6d left).
    const uber = items.find((i) => i.credit.credit_id === 'plat-uber')!;
    expect(uber.allowance).toBe(35);
    expect(uber.remainingAmount).toBe(20);
    expect(uber.personalAllowance).toBe(31.5);
    expect(uber.personalRemaining).toBe(18);
    expect(uber.bucket).toBe('urgent');
    expect(uber.overrideApplied).toBe(true);

    // CSR Travel is $300 anniversary, $180 used -> $120 remaining, upcoming (> 31d left).
    const travel = items.find((i) => i.credit.credit_id === 'csr-travel')!;
    expect(travel.remainingAmount).toBe(120);
    expect(travel.bucket).toBe('upcoming');

    expect(summary.urgentCount).toBe(1);
    expect(summary.urgentFace).toBe(20);
    expect(summary.remainingFace).toBe(140);
    expect(summary.autopilotCount).toBe(1);

    const groups = groupAndSortCredits(items, defaultPrefs, {
      search: '',
      cardId: 'all',
      frequency: 'all',
    });
    expect(groups.map((g) => g.id)).toEqual(['urgent', 'upcoming', 'autopilot']);
  });

  it('scopes computeSummary to the selected card even when given all evaluated items', () => {
    const autopilotCredit: Credit = {
      ...uberCredit,
      credit_id: 'plat-digital',
      name: 'Digital Entertainment',
      amount: 20,
      period_overrides: '',
      tracking_mode: 'autopilot',
      personal_value_pct: 100,
    };
    const noFeeCard: Card = {
      card_id: 'chase-cfu',
      name: 'Freedom Unlimited',
      short_name: 'CFU',
      issuer: 'Chase',
      status: 'active',
      open_date: '2021-01-10',
      annual_fee: 0,
    };
    const logs: UsageLog[] = [
      {
        log_id: 'u1',
        credit_id: 'plat-uber',
        used_date: '2026-12-08',
        period_key: '2026-12',
        amount_used: 15,
        created_at: '2026-12-08T12:00:00Z',
      },
      {
        log_id: 'u2',
        credit_id: 'csr-travel',
        used_date: '2026-08-14',
        period_key: 'ANNIV-2026',
        amount_used: 180,
        created_at: '2026-08-14T12:00:00Z',
      },
    ];

    const { items, summary } = evaluateCredits(
      [platCard, csrCard, noFeeCard],
      [uberCredit, csrTravelCredit, autopilotCredit],
      logs,
      '2026-12-25',
      10,
    );

    // Full portfolio summary spans both fee-bearing cards.
    expect(summary.totalAnnualFees).toBe(1245);
    expect(summary.remainingFace).toBe(140);
    expect(summary.capturedYtdFace).toBe(195);

    // Amex Plat summary includes only Plat credits & $695 AF.
    const platSummary = computeSummary([platCard], items);
    expect(platSummary.actionableCount).toBe(1);
    expect(platSummary.urgentCount).toBe(1);
    expect(platSummary.autopilotCount).toBe(1);
    expect(platSummary.remainingFace).toBe(20);
    expect(platSummary.remainingPersonal).toBe(18);
    expect(platSummary.urgentFace).toBe(20);
    expect(platSummary.capturedPeriodFace).toBe(35); // $15 Uber used + $20 autopilot
    expect(platSummary.capturedYtdFace).toBe(15);
    expect(platSummary.totalAnnualFees).toBe(695);

    // CSR summary includes only CSR credits & $550 AF.
    const csrSummary = computeSummary([csrCard], items);
    expect(csrSummary.actionableCount).toBe(1);
    expect(csrSummary.urgentCount).toBe(0);
    expect(csrSummary.autopilotCount).toBe(0);
    expect(csrSummary.remainingFace).toBe(120);
    expect(csrSummary.capturedPeriodFace).toBe(180);
    expect(csrSummary.capturedYtdFace).toBe(180);
    expect(csrSummary.totalAnnualFees).toBe(550);

    // $0 AF card with no credits yields all-zero metrics.
    const cfuSummary = computeSummary([noFeeCard], items);
    expect(cfuSummary).toEqual({
      actionableCount: 0,
      urgentCount: 0,
      completedCount: 0,
      autopilotCount: 0,
      remainingFace: 0,
      remainingPersonal: 0,
      urgentFace: 0,
      urgentPersonal: 0,
      capturedPeriodFace: 0,
      capturedPeriodPersonal: 0,
      capturedYtdFace: 0,
      capturedYtdPersonal: 0,
      totalAnnualFees: 0,
    });
  });
});

describe('formatFullDate', () => {
  it('formats valid ISO dates into readable Month Day, Year strings', () => {
    expect(formatFullDate('2022-03-15')).toBe('Mar 15, 2022');
    expect(formatFullDate('2024-02-29')).toBe('Feb 29, 2024');
    expect(formatFullDate('2021-10-08T00:00:00Z')).toBe('Oct 8, 2021');
  });

  it('returns trimmed input unchanged for empty or invalid calendar dates', () => {
    expect(formatFullDate('')).toBe('');
    expect(formatFullDate('   ')).toBe('');
    expect(formatFullDate('2023-02-29')).toBe('2023-02-29');
    expect(formatFullDate('2022-13-01')).toBe('2022-13-01');
    expect(formatFullDate('March 2022')).toBe('March 2022');
  });
});
