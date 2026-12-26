import rawCatalog from '../data/cardCatalog.json';
import type {
  Card,
  CardCatalog,
  CardCatalogDiff,
  CatalogCard,
  CatalogCreditChange,
  CatalogCreditTemplate,
  CatalogRetiredMatch,
  Credit,
  RetiredCatalogCredit,
} from '../types';
import {
  computeAnnualizedValue,
  isCreditActiveOnDate,
  parsePeriodOverrides,
  todayIsoDate,
} from './periods';

export const CARD_CATALOG: CardCatalog = rawCatalog as CardCatalog;

export const CATALOG_ISSUERS: string[] = Array.from(
  new Set(CARD_CATALOG.cards.map((c) => c.issuer)),
);

function normalizeText(value?: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slugifyId(raw: string, fallback = 'card'): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || fallback;
}

export function generateUniqueCardId(baseRaw: string, existingCards: Card[]): string {
  const used = new Set(existingCards.map((c) => c.card_id.toLowerCase()));
  const base = slugifyId(baseRaw, 'card');
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

export function buildCreditFromTemplate(
  cardId: string,
  template: CatalogCreditTemplate,
  existingCreditIds: Set<string>,
  overrides?: Partial<Credit>,
): Credit {
  const baseId = slugifyId(`${cardId}-${template.template_id}`, 'credit');
  let creditId = baseId;
  let suffix = 2;
  while (existingCreditIds.has(creditId.toLowerCase())) {
    creditId = `${baseId}-${suffix}`;
    suffix += 1;
  }
  existingCreditIds.add(creditId.toLowerCase());

  return {
    credit_id: creditId,
    card_id: cardId,
    name: template.name,
    category: template.category,
    amount: template.amount,
    frequency: template.frequency,
    reset_basis: template.reset_basis,
    interval_years: template.interval_years,
    period_overrides: template.period_overrides,
    tracking_mode: template.default_tracking_mode,
    personal_value_pct: template.default_personal_value_pct,
    enrollment_required: Boolean(template.enrollment_required),
    effective_from: template.effective_from,
    effective_to: template.effective_to,
    notes: template.notes,
    ...overrides,
  };
}

export function getCatalogCardAnnualizedCredits(
  catalogCard: CatalogCard,
  includeIgnored = false,
): number {
  let total = 0;
  for (const tpl of catalogCard.credits) {
    if (!includeIgnored && tpl.default_tracking_mode === 'ignore') continue;
    total += computeAnnualizedValue({
      credit_id: tpl.template_id,
      card_id: catalogCard.catalog_id,
      name: tpl.name,
      category: tpl.category,
      amount: tpl.amount,
      frequency: tpl.frequency,
      reset_basis: tpl.reset_basis,
      interval_years: tpl.interval_years,
      period_overrides: tpl.period_overrides,
      tracking_mode: tpl.default_tracking_mode,
      personal_value_pct: tpl.default_personal_value_pct,
    });
  }
  return Math.round(total * 100) / 100;
}

export function searchCatalogCards(query: string, issuerFilter = 'all'): CatalogCard[] {
  const q = normalizeText(query);
  return CARD_CATALOG.cards.filter((card) => {
    if (issuerFilter !== 'all' && card.issuer !== issuerFilter) return false;
    if (!q) return true;
    const hay = [
      card.name,
      card.short_name,
      card.issuer,
      card.catalog_id,
      ...(card.aliases ?? []),
      ...card.credits.map((cr) => `${cr.name} ${cr.category}`),
    ]
      .map(normalizeText)
      .join(' ');
    return q.split(' ').every((token) => hay.includes(token));
  });
}

export function getCatalogCardById(catalogId?: string): CatalogCard | null {
  if (!catalogId) return null;
  const target = catalogId.trim().toLowerCase();
  return CARD_CATALOG.cards.find((c) => c.catalog_id.toLowerCase() === target) ?? null;
}

/**
 * Matches a user's card to a bundled catalog entry by explicit catalog_id,
 * canonical card_id, or normalized issuer/name/alias matching.
 */
export function matchCardToCatalog(card: Card): CatalogCard | null {
  if (card.catalog_id) {
    const exact = getCatalogCardById(card.catalog_id);
    if (exact) return exact;
  }

  const cardIdNorm = card.card_id.trim().toLowerCase();
  for (const entry of CARD_CATALOG.cards) {
    if (
      cardIdNorm === entry.catalog_id.toLowerCase() ||
      cardIdNorm === entry.default_card_id.toLowerCase()
    ) {
      return entry;
    }
  }

  const cardIssuer = normalizeText(card.issuer);
  const cardNames = new Set(
    [card.name, card.short_name, `${card.issuer} ${card.name}`]
      .map(normalizeText)
      .filter(Boolean),
  );

  for (const entry of CARD_CATALOG.cards) {
    const entryIssuer = normalizeText(entry.issuer);
    if (cardIssuer && entryIssuer && cardIssuer !== entryIssuer) {
      // Allow matching if issuer abbreviation (e.g. "Amex" vs "American Express", "BofA" vs "Bank of America")
      const issuerAliasMatch =
        (cardIssuer === 'amex' && entryIssuer === 'american express') ||
        (cardIssuer === 'bofa' && entryIssuer === 'bank of america') ||
        (cardIssuer === 'cap1' && entryIssuer === 'capital one');
      if (!issuerAliasMatch) continue;
    }

    const entryNames = new Set(
      [entry.name, entry.short_name, `${entry.issuer} ${entry.name}`, ...(entry.aliases ?? [])]
        .map(normalizeText)
        .filter(Boolean),
    );
    for (const candidate of cardNames) {
      if (entryNames.has(candidate)) {
        return entry;
      }
    }
  }

  return null;
}

function normalizeOverridesCanonical(raw?: string): string {
  const entries = [...parsePeriodOverrides(raw).entries()].sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([k, v]) => `${k}=${v}`).join(',');
}

