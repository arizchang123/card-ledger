import { type FormEvent, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CreditCard,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  Card,
  CardCatalogDiff,
  CardStatus,
  CatalogCard,
  Credit,
  TrackingMode,
} from '../types';
import {
  buildCatalogDiffPatch,
  buildCreditFromTemplate,
  CARD_CATALOG,
  CATALOG_ISSUERS,
  type CatalogDiffSelection,
  generateUniqueCardId,
  getCatalogCardAnnualizedCredits,
  matchCardToCatalog,
  searchCatalogCards,
} from '../lib/catalog';
import { formatCurrency, parseIsoDate } from '../lib/periods';

export type CardDrawerTab = 'wallet' | 'catalog' | 'custom' | 'edit' | 'updates';

interface CardDrawerProps {
  initialView: CardDrawerTab;
  editCardId: string | null;
  cards: Card[];
  credits: Credit[];
  catalogDiffs: CardCatalogDiff[];
  referenceDate: string;
  onClose: () => void;
  onSaveCard: (card: Card, isNew: boolean) => Promise<void>;
  onAddCardWithCredits: (card: Card, credits: Credit[]) => Promise<void>;
  onApplyCatalogDiff: (
    cardUpdate: Card | null,
    creditUpdates: Credit[],
    cardLabel: string,
  ) => Promise<void>;
  onAddCreditForCard: (cardId: string) => void;
}

const ACCENT_PRESETS = [
  '#3F4B5B',
  '#1E3A5F',
  '#9A6B26',
  '#2B3440',
  '#1E6B52',
  '#5C2D3B',
  '#0B3D91',
  '#A6192E',
  '#27272A',
];

const FREQ_SHORT: Record<string, string> = {
  monthly: '/mo',
  quarterly: '/qtr',
  semiannual: '/6mo',
  annual: '/yr',
  multi_year: '/multi-yr',
};

interface TemplateCreditSelection {
  selected: boolean;
  trackingMode: TrackingMode;
}

