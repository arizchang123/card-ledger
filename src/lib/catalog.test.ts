import { describe, expect, it } from 'vitest';
import type { Card, Credit } from '../types';
import { buildDemoSnapshot } from '../data/demoData';
import {
  buildCatalogDiffPatch,
  buildCreditFromTemplate,
  CARD_CATALOG,
  computePortfolioCatalogDiffs,
  generateUniqueCardId,
  getCatalogCardAnnualizedCredits,
  getCatalogCardById,
  matchCardToCatalog,
  searchCatalogCards,
} from './catalog';

describe('CARD_CATALOG integrity', () => {
  it('contains unique catalog IDs, valid source URLs, and valid credit definitions', () => {
    expect(CARD_CATALOG.cards.length).toBeGreaterThanOrEqual(25);
    const seenIds = new Set<string>();

    for (const card of CARD_CATALOG.cards) {
      expect(seenIds.has(card.catalog_id)).toBe(false);
      seenIds.add(card.catalog_id);

      expect(card.name.trim().length).toBeGreaterThan(0);
      expect(card.short_name.trim().length).toBeGreaterThan(0);
      expect(card.issuer.trim().length).toBeGreaterThan(0);
      expect(card.annual_fee).toBeGreaterThanOrEqual(0);
      expect(card.source_url).toMatch(/^https:\/\//);
      expect(card.last_verified).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const seenTemplates = new Set<string>();
      for (const cr of card.credits) {
        expect(seenTemplates.has(cr.template_id)).toBe(false);
        seenTemplates.add(cr.template_id);
        expect(cr.amount).toBeGreaterThan(0);
        expect(cr.default_personal_value_pct).toBe(100);
      }
    }
  });

  it('calculates annualized credit totals accurately including period overrides', () => {
    const plat = getCatalogCardById('amex-platinum')!;
    expect(plat.annual_fee).toBe(895);
    // All non-ignored Platinum credits:
    // 600 lodging + 400 resy + 300 lululemon + 200 uber (11*15+35) + 200 airline
    // + 300 digital + 219 clear + 155.40 walmart + 120 uber one + 200 oura + 30 GE (120/4) = 2724.40
    expect(getCatalogCardAnnualizedCredits(plat)).toBe(2724.4);
  });

  it('keeps the Demo Portfolio aligned with the latest catalog (no spurious diffs)', () => {
    const demo = buildDemoSnapshot('2026-12-26');
    const diffs = computePortfolioCatalogDiffs(demo.cards, demo.credits, '2026-12-26');
    expect(diffs).toEqual([]);
  });
});

describe('Catalog search, matching, and ID generation', () => {
  it('searches cards by name, alias, issuer, or credit name', () => {
    expect(searchCatalogCards('csr').some((c) => c.catalog_id === 'chase-sapphire-reserve')).toBe(
      true,
    );
    expect(searchCatalogCards('lululemon').some((c) => c.catalog_id === 'amex-platinum')).toBe(
      true,
    );
    expect(searchCatalogCards('', 'Bilt').length).toBe(3);
  });

  it('matches legacy cards without catalog_id by card_id or issuer/alias', () => {
    const legacyPlat: Card = {
      card_id: 'amex-plat',
      name: 'Platinum Card',
      short_name: 'Amex Plat',
      issuer: 'Amex',
      owner: 'P1',
      status: 'active',
      open_date: '2022-03-15',
      annual_fee: 695,
    };
    expect(matchCardToCatalog(legacyPlat)?.catalog_id).toBe('amex-platinum');

    const secondCff: Card = {
      card_id: 'cff-p2',
      name: 'Freedom Flex',
      short_name: 'CFF P2',
      issuer: 'Chase',
      owner: 'P2',
      status: 'active',
      open_date: '2024-01-10',
      annual_fee: 0,
    };
    expect(matchCardToCatalog(secondCff)?.catalog_id).toBe('chase-freedom-flex');
  });

  it('generates collision-free card IDs and credit IDs for duplicate cards', () => {
    const existing: Card[] = [
      {
        card_id: 'amex-plat',
        name: 'Platinum Card',
        short_name: 'Amex Plat',
        issuer: 'American Express',
        owner: 'P1',
        status: 'active',
        open_date: '2022-03-15',
        annual_fee: 895,
      },
    ];
    expect(generateUniqueCardId('amex-plat', existing)).toBe('amex-plat-2');

    const plat = getCatalogCardById('amex-platinum')!;
    const existingCreditIds = new Set<string>(['amex-plat-2-uber-cash']);
    const built = buildCreditFromTemplate(
      'amex-plat-2',
      plat.credits.find((c) => c.template_id === 'uber-cash')!,
      existingCreditIds,
    );
    expect(built.credit_id).toBe('amex-plat-2-uber-cash-2');
    expect(built.period_overrides).toBe('12=35');
    expect(built.personal_value_pct).toBe(100);

    const optIn = buildCreditFromTemplate(
      'amex-plat-2',
      plat.credits.find((c) => c.template_id === 'equinox')!,
      existingCreditIds,
      { tracking_mode: 'track' },
    );
    expect(optIn.tracking_mode).toBe('track');
    expect(optIn.personal_value_pct).toBe(100);
  });
});

describe('computePortfolioCatalogDiffs', () => {
  it('detects annual fee changes, credit amount/cycle updates, retired perks, and new perks', () => {
    const oldPlat: Card = {
      card_id: 'amex-plat',
      name: 'Platinum Card',
      short_name: 'Amex Plat',
      issuer: 'American Express',
      owner: 'P1',
      status: 'active',
      open_date: '2022-03-15',
      annual_fee: 695,
    };

    const oldCredits: Credit[] = [
      {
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
      },
      {
        credit_id: 'plat-digital',
        card_id: 'amex-plat',
        name: 'Digital Entertainment',
        category: 'Streaming',
        amount: 20,
        frequency: 'monthly',
        reset_basis: 'calendar',
        tracking_mode: 'autopilot',
        personal_value_pct: 100,
      },
      {
        credit_id: 'plat-fhr',
        card_id: 'amex-plat',
        name: 'Prepaid Hotel Credit (FHR / THC)',
        category: 'Hotels',
        amount: 200,
        frequency: 'annual',
        reset_basis: 'calendar',
        tracking_mode: 'track',
        personal_value_pct: 85,
      },
      {
        credit_id: 'plat-saks',
        card_id: 'amex-plat',
        name: 'Saks Fifth Avenue',
        category: 'Shopping',
        amount: 50,
        frequency: 'semiannual',
        reset_basis: 'calendar',
        tracking_mode: 'track',
        personal_value_pct: 75,
      },
    ];

    const diffs = computePortfolioCatalogDiffs([oldPlat], oldCredits, '2026-12-26');
    expect(diffs).toHaveLength(1);
    const platDiff = diffs[0];

    expect(platDiff.annualFeeChange).toEqual({ current: 695, latest: 895 });

    // Digital Entertainment ($20 -> $25) and Hotel Credit ($200 annual -> $300 semiannual) updated,
    // while Uber Cash matched cleanly with zero changes.
    expect(platDiff.updatedCredits.map((u) => u.existing.credit_id).sort()).toEqual([
      'plat-digital',
      'plat-fhr',
    ]);

    // Saks Fifth Avenue flagged as retired (ended 2026-06-30).
    expect(platDiff.retiredCredits).toHaveLength(1);
    expect(platDiff.retiredCredits[0].existing.credit_id).toBe('plat-saks');
    expect(platDiff.retiredCredits[0].retired.ended_on).toBe('2026-06-30');

    // New perks (Resy, lululemon, Uber One, etc.) surfaced; ignored perks like Equinox excluded.
    expect(platDiff.newCredits.some((c) => c.template_id === 'resy-credit')).toBe(true);
    expect(platDiff.newCredits.some((c) => c.template_id === 'lululemon-credit')).toBe(true);
    expect(platDiff.newCredits.some((c) => c.template_id === 'equinox')).toBe(false);

    // Apply selected changes and verify personal_value_pct / tracking_mode remain untouched.
    const patch = buildCatalogDiffPatch(
      platDiff,
      {
        applyAnnualFee: true,
        updatedCreditIds: new Set(['plat-digital']),
        retiredCreditIds: new Set(['plat-saks']),
        newTemplateIds: new Set(['resy-credit']),
      },
      new Set(oldCredits.map((c) => c.credit_id)),
    );

    expect(patch.cardUpdate?.annual_fee).toBe(895);
    expect(patch.cardUpdate?.catalog_id).toBe('amex-platinum');

    const patchedDigital = patch.creditUpdates.find((c) => c.credit_id === 'plat-digital')!;
    expect(patchedDigital.amount).toBe(25);
    expect(patchedDigital.tracking_mode).toBe('autopilot');
    expect(patchedDigital.personal_value_pct).toBe(100);

    const patchedSaks = patch.creditUpdates.find((c) => c.credit_id === 'plat-saks')!;
    expect(patchedSaks.effective_to).toBe('2026-06-30');

    const addedResy = patch.creditUpdates.find((c) => c.name === 'Resy Dining Credit')!;
    expect(addedResy.amount).toBe(100);
    expect(addedResy.frequency).toBe('quarterly');
  });
});