function scoreCreditMatch(
  credit: Credit,
  templateId: string,
  templateName: string,
  keywords?: string[],
): number {
  const cid = credit.credit_id.toLowerCase();
  const tid = templateId.toLowerCase();
  if (cid === tid || cid.endsWith(`-${tid}`) || cid.endsWith(`_${tid}`)) {
    return 100;
  }

  const cname = normalizeText(credit.name);
  const tname = normalizeText(templateName);
  if (cname && tname && cname === tname) {
    return 95;
  }

  let bestKw = 0;
  for (const kw of keywords ?? []) {
    const normKw = normalizeText(kw);
    if (!normKw) continue;
    if (cname.includes(normKw)) {
      bestKw = Math.max(bestKw, 50 + normKw.length);
    }
  }
  return bestKw;
}

function isTemplateActiveOnDate(tpl: CatalogCreditTemplate, dateIso: string): boolean {
  if (tpl.effective_from && dateIso < tpl.effective_from) return false;
  if (tpl.effective_to && dateIso > tpl.effective_to) return false;
  return true;
}

export function computeCardCatalogDiff(
  card: Card,
  cardCredits: Credit[],
  catalogCard: CatalogCard,
  referenceDateIso: string = todayIsoDate(),
): CardCatalogDiff | null {
  if (card.status !== 'active') return null;

  const annualFeeChange =
    Number(card.annual_fee) !== Number(catalogCard.annual_fee)
      ? { current: Number(card.annual_fee) || 0, latest: catalogCard.annual_fee }
      : undefined;

  const activeTemplates = catalogCard.credits.filter((tpl) =>
    isTemplateActiveOnDate(tpl, referenceDateIso),
  );

  // Build greedy 1-to-1 matching by highest confidence score so specific credits
  // (e.g., "Uber One" vs "Uber Cash") never cross-match.
  type MatchPair = { creditIdx: number; tplIdx: number; score: number };
  const pairs: MatchPair[] = [];
  cardCredits.forEach((cr, creditIdx) => {
    activeTemplates.forEach((tpl, tplIdx) => {
      const score = scoreCreditMatch(cr, tpl.template_id, tpl.name, tpl.match_keywords);
      if (score > 0) {
        pairs.push({ creditIdx, tplIdx, score });
      }
    });
  });
  pairs.sort((a, b) => b.score - a.score);

  const matchedCreditIndices = new Set<number>();
  const matchedTemplateIndices = new Set<number>();
  const updatedCredits: CatalogCreditChange[] = [];

  for (const pair of pairs) {
    if (matchedCreditIndices.has(pair.creditIdx) || matchedTemplateIndices.has(pair.tplIdx)) {
      continue;
    }
    matchedCreditIndices.add(pair.creditIdx);
    matchedTemplateIndices.add(pair.tplIdx);

    const existing = cardCredits[pair.creditIdx];
    const template = activeTemplates[pair.tplIdx];
    if (!isCreditActiveOnDate(existing, referenceDateIso)) continue;

    const changedFields: string[] = [];
    if (Math.abs((Number(existing.amount) || 0) - template.amount) > 0.001) {
      changedFields.push(`amount ($${existing.amount} -> $${template.amount})`);
    }
    if (existing.frequency !== template.frequency) {
      changedFields.push(`cycle (${existing.frequency} -> ${template.frequency})`);
    }
    if (existing.reset_basis !== template.reset_basis) {
      changedFields.push(`reset (${existing.reset_basis} -> ${template.reset_basis})`);
    }
    const existingOverrides = normalizeOverridesCanonical(existing.period_overrides);
    const tplOverrides = normalizeOverridesCanonical(template.period_overrides);
    if (existingOverrides !== tplOverrides) {
      changedFields.push(
        `overrides (${existing.period_overrides || 'none'} -> ${template.period_overrides || 'none'})`,
      );
    }
    if ((existing.effective_to || '') !== (template.effective_to || '')) {
      changedFields.push(
        `end date (${existing.effective_to || 'none'} -> ${template.effective_to || 'none'})`,
      );
    }

    if (changedFields.length > 0) {
      updatedCredits.push({ existing, template, changedFields });
    }
  }

  // Only flag non-ignored new credits so opt-in niche perks (e.g. Equinox) don't create noise.
  const newCredits = activeTemplates.filter(
    (tpl, idx) => !matchedTemplateIndices.has(idx) && tpl.default_tracking_mode !== 'ignore',
  );

  const retiredCredits: CatalogRetiredMatch[] = [];
  const retiredList: RetiredCatalogCredit[] = catalogCard.retired_credits ?? [];
  cardCredits.forEach((existing, creditIdx) => {
    if (matchedCreditIndices.has(creditIdx)) return;
    if (!isCreditActiveOnDate(existing, referenceDateIso)) return;
    let bestRetired: { retired: RetiredCatalogCredit; score: number } | null = null;
    for (const retired of retiredList) {
      if (retired.ended_on > referenceDateIso) continue;
      if (existing.effective_to && existing.effective_to <= retired.ended_on) continue;
      const score = scoreCreditMatch(
        existing,
        retired.template_id,
        retired.name,
        retired.match_keywords,
      );
      if (score > 0 && (!bestRetired || score > bestRetired.score)) {
        bestRetired = { retired, score };
      }
    }
    if (bestRetired) {
      retiredCredits.push({ existing, retired: bestRetired.retired });
    }
  });

  const totalChanges =
    (annualFeeChange ? 1 : 0) +
    updatedCredits.length +
    newCredits.length +
    retiredCredits.length;

  if (totalChanges === 0) return null;

  return {
    card,
    catalogCard,
    annualFeeChange,
    updatedCredits,
    newCredits,
    retiredCredits,
    totalChanges,
  };
}