export function CardDrawer({
  initialView,
  editCardId,
  cards,
  credits,
  catalogDiffs,
  referenceDate,
  onClose,
  onSaveCard,
  onAddCardWithCredits,
  onApplyCatalogDiff,
  onAddCreditForCard,
}: CardDrawerProps) {
  const initialEditCard = useMemo(
    () => (editCardId ? cards.find((c) => c.card_id === editCardId) ?? null : null),
    [cards, editCardId],
  );

  const [view, setView] = useState<CardDrawerTab>(
    initialView === 'edit' && initialEditCard
      ? 'edit'
      : initialView === 'updates' && catalogDiffs.length === 0
        ? 'wallet'
        : initialView,
  );
  const [editingCard, setEditingCard] = useState<Card | null>(initialEditCard);
  const [selectedTemplate, setSelectedTemplate] = useState<CatalogCard | null>(null);
  const [saving, setSaving] = useState(false);

  const diffByCardId = useMemo(
    () => new Map(catalogDiffs.map((d) => [d.card.card_id, d])),
    [catalogDiffs],
  );

  // Catalog browse state
  const [catalogSearch, setCatalogSearch] = useState('');
  const [issuerFilter, setIssuerFilter] = useState<string>('all');

  // Card form fields (shared by Catalog step 2, Custom, and Edit)
  const defaultMonth = parseIsoDate(referenceDate).month;
  const [name, setName] = useState<string>(initialEditCard?.name ?? '');
  const [shortName, setShortName] = useState<string>(initialEditCard?.short_name ?? '');
  const [issuer, setIssuer] = useState<string>(initialEditCard?.issuer ?? '');
  const [owner, setOwner] = useState<string>(initialEditCard?.owner ?? 'P1');
  const [status, setStatus] = useState<CardStatus>(initialEditCard?.status ?? 'active');
  const [openDate, setOpenDate] = useState<string>(initialEditCard?.open_date ?? referenceDate);
  const [annualFee, setAnnualFee] = useState<string>(
    initialEditCard ? String(initialEditCard.annual_fee) : '0',
  );
  const [afDueMonth, setAfDueMonth] = useState<string>(
    initialEditCard?.af_due_month ? String(initialEditCard.af_due_month) : String(defaultMonth),
  );
  const [afMonthTouched, setAfMonthTouched] = useState<boolean>(Boolean(initialEditCard));
  const [accent, setAccent] = useState<string>(initialEditCard?.accent ?? ACCENT_PRESETS[0]);
  const [notes, setNotes] = useState<string>(initialEditCard?.notes ?? '');
  const [catalogId, setCatalogId] = useState<string>(initialEditCard?.catalog_id ?? '');

  // Selected credits map when configuring a catalog template
  const [creditSelections, setCreditSelections] = useState<Record<string, TemplateCreditSelection>>(
    {},
  );

  const creditCountByCard = useMemo(() => {
    const map = new Map<string, number>();
    for (const cr of credits) {
      map.set(cr.card_id, (map.get(cr.card_id) ?? 0) + 1);
    }
    return map;
  }, [credits]);

  const ownedCatalogIds = useMemo(() => {
    const set = new Set<string>();
    for (const card of cards) {
      if (card.status !== 'active') continue;
      const match = matchCardToCatalog(card);
      if (match) set.add(match.catalog_id);
    }
    return set;
  }, [cards]);

  const activeCards = useMemo(() => cards.filter((c) => c.status === 'active'), [cards]);
  const inactiveCards = useMemo(() => cards.filter((c) => c.status !== 'active'), [cards]);
  const totalActiveAf = useMemo(
    () => activeCards.reduce((sum, c) => sum + (Number(c.annual_fee) || 0), 0),
    [activeCards],
  );

  const filteredCatalog = useMemo(
    () => searchCatalogCards(catalogSearch, issuerFilter),
    [catalogSearch, issuerFilter],
  );

  function loadFormForCustom() {
    setSelectedTemplate(null);
    setEditingCard(null);
    setName('');
    setShortName('');
    setIssuer('');
    setOwner('P1');
    setStatus('active');
    setOpenDate(referenceDate);
    setAnnualFee('0');
    setAfDueMonth(String(parseIsoDate(referenceDate).month));
    setAfMonthTouched(false);
    setAccent(ACCENT_PRESETS[0]);
    setNotes('');
    setCatalogId('');
  }

  function loadFormForEdit(card: Card) {
    setSelectedTemplate(null);
    setEditingCard(card);
    setName(card.name);
    setShortName(card.short_name);
    setIssuer(card.issuer);
    setOwner(card.owner || 'P1');
    setStatus(card.status);
    setOpenDate(card.open_date || '');
    setAnnualFee(String(card.annual_fee ?? 0));
    setAfDueMonth(card.af_due_month ? String(card.af_due_month) : '');
    setAfMonthTouched(true);
    setAccent(card.accent || ACCENT_PRESETS[0]);
    setNotes(card.notes || '');
    setCatalogId(card.catalog_id || matchCardToCatalog(card)?.catalog_id || '');
    setView('edit');
  }

  function selectCatalogTemplate(tpl: CatalogCard) {
    setSelectedTemplate(tpl);
    setEditingCard(null);
    setName(tpl.name);
    setShortName(tpl.short_name);
    setIssuer(tpl.issuer);
    setOwner('P1');
    setStatus('active');
    setOpenDate(referenceDate);
    setAnnualFee(String(tpl.annual_fee));
    setAfDueMonth(String(parseIsoDate(referenceDate).month));
    setAfMonthTouched(false);
    setAccent(tpl.accent || ACCENT_PRESETS[0]);
    setNotes(tpl.notes || '');
    setCatalogId(tpl.catalog_id);

    const nextSelections: Record<string, TemplateCreditSelection> = {};
    for (const cr of tpl.credits) {
      const isIgnoredByDefault = cr.default_tracking_mode === 'ignore';
      nextSelections[cr.template_id] = {
        selected: !isIgnoredByDefault,
        trackingMode: isIgnoredByDefault ? 'track' : cr.default_tracking_mode,
      };
    }
    setCreditSelections(nextSelections);
  }

  function handleOpenDateChange(nextDate: string) {
    setOpenDate(nextDate);
    if (!afMonthTouched && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setAfDueMonth(String(parseIsoDate(nextDate).month));
    }
  }

  function toggleTemplateCredit(templateId: string) {
    setCreditSelections((prev) => {
      const curr = prev[templateId] ?? { selected: false, trackingMode: 'track' };
      return {
        ...prev,
        [templateId]: { ...curr, selected: !curr.selected },
      };
    });
  }

  function toggleTemplateCreditMode(templateId: string) {
    setCreditSelections((prev) => {
      const curr = prev[templateId] ?? { selected: true, trackingMode: 'track' };
      const nextMode: TrackingMode = curr.trackingMode === 'autopilot' ? 'track' : 'autopilot';
      return {
        ...prev,
        [templateId]: { ...curr, trackingMode: nextMode },
      };
    });
  }

  function applySelectionPreset(preset: 'recommended' | 'all' | 'none') {
    if (!selectedTemplate) return;
    const next: Record<string, TemplateCreditSelection> = {};
    for (const cr of selectedTemplate.credits) {
      const isIgnoredByDefault = cr.default_tracking_mode === 'ignore';
      next[cr.template_id] = {
        selected:
          preset === 'all' ? true : preset === 'none' ? false : !isIgnoredByDefault,
        trackingMode: isIgnoredByDefault ? 'track' : cr.default_tracking_mode,
      };
    }
    setCreditSelections(next);
  }

  const selectedCreditsCount = useMemo(() => {
    if (!selectedTemplate) return 0;
    return selectedTemplate.credits.filter((cr) => creditSelections[cr.template_id]?.selected)
      .length;
  }, [selectedTemplate, creditSelections]);

  async function handleCardFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;

    const parsedFee = Math.max(0, Number(annualFee) || 0);
    const parsedDue = afDueMonth.trim() ? Number(afDueMonth) : undefined;
    const validDue =
      parsedDue && Number.isFinite(parsedDue) && parsedDue >= 1 && parsedDue <= 12
        ? Math.round(parsedDue)
        : undefined;

    setSaving(true);
    try {
      if (view === 'edit' && editingCard) {
        const updated: Card = {
          ...editingCard,
          name: name.trim(),
          short_name: (shortName.trim() || name.trim()).slice(0, 28),
          issuer: issuer.trim() || 'Other',
          owner: owner.trim() || 'P1',
          status,
          open_date: openDate.trim(),
          annual_fee: parsedFee,
          af_due_month: validDue,
          accent: accent.trim() || undefined,
          notes: notes.trim() || undefined,
          catalog_id: catalogId.trim() || undefined,
        };
        await onSaveCard(updated, false);
        setEditingCard(null);
        setView('wallet');
        return;
      }

      const baseSlug = selectedTemplate
        ? selectedTemplate.default_card_id
        : `${issuer || 'card'}-${shortName || name}`;
      const newCardId = generateUniqueCardId(baseSlug, cards);
      const newCard: Card = {
        card_id: newCardId,
        name: name.trim(),
        short_name: (shortName.trim() || name.trim()).slice(0, 28),
        issuer: issuer.trim() || 'Other',
        owner: owner.trim() || 'P1',
        status: view === 'custom' ? status : 'active',
        open_date: openDate.trim(),
        annual_fee: parsedFee,
        af_due_month: validDue,
        accent: accent.trim() || undefined,
        notes: notes.trim() || undefined,
        catalog_id: selectedTemplate ? selectedTemplate.catalog_id : undefined,
      };

      if (selectedTemplate) {
        const existingCreditIds = new Set(credits.map((c) => c.credit_id.toLowerCase()));
        const creditsToAdd: Credit[] = [];
        for (const tpl of selectedTemplate.credits) {
          const sel = creditSelections[tpl.template_id];
          if (!sel?.selected) continue;
          creditsToAdd.push(
            buildCreditFromTemplate(newCardId, tpl, existingCreditIds, {
              tracking_mode: sel.trackingMode,
            }),
          );
        }
        await onAddCardWithCredits(newCard, creditsToAdd);
        onClose();
        return;
      }

      await onSaveCard(newCard, true);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const editingCatalogMatch = editingCard ? matchCardToCatalog(editingCard) : null;

  const isFormView =
    view === 'custom' || view === 'edit' || (view === 'catalog' && selectedTemplate !== null);

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Manage cards"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel drawer-panel-wide">
        <div className="drawer-header">
          <div>
            <h2 className="drawer-title">
              {view === 'edit' && editingCard
                ? `Edit ${editingCard.short_name}`
                : selectedTemplate
                  ? `Add ${selectedTemplate.name}`
                  : 'Cards & Catalog'}
            </h2>
            <p className="drawer-subtitle">
              {view === 'edit'
                ? 'Updates your Cards tab in Google Sheets (or local demo store)'
                : selectedTemplate
                  ? `${selectedTemplate.issuer} · Verified ${selectedTemplate.last_verified}`
                  : `${activeCards.length} active ${activeCards.length === 1 ? 'card' : 'cards'} · ${formatCurrency(totalActiveAf)}/yr total annual fees`}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close cards drawer"
          >
            <X size={18} />
          </button>
        </div>

        {view !== 'edit' && !selectedTemplate && (
          <div className="drawer-tabs" role="tablist">
            <button
              id="tab-cards-wallet"
              type="button"
              role="tab"
              aria-selected={view === 'wallet'}
              className={`drawer-tab ${view === 'wallet' ? 'active' : ''}`}
              onClick={() => setView('wallet')}
            >
              My Cards ({cards.length})
            </button>
            <button
              id="tab-cards-catalog"
              type="button"
              role="tab"
              aria-selected={view === 'catalog'}
              className={`drawer-tab ${view === 'catalog' ? 'active' : ''}`}
              onClick={() => setView('catalog')}
            >
              Add from Catalog ({CARD_CATALOG.cards.length})
            </button>
            <button
              id="tab-cards-custom"
              type="button"
              role="tab"
              aria-selected={view === 'custom'}
              className={`drawer-tab ${view === 'custom' ? 'active' : ''}`}
              onClick={() => {
                loadFormForCustom();
                setView('custom');
              }}
            >
              Custom Card
            </button>
            {catalogDiffs.length > 0 && (
              <button
                id="tab-cards-updates"
                type="button"
                role="tab"
                aria-selected={view === 'updates'}
                className={`drawer-tab ${view === 'updates' ? 'active' : ''}`}
                onClick={() => setView('updates')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <span className="update-dot" aria-hidden="true" />
                <span>Updates ({catalogDiffs.length})</span>
              </button>
            )}
          </div>
        )}

        <div className="drawer-body">
          {view === 'updates' && (
            <div className="form-section">
              <span className="field-hint" style={{ lineHeight: 1.5 }}>
                Comparing your active cards against the verified{' '}
                <strong className="mono">{CARD_CATALOG.lastAudited}</strong> catalog. Applying
                updates refreshes issuer fees and credit schedules while keeping your personal
                valuations and tracking modes intact.
              </span>
              {catalogDiffs.length === 0 ? (
                <div className="empty-state" style={{ padding: '24px 16px' }}>
                  <h3>All cards are up to date</h3>
                  <p>Your active cards match the latest verified catalog terms.</p>
                </div>
              ) : (
                catalogDiffs.map((diff) => (
                  <DiffCardPanel
                    key={`${diff.card.card_id}:${diff.totalChanges}`}
                    diff={diff}
                    allCredits={credits}
                    onApply={onApplyCatalogDiff}
                  />
                ))
              )}
            </div>
          )}

          {view === 'wallet' && (
            <>
              <div className="wallet-toolbar">
                <span className="field-hint">
                  Add cards from our verified 2026 catalog or enter any card manually.
                </span>
                <button
                  id="btn-wallet-add-card"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setView('catalog')}
                >
                  <Plus size={14} />
                  <span>Add Card</span>
                </button>
              </div>

              {cards.length === 0 ? (
                <div className="empty-state" style={{ padding: '28px 16px' }}>
                  <CreditCard size={24} style={{ color: 'var(--ink-muted)' }} />
                  <h3>No cards in your ledger yet</h3>
                  <p>Pick your cards from the verified 2026 catalog to pre-fill annual fees and perks.</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setView('catalog')}
                  >
                    <Plus size={14} />
                    <span>Browse Card Catalog</span>
                  </button>
                </div>
              ) : (
                <>
                  {activeCards.length > 0 && (
                    <div className="form-section">
                      <h3 className="form-section-title">Active Cards ({activeCards.length})</h3>
                      <div className="card-list">
                        {activeCards.map((card) => {
                          const count = creditCountByCard.get(card.card_id) ?? 0;
                          const matched = matchCardToCatalog(card);
                          const cardDiff = diffByCardId.get(card.card_id);
                          return (
                            <div key={card.card_id} className="wallet-card-row">
                              <span
                                className="card-accent-bar"
                                style={{ background: card.accent || 'var(--ink-muted)' }}
                                aria-hidden="true"
                              />
                              <div className="wallet-card-info">
                                <div className="wallet-card-title-row">
                                  <span className="wallet-card-name">{card.name}</span>
                                  {card.owner && <span className="tag tag-enroll">{card.owner}</span>}
                                  {cardDiff && (
                                    <button
                                      type="button"
                                      className="tag-update-pill"
                                      onClick={() => setView('updates')}
                                    >
                                      {cardDiff.totalChanges}{' '}
                                      {cardDiff.totalChanges === 1 ? 'update' : 'updates'}
                                    </button>
                                  )}
                                </div>
                                <div className="wallet-card-meta">
                                  <span>{card.issuer}</span>
                                  <span className="meta-sep">·</span>
                                  <span className="mono">{formatCurrency(card.annual_fee)}/yr</span>
                                  <span className="meta-sep">·</span>
                                  <span>
                                    {count} {count === 1 ? 'credit' : 'credits'}
                                  </span>
                                  {card.open_date && (
                                    <>
                                      <span className="meta-sep">·</span>
                                      <span className="mono">Opened {card.open_date}</span>
                                    </>
                                  )}
                                </div>
                                {matched && (
                                  <div className="wallet-card-sub">
                                    Verified <span className="mono">{matched.last_verified}</span>
                                  </div>
                                )}
                              </div>
                              <div className="wallet-card-actions">
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  style={{ padding: '5px 8px', fontSize: '0.76rem' }}
                                  onClick={() => onAddCreditForCard(card.card_id)}
                                  title={`Add credit for ${card.short_name}`}
                                >
                                  <Plus size={13} />
                                  <span>Credit</span>
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-icon btn-ghost"
                                  onClick={() => loadFormForEdit(card)}
                                  title={`Edit ${card.short_name}`}
                                  aria-label={`Edit ${card.name}`}
                                >
                                  <Pencil size={14} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {inactiveCards.length > 0 && (
                    <div className="form-section">
                      <h3 className="form-section-title">
                        Closed / Downgraded ({inactiveCards.length})
                      </h3>
                      <div className="card-list">
                        {inactiveCards.map((card) => (
                          <div key={card.card_id} className="wallet-card-row is-inactive">
                            <span
                              className="card-accent-bar"
                              style={{ background: card.accent || 'var(--ink-muted)' }}
                              aria-hidden="true"
                            />
                            <div className="wallet-card-info">
                              <div className="wallet-card-title-row">
                                <span className="wallet-card-name">{card.name}</span>
                                <span className="tag tag-enroll">{card.status}</span>
                              </div>
                              <div className="wallet-card-meta">
                                <span>{card.issuer}</span>
                                <span className="meta-sep">·</span>
                                <span className="mono">{formatCurrency(card.annual_fee)}/yr</span>
                              </div>
                            </div>
                            <div className="wallet-card-actions">
                              <button
                                type="button"
                                className="btn btn-icon btn-ghost"
                                onClick={() => loadFormForEdit(card)}
                                title={`Edit ${card.short_name}`}
                                aria-label={`Edit ${card.name}`}
                              >
                                <Pencil size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {view === 'catalog' && !selectedTemplate && (
            <>
              <div className="catalog-meta-bar">
                <span className="field-hint">
                  Verified against official issuer pages on{' '}
                  <strong className="mono">{CARD_CATALOG.lastAudited}</strong>.
                </span>
              </div>

              <div className="search-wrap catalog-search-wrap">
                <Search size={14} className="search-icon" aria-hidden="true" />
                <input
                  id="input-catalog-search"
                  type="text"
                  className="search-input"
                  placeholder="Search cards by name, issuer, or perk (e.g., Resy, CSR, United)…"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                />
                {catalogSearch && (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={() => setCatalogSearch('')}
                    aria-label="Clear catalog search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="issuer-pill-row" role="group" aria-label="Filter catalog by issuer">
                <button
                  type="button"
                  className={`toggle-chip ${issuerFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setIssuerFilter('all')}
                >
                  All ({CARD_CATALOG.cards.length})
                </button>
                {CATALOG_ISSUERS.map((iss) => (
                  <button
                    key={iss}
                    type="button"
                    className={`toggle-chip ${issuerFilter === iss ? 'active' : ''}`}
                    onClick={() => setIssuerFilter(iss)}
                  >
                    {iss === 'American Express'
                      ? 'Amex'
                      : iss === 'Bank of America'
                        ? 'BofA'
                        : iss}
                  </button>
                ))}
              </div>

              {filteredCatalog.length === 0 ? (
                <div className="empty-state" style={{ padding: '24px 16px' }}>
                  <h3>No catalog matches</h3>
                  <p>Can&apos;t find your card? You can add any card manually with custom perks.</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      loadFormForCustom();
                      setName(catalogSearch.trim());
                      setView('custom');
                    }}
                  >
                    <Plus size={14} />
                    <span>Add Custom Card</span>
                  </button>
                </div>
              ) : (
                <div className="card-list">
                  {filteredCatalog.map((tpl) => {
                    const annualVal = getCatalogCardAnnualizedCredits(tpl);
                    const activePerkCount = tpl.credits.filter(
                      (c) => c.default_tracking_mode !== 'ignore',
                    ).length;
                    const alreadyOwned = ownedCatalogIds.has(tpl.catalog_id);

                    return (
                      <button
                        key={tpl.catalog_id}
                        type="button"
                        className="catalog-card-item"
                        data-catalog-id={tpl.catalog_id}
                        onClick={() => selectCatalogTemplate(tpl)}
                      >
                        <span
                          className="card-accent-bar"
                          style={{ background: tpl.accent }}
                          aria-hidden="true"
                        />
                        <div className="wallet-card-info">
                          <div className="wallet-card-title-row">
                            <span className="wallet-card-name">{tpl.name}</span>
                            {alreadyOwned && (
                              <span className="tag tag-owned">
                                <Check size={10} />
                                <span>In Wallet</span>
                              </span>
                            )}
                          </div>
                          <div className="wallet-card-meta">
                            <span>{tpl.issuer}</span>
                            <span className="meta-sep">·</span>
                            <span className="mono">{formatCurrency(tpl.annual_fee)} AF</span>
                            {activePerkCount > 0 ? (
                              <>
                                <span className="meta-sep">·</span>
                                <span>
                                  {activePerkCount} {activePerkCount === 1 ? 'perk' : 'perks'} (
                                  <span className="mono">{formatCurrency(annualVal)}/yr</span>)
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="meta-sep">·</span>
                                <span>No statement credits</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="catalog-select-cta">Select</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {isFormView && (
            <form id="card-editor-form" className="form-section" onSubmit={handleCardFormSubmit}>
              {selectedTemplate && (
                <div className="form-back-row">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: '4px 8px' }}
                    onClick={() => setSelectedTemplate(null)}
                  >
                    <ArrowLeft size={14} />
                    <span>Back to Catalog</span>
                  </button>
                  <a
                    href={selectedTemplate.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="source-link"
                  >
                    <span>Official terms</span>
                    <ExternalLink size={12} />
                  </a>
                </div>
              )}

              {view === 'edit' && editingCard && (
                <div className="form-back-row">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: '4px 8px' }}
                    onClick={() => {
                      setEditingCard(null);
                      setView('wallet');
                    }}
                  >
                    <ArrowLeft size={14} />
                    <span>Back to My Cards</span>
                  </button>
                  {editingCatalogMatch && (
                    <a
                      href={editingCatalogMatch.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="source-link"
                    >
                      <span>Verified {editingCatalogMatch.last_verified}</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              )}

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="card-name">Card Name</label>
                  <input
                    id="card-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Platinum Card"
                  />
                </div>
                <div className="field">
                  <label htmlFor="card-short-name">Short Label</label>
                  <input
                    id="card-short-name"
                    type="text"
                    required
                    value={shortName}
                    onChange={(e) => setShortName(e.target.value)}
                    placeholder="e.g., Amex Plat"
                  />
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="card-issuer">Issuer</label>
                  <input
                    id="card-issuer"
                    type="text"
                    required
                    value={issuer}
                    onChange={(e) => setIssuer(e.target.value)}
                    placeholder="American Express, Chase…"
                  />
                </div>
                <div className="field">
                  <label htmlFor="card-owner">Owner / Player</label>
                  <input
                    id="card-owner"
                    type="text"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    placeholder="P1, P2…"
                  />
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="card-annual-fee">Annual Fee ($)</label>
                  <input
                    id="card-annual-fee"
                    type="number"
                    min="0"
                    step="1"
                    required
                    className="mono"
                    value={annualFee}
                    onChange={(e) => setAnnualFee(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="card-open-date">Open Date (for anniversary resets)</label>
                  <input
                    id="card-open-date"
                    type="date"
                    className="mono"
                    value={openDate}
                    onChange={(e) => handleOpenDateChange(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-grid-2">
                <div className="field">
                  <label htmlFor="card-af-month">AF Due Month (1–12)</label>
                  <input
                    id="card-af-month"
                    type="number"
                    min="1"
                    max="12"
                    className="mono"
                    value={afDueMonth}
                    onChange={(e) => {
                      setAfMonthTouched(true);
                      setAfDueMonth(e.target.value);
                    }}
                    placeholder="e.g., 3"
                  />
                </div>
                {(view === 'edit' || view === 'custom') && (
                  <div className="field">
                    <label htmlFor="card-status">Status</label>
                    <select
                      id="card-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as CardStatus)}
                    >
                      <option value="active">Active</option>
                      <option value="closed">Closed</option>
                      <option value="downgraded">Downgraded</option>
                    </select>
                  </div>
                )}
              </div>

              {view === 'edit' && status !== 'active' && (
                <p className="field-hint" style={{ margin: 0 }}>
                  Closed and downgraded cards are hidden from the active queue while preserving your
                  historical usage logs.
                </p>
              )}

              <div className="field">
                <label>Card Accent Color</label>
                <div className="swatch-row">
                  {ACCENT_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`swatch-btn ${accent.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                      style={{ background: hex }}
                      onClick={() => setAccent(hex)}
                      aria-label={`Select color ${hex}`}
                    />
                  ))}
                  <input
                    type="color"
                    className="swatch-picker"
                    value={/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#3F4B5B'}
                    onChange={(e) => setAccent(e.target.value)}
                    title="Pick custom color"
                    aria-label="Pick custom accent color"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="card-notes">Notes (optional)</label>
                <textarea
                  id="card-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Retention offer notes, downgrade path, renewal reminders…"
                />
              </div>

              {selectedTemplate && (
                <div className="form-section" style={{ marginTop: 4 }}>
                  <div className="perk-checklist-header">
                    <h3 className="form-section-title">
                      Statement Credits ({selectedCreditsCount} / {selectedTemplate.credits.length})
                    </h3>
                    {selectedTemplate.credits.length > 0 && (
                      <div className="perk-preset-links">
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => applySelectionPreset('recommended')}
                        >
                          Recommended
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => applySelectionPreset('all')}
                        >
                          All
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => applySelectionPreset('none')}
                        >
                          None
                        </button>
                      </div>
                    )}
                  </div>

                  {selectedTemplate.credits.length === 0 ? (
                    <p className="field-hint" style={{ margin: 0, lineHeight: 1.5 }}>
                      No recurring statement credits on this card — it will be tracked in your
                      wallet and annual fee total, and you can add custom perks anytime.
                    </p>
                  ) : (
                    <div className="perk-checklist">
                      {selectedTemplate.credits.map((tpl) => {
                        const sel = creditSelections[tpl.template_id] ?? {
                          selected: false,
                          trackingMode: 'track',
                        };
                        return (
                          <div
                            key={tpl.template_id}
                            className={`perk-check-row ${sel.selected ? 'selected' : ''}`}
                          >
                            <label className="perk-check-label">
                              <input
                                type="checkbox"
                                checked={sel.selected}
                                onChange={() => toggleTemplateCredit(tpl.template_id)}
                              />
                              <div className="perk-check-text">
                                <div className="credit-title-line">
                                  <span className="perk-check-name">{tpl.name}</span>
                                  {tpl.period_overrides && (
                                    <span className="tag tag-override">
                                      <Sparkles size={9} />
                                      <span>{tpl.period_overrides}</span>
                                    </span>
                                  )}
                                  {tpl.enrollment_required && (
                                    <span className="tag tag-enroll">Enroll</span>
                                  )}
                                  {tpl.effective_to && (
                                    <span className="tag tag-enroll">Ends {tpl.effective_to}</span>
                                  )}
                                </div>
                                <div className="wallet-card-meta">
                                  <span className="mono">
                                    {formatCurrency(tpl.amount)}
                                    {FREQ_SHORT[tpl.frequency] || ''}
                                  </span>
                                  <span className="meta-sep">·</span>
                                  <span>
                                    {tpl.reset_basis === 'anniversary' ? 'Anniversary' : 'Calendar'}
                                  </span>
                                  {tpl.default_tracking_mode === 'ignore' && (
                                    <>
                                      <span className="meta-sep">·</span>
                                      <span>Niche perk</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </label>

                            {sel.selected && (
                              <button
                                type="button"
                                className={`mode-pill ${sel.trackingMode === 'autopilot' ? 'autopilot' : ''}`}
                                onClick={() => toggleTemplateCreditMode(tpl.template_id)}
                                title="Click to toggle between Track actively and Autopilot"
                              >
                                {sel.trackingMode === 'autopilot' ? 'Autopilot' : 'Track'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </form>
          )}
        </div>

        {isFormView && (
          <div className="drawer-footer">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                if (selectedTemplate) setSelectedTemplate(null);
                else if (view === 'edit') {
                  setEditingCard(null);
                  setView('wallet');
                } else {
                  onClose();
                }
              }}
            >
              Cancel
            </button>
            <button
              id="btn-save-card"
              type="submit"
              form="card-editor-form"
              className="btn btn-primary"
              disabled={saving || !name.trim()}
            >
              {saving
                ? 'Saving…'
                : view === 'edit'
                  ? 'Save Card'
                  : selectedTemplate && selectedCreditsCount > 0
                    ? `Add Card + ${selectedCreditsCount} ${selectedCreditsCount === 1 ? 'Credit' : 'Credits'}`
                    : 'Add Card'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface DiffCardPanelProps {
  diff: CardCatalogDiff;
  allCredits: Credit[];
  onApply: (cardUpdate: Card | null, creditUpdates: Credit[], cardLabel: string) => Promise<void>;
}

function DiffCardPanel({ diff, allCredits, onApply }: DiffCardPanelProps) {
  const [applyAnnualFee, setApplyAnnualFee] = useState(Boolean(diff.annualFeeChange));
  const [selectedUpdated, setSelectedUpdated] = useState<Set<string>>(
    () => new Set(diff.updatedCredits.map((u) => u.existing.credit_id)),
  );
  const [selectedRetired, setSelectedRetired] = useState<Set<string>>(
    () => new Set(diff.retiredCredits.map((r) => r.existing.credit_id)),
  );
  const [selectedNew, setSelectedNew] = useState<Set<string>>(
    () => new Set(diff.newCredits.map((n) => n.template_id)),
  );
  const [applying, setApplying] = useState(false);

  const selectedCount =
    (applyAnnualFee && diff.annualFeeChange ? 1 : 0) +
    selectedUpdated.size +
    selectedRetired.size +
    selectedNew.size;

  function toggleInSet(setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleApplyClick() {
    if (selectedCount === 0) return;
    setApplying(true);
    try {
      const selection: CatalogDiffSelection = {
        applyAnnualFee,
        updatedCreditIds: selectedUpdated,
        retiredCreditIds: selectedRetired,
        newTemplateIds: selectedNew,
      };
      const { cardUpdate, creditUpdates } = buildCatalogDiffPatch(
        diff,
        selection,
        new Set(allCredits.map((c) => c.credit_id)),
      );
      await onApply(cardUpdate, creditUpdates, diff.card.short_name);
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="diff-card">
      <div className="diff-card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <span
            className="group-swatch"
            style={{ background: diff.card.accent || diff.catalogCard.accent }}
            aria-hidden="true"
          />
          <div style={{ minWidth: 0 }}>
            <div className="wallet-card-name">{diff.card.name}</div>
            <div className="wallet-card-sub">
              {diff.catalogCard.issuer} · Verified {diff.catalogCard.last_verified}
            </div>
          </div>
        </div>
        <a
          href={diff.catalogCard.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="source-link"
        >
          <span>Terms</span>
          <ExternalLink size={12} />
        </a>
      </div>

      <div className="diff-card-body">
        {diff.annualFeeChange && (
          <label className="diff-row">
            <input
              type="checkbox"
              checked={applyAnnualFee}
              onChange={(e) => setApplyAnnualFee(e.target.checked)}
            />
            <div className="diff-row-content">
              <div className="credit-title-line">
                <span className="diff-badge fee">Annual Fee</span>
                <strong className="mono">
                  {formatCurrency(diff.annualFeeChange.current)} →{' '}
                  {formatCurrency(diff.annualFeeChange.latest)}
                </strong>
              </div>
              <span className="field-hint">Updates the card&apos;s annual fee in your Sheet.</span>
            </div>
          </label>
        )}

        {diff.updatedCredits.map((item) => (
          <label key={item.existing.credit_id} className="diff-row">
            <input
              type="checkbox"
              checked={selectedUpdated.has(item.existing.credit_id)}
              onChange={() => toggleInSet(setSelectedUpdated, item.existing.credit_id)}
            />
            <div className="diff-row-content">
              <div className="credit-title-line">
                <span className="diff-badge changed">Changed</span>
                <strong>{item.existing.name}</strong>
              </div>
              <span className="field-hint mono">{item.changedFields.join(' · ')}</span>
            </div>
          </label>
        ))}

        {diff.retiredCredits.map((item) => (
          <label key={item.existing.credit_id} className="diff-row">
            <input
              type="checkbox"
              checked={selectedRetired.has(item.existing.credit_id)}
              onChange={() => toggleInSet(setSelectedRetired, item.existing.credit_id)}
            />
            <div className="diff-row-content">
              <div className="credit-title-line">
                <span className="diff-badge retired">Retired</span>
                <strong>{item.existing.name}</strong>
              </div>
              <span className="field-hint">
                Sets end date to <span className="mono">{item.retired.ended_on}</span>
                {item.retired.note ? ` — ${item.retired.note}` : ''}
              </span>
            </div>
          </label>
        ))}

        {diff.newCredits.map((tpl) => (
          <label key={tpl.template_id} className="diff-row">
            <input
              type="checkbox"
              checked={selectedNew.has(tpl.template_id)}
              onChange={() => toggleInSet(setSelectedNew, tpl.template_id)}
            />
            <div className="diff-row-content">
              <div className="credit-title-line">
                <span className="diff-badge new">New Perk</span>
                <strong>{tpl.name}</strong>
                <span className="mono field-hint">
                  {formatCurrency(tpl.amount)}
                  {FREQ_SHORT[tpl.frequency] || ''}
                </span>
              </div>
              {tpl.notes && <span className="field-hint">{tpl.notes}</span>}
            </div>
          </label>
        ))}
      </div>

      <div className="diff-card-footer">
        <span className="field-hint">
          {selectedCount} of {diff.totalChanges} selected
        </span>
        <button
          type="button"
          className="btn btn-emerald"
          disabled={applying || selectedCount === 0}
          onClick={() => void handleApplyClick()}
        >
          {applying ? 'Applying…' : `Apply ${selectedCount} ${selectedCount === 1 ? 'Update' : 'Updates'}`}
        </button>
      </div>
    </div>
  );
}