export function computePortfolioCatalogDiffs(
  cards: Card[],
  credits: Credit[],
  referenceDateIso: string = todayIsoDate(),
): CardCatalogDiff[] {
  const creditsByCard = new Map<string, Credit[]>();
  for (const cr of credits) {
    const list = creditsByCard.get(cr.card_id);
    if (list) list.push(cr);
    else creditsByCard.set(cr.card_id, [cr]);
  }

  const diffs: CardCatalogDiff[] = [];
  for (const card of cards) {
    if (card.status !== 'active') continue;
    const catalogCard = matchCardToCatalog(card);
    if (!catalogCard) continue;
    const diff = computeCardCatalogDiff(
      card,
      creditsByCard.get(card.card_id) ?? [],
      catalogCard,
      referenceDateIso,
    );
    if (diff) diffs.push(diff);
  }
  return diffs;
}

export interface CatalogDiffSelection {
  applyAnnualFee: boolean;
  updatedCreditIds: Set<string>;
  retiredCreditIds: Set<string>;
  newTemplateIds: Set<string>;
}

/**
 * Produces a non-destructive card + credit patch from a CardCatalogDiff.
 * Preserves each existing credit's personal_value_pct, tracking_mode, and notes.
 */
export function buildCatalogDiffPatch(
  diff: CardCatalogDiff,
  selection: CatalogDiffSelection,
  allExistingCreditIds: Set<string>,
): { cardUpdate: Card | null; creditUpdates: Credit[] } {
  let cardUpdate: Card | null = null;
  if (selection.applyAnnualFee && diff.annualFeeChange) {
    cardUpdate = {
      ...diff.card,
      annual_fee: diff.catalogCard.annual_fee,
      catalog_id: diff.card.catalog_id || diff.catalogCard.catalog_id,
    };
  }

  const creditUpdates: Credit[] = [];

  for (const item of diff.updatedCredits) {
    if (!selection.updatedCreditIds.has(item.existing.credit_id)) continue;
    creditUpdates.push({
      ...item.existing,
      amount: item.template.amount,
      frequency: item.template.frequency,
      reset_basis: item.template.reset_basis,
      interval_years: item.template.interval_years,
      period_overrides: item.template.period_overrides,
      effective_from: item.template.effective_from ?? item.existing.effective_from,
      effective_to: item.template.effective_to,
      enrollment_required:
        item.template.enrollment_required !== undefined
          ? item.template.enrollment_required
          : item.existing.enrollment_required,
    });
  }

  for (const item of diff.retiredCredits) {
    if (!selection.retiredCreditIds.has(item.existing.credit_id)) continue;
    creditUpdates.push({
      ...item.existing,
      effective_to: item.retired.ended_on,
    });
  }

  const usedIds = new Set(Array.from(allExistingCreditIds, (id) => id.toLowerCase()));
  for (const tpl of diff.newCredits) {
    if (!selection.newTemplateIds.has(tpl.template_id)) continue;
    creditUpdates.push(buildCreditFromTemplate(diff.card.card_id, tpl, usedIds));
  }

  return { cardUpdate, creditUpdates };
}
