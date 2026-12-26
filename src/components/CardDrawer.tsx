import { type FormEvent, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Frame, FrameFooter, FrameHeader, FramePanel } from '@/components/ui/frame';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useIsMobile } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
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
  open: boolean;
  initialView: CardDrawerTab;
  editCardId: string | null;
  cards: Card[];
  credits: Credit[];
  catalogDiffs: CardCatalogDiff[];
  referenceDate: string;
  onOpenChange: (open: boolean) => void;
  onSaveCard: (card: Card, isNew: boolean) => Promise<void>;
  onAddCardWithCredits: (card: Card, credits: Credit[]) => Promise<void>;
  onApplyCatalogDiff: (
    cardUpdate: Card | null,
    creditUpdates: Credit[],
    cardLabel: string,
  ) => Promise<void>;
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

const CARD_STATUS_OPTIONS: { value: CardStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'closed', label: 'Closed' },
  { value: 'downgraded', label: 'Downgraded' },
];

interface TemplateCreditSelection {
  selected: boolean;
  trackingMode: TrackingMode;
}

export function CardDrawer({
  open,
  initialView,
  editCardId,
  cards,
  credits,
  catalogDiffs,
  referenceDate,
  onOpenChange,
  onSaveCard,
  onAddCardWithCredits,
  onApplyCatalogDiff,
}: CardDrawerProps) {
  const isMobile = useIsMobile();

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      position={isMobile ? 'bottom' : 'right'}
    >
      <DrawerPopup
        variant={isMobile ? 'default' : 'inset'}
        showBar={isMobile}
        showCloseButton={!isMobile}
        className={cn(
          isMobile ? '[--drawer-height:min(92dvh,800px)]' : 'sm:max-w-xl',
        )}
      >
        <CardDrawerContent
          key={`${initialView}:${editCardId ?? 'none'}:${open ? 'open' : 'closed'}`}
          initialView={initialView}
          editCardId={editCardId}
          cards={cards}
          credits={credits}
          catalogDiffs={catalogDiffs}
          referenceDate={referenceDate}
          onClose={() => onOpenChange(false)}
          onSaveCard={onSaveCard}
          onAddCardWithCredits={onAddCardWithCredits}
          onApplyCatalogDiff={onApplyCatalogDiff}
        />
      </DrawerPopup>
    </Drawer>
  );
}

interface CardDrawerContentProps {
  initialView: CardDrawerTab;
  editCardId: string | null;
  cards: Card[];
  credits: Credit[];
  catalogDiffs: CardCatalogDiff[];
  referenceDate: string;
  onClose: () => void;
  onSaveCard: CardDrawerProps['onSaveCard'];
  onAddCardWithCredits: CardDrawerProps['onAddCardWithCredits'];
  onApplyCatalogDiff: CardDrawerProps['onApplyCatalogDiff'];
}

function CardDrawerContent({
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
}: CardDrawerContentProps) {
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
    <>
      <DrawerHeader className="gap-1.5 pb-3">
        <DrawerTitle className="pr-8 text-base font-semibold tracking-[-0.015em]">
          {view === 'edit' && editingCard
            ? `Edit ${editingCard.short_name}`
            : selectedTemplate
              ? `Add ${selectedTemplate.name}`
              : 'Cards & Catalog'}
        </DrawerTitle>
        <DrawerDescription className="text-xs">
          {view === 'edit'
            ? 'Updates your Cards tab in Google Sheets (or local demo store)'
            : selectedTemplate
              ? `${selectedTemplate.issuer} · Verified ${selectedTemplate.last_verified}`
              : `${activeCards.length} active ${activeCards.length === 1 ? 'card' : 'cards'} · ${formatCurrency(totalActiveAf)}/yr total annual fees`}
        </DrawerDescription>

        {view !== 'edit' && !selectedTemplate && (
          <div className="pt-2">
            <Tabs
              value={view}
              onValueChange={(next) => {
                const nextTab = next as CardDrawerTab;
                if (nextTab === 'custom') loadFormForCustom();
                setView(nextTab);
              }}
              className="w-full"
            >
              <TabsList className="w-full" size="sm">
                <TabsTab id="tab-cards-wallet" value="wallet">
                  My Cards ({cards.length})
                </TabsTab>
                <TabsTab id="tab-cards-catalog" value="catalog">
                  Catalog ({CARD_CATALOG.cards.length})
                </TabsTab>
                <TabsTab id="tab-cards-custom" value="custom">
                  Custom
                </TabsTab>
                {catalogDiffs.length > 0 && (
                  <TabsTab id="tab-cards-updates" value="updates">
                    <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                    <span>Updates ({catalogDiffs.length})</span>
                  </TabsTab>
                )}
              </TabsList>
            </Tabs>
          </div>
        )}
      </DrawerHeader>

      <DrawerPanel className="space-y-5">
        {view === 'updates' && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Comparing your active cards against the verified{' '}
              <strong className="font-mono font-medium text-foreground">
                {CARD_CATALOG.lastAudited}
              </strong>{' '}
              catalog. Applying updates refreshes issuer fees and credit schedules while keeping
              your personal valuations and tracking modes intact.
            </p>
            {catalogDiffs.length === 0 ? (
              <Frame>
                <FramePanel className="p-0">
                  <Empty className="py-10">
                    <EmptyHeader>
                      <EmptyTitle className="text-sm font-semibold">
                        All cards are up to date
                      </EmptyTitle>
                      <EmptyDescription>
                        Your active cards match the latest verified catalog terms.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </FramePanel>
              </Frame>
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Add cards from our verified 2026 catalog or enter any card manually.
              </span>
              <Button
                id="btn-wallet-add-card"
                size="sm"
                onClick={() => setView('catalog')}
              >
                <Plus className="size-3.5" />
                <span>Add Card</span>
              </Button>
            </div>

            {cards.length === 0 ? (
              <Frame>
                <FramePanel className="p-0">
                  <Empty className="py-10">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <CreditCard />
                      </EmptyMedia>
                      <EmptyTitle className="text-sm font-semibold">
                        No cards in your ledger yet
                      </EmptyTitle>
                      <EmptyDescription>
                        Pick your cards from the verified 2026 catalog to pre-fill annual fees and
                        perks.
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button size="sm" onClick={() => setView('catalog')}>
                        <Plus className="size-3.5" />
                        <span>Browse Card Catalog</span>
                      </Button>
                    </EmptyContent>
                  </Empty>
                </FramePanel>
              </Frame>
            ) : (
              <div className="space-y-5">
                {activeCards.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                      Active Cards ({activeCards.length})
                    </h3>
                    <Frame>
                      <FramePanel className="overflow-hidden divide-y divide-border p-0">
                        {activeCards.map((card) => {
                          const count = creditCountByCard.get(card.card_id) ?? 0;
                          const matched = matchCardToCatalog(card);
                          const cardDiff = diffByCardId.get(card.card_id);
                          return (
                            <div
                              key={card.card_id}
                              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/35"
                            >
                              <span
                                className="h-10 w-1 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: card.accent || 'var(--muted-foreground)',
                                }}
                                aria-hidden="true"
                              />
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {card.name}
                                  </span>
                                  {card.owner && (
                                    <Badge size="sm" variant="outline" className="text-muted-foreground">
                                      {card.owner}
                                    </Badge>
                                  )}
                                  {cardDiff && (
                                    <Badge
                                      size="sm"
                                      variant="warning"
                                      render={
                                        <button
                                          type="button"
                                          onClick={() => setView('updates')}
                                        />
                                      }
                                    >
                                      {cardDiff.totalChanges}{' '}
                                      {cardDiff.totalChanges === 1 ? 'update' : 'updates'}
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                  <span>{card.issuer}</span>
                                  <span className="opacity-45">·</span>
                                  <span className="font-mono tabular-nums">
                                    {formatCurrency(card.annual_fee)}/yr
                                  </span>
                                  <span className="opacity-45">·</span>
                                  <span>
                                    {count} {count === 1 ? 'credit' : 'credits'}
                                  </span>
                                  {card.open_date && (
                                    <>
                                      <span className="opacity-45">·</span>
                                      <span className="font-mono tabular-nums">
                                        Opened {card.open_date}
                                      </span>
                                    </>
                                  )}
                                </div>
                                {matched && (
                                  <div className="text-[11px] text-muted-foreground/80">
                                    Verified{' '}
                                    <span className="font-mono">{matched.last_verified}</span>
                                  </div>
                                )}
                              </div>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                onClick={() => loadFormForEdit(card)}
                                title={`Edit ${card.short_name}`}
                                aria-label={`Edit ${card.name}`}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                            </div>
                          );
                        })}
                      </FramePanel>
                    </Frame>
                  </div>
                )}

                {inactiveCards.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                      Closed / Downgraded ({inactiveCards.length})
                    </h3>
                    <Frame>
                      <FramePanel className="overflow-hidden divide-y divide-border p-0">
                        {inactiveCards.map((card) => (
                          <div
                            key={card.card_id}
                            className="flex items-center gap-3 px-4 py-3 opacity-65 transition-opacity hover:opacity-100"
                          >
                            <span
                              className="h-8 w-1 shrink-0 rounded-full"
                              style={{ backgroundColor: card.accent || 'var(--muted-foreground)' }}
                              aria-hidden="true"
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {card.name}
                                </span>
                                <Badge size="sm" variant="secondary">
                                  {card.status}
                                </Badge>
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                <span>{card.issuer}</span>
                                <span className="opacity-45">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatCurrency(card.annual_fee)}/yr
                                </span>
                              </div>
                            </div>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => loadFormForEdit(card)}
                              title={`Edit ${card.short_name}`}
                              aria-label={`Edit ${card.name}`}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          </div>
                        ))}
                      </FramePanel>
                    </Frame>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {view === 'catalog' && !selectedTemplate && (
          <div className="space-y-3.5">
            <p className="text-xs text-muted-foreground">
              Verified against official issuer pages on{' '}
              <strong className="font-mono font-medium text-foreground">
                {CARD_CATALOG.lastAudited}
              </strong>
              .
            </p>

            <InputGroup>
              <InputGroupAddon align="inline-start">
                <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                id="input-catalog-search"
                size="sm"
                type="text"
                placeholder="Search cards by name, issuer, or perk (e.g., Resy, CSR, United)…"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
              />
              {catalogSearch && (
                <InputGroupAddon align="inline-end">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => setCatalogSearch('')}
                    aria-label="Clear catalog search"
                  >
                    <X className="size-3" />
                  </Button>
                </InputGroupAddon>
              )}
            </InputGroup>

            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter catalog by issuer"
            >
              <button
                type="button"
                aria-pressed={issuerFilter === 'all'}
                onClick={() => setIssuerFilter('all')}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
                  issuerFilter === 'all'
                    ? 'border-primary/20 bg-primary text-primary-foreground'
                    : 'border-input bg-background text-muted-foreground hover:bg-accent/60 hover:text-foreground dark:bg-input/32',
                )}
              >
                All ({CARD_CATALOG.cards.length})
              </button>
              {CATALOG_ISSUERS.map((iss) => {
                const isActive = issuerFilter === iss;
                return (
                  <button
                    key={iss}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setIssuerFilter(iss)}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
                      isActive
                        ? 'border-primary/20 bg-primary text-primary-foreground'
                        : 'border-input bg-background text-muted-foreground hover:bg-accent/60 hover:text-foreground dark:bg-input/32',
                    )}
                  >
                    {iss === 'American Express'
                      ? 'Amex'
                      : iss === 'Bank of America'
                        ? 'BofA'
                        : iss}
                  </button>
                );
              })}
            </div>

            {filteredCatalog.length === 0 ? (
              <Frame>
                <FramePanel className="p-0">
                  <Empty className="py-10">
                    <EmptyHeader>
                      <EmptyTitle className="text-sm font-semibold">No catalog matches</EmptyTitle>
                      <EmptyDescription>
                        Can&apos;t find your card? You can add any card manually to track it in your
                        wallet.
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button
                        size="sm"
                        onClick={() => {
                          loadFormForCustom();
                          setName(catalogSearch.trim());
                          setView('custom');
                        }}
                      >
                        <Plus className="size-3.5" />
                        <span>Add Custom Card</span>
                      </Button>
                    </EmptyContent>
                  </Empty>
                </FramePanel>
              </Frame>
            ) : (
              <Frame>
                <FramePanel className="overflow-hidden divide-y divide-border p-0">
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
                        data-catalog-id={tpl.catalog_id}
                        onClick={() => selectCatalogTemplate(tpl)}
                        className="group flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none"
                      >
                        <span
                          className="h-9 w-1 shrink-0 rounded-full"
                          style={{ backgroundColor: tpl.accent }}
                          aria-hidden="true"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-foreground">
                              {tpl.name}
                            </span>
                            {alreadyOwned && (
                              <Badge size="sm" variant="success">
                                <Check className="size-2.5" />
                                <span>In Wallet</span>
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                            <span>{tpl.issuer}</span>
                            <span className="opacity-45">·</span>
                            <span className="font-mono tabular-nums">
                              {formatCurrency(tpl.annual_fee)} AF
                            </span>
                            {activePerkCount > 0 ? (
                              <>
                                <span className="opacity-45">·</span>
                                <span>
                                  {activePerkCount} {activePerkCount === 1 ? 'perk' : 'perks'} (
                                  <span className="font-mono tabular-nums">
                                    {formatCurrency(annualVal)}/yr
                                  </span>
                                  )
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="opacity-45">·</span>
                                <span>No statement credits</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                          <span>Select</span>
                          <ChevronRight className="size-3.5" />
                        </span>
                      </button>
                    );
                  })}
                </FramePanel>
              </Frame>
            )}
          </div>
        )}

        {isFormView && (
          <form id="card-editor-form" className="space-y-4" onSubmit={handleCardFormSubmit}>
            {selectedTemplate && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedTemplate(null)}
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Back to Catalog</span>
                </Button>
                <a
                  href={selectedTemplate.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span>Official terms</span>
                  <ExternalLink className="size-3" />
                </a>
              </div>
            )}

            {view === 'edit' && editingCard && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setEditingCard(null);
                    setView('wallet');
                  }}
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Back to My Cards</span>
                </Button>
                {editingCatalogMatch && (
                  <a
                    href={editingCatalogMatch.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span>Verified {editingCatalogMatch.last_verified}</span>
                    <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-name">Card Name</Label>
                <Input
                  id="card-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Platinum Card"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-short-name">Short Label</Label>
                <Input
                  id="card-short-name"
                  type="text"
                  required
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value)}
                  placeholder="e.g., Amex Plat"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-issuer">Issuer</Label>
                <Input
                  id="card-issuer"
                  type="text"
                  required
                  value={issuer}
                  onChange={(e) => setIssuer(e.target.value)}
                  placeholder="American Express, Chase…"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-owner">Owner / Player</Label>
                <Input
                  id="card-owner"
                  type="text"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  placeholder="P1, P2…"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-annual-fee">Annual Fee ($)</Label>
                <Input
                  id="card-annual-fee"
                  type="number"
                  min="0"
                  step="1"
                  required
                  className="font-mono"
                  value={annualFee}
                  onChange={(e) => setAnnualFee(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-open-date">Open Date (anniversary resets)</Label>
                <Input
                  id="card-open-date"
                  type="date"
                  className="font-mono"
                  value={openDate}
                  onChange={(e) => handleOpenDateChange(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-af-month">AF Due Month (1–12)</Label>
                <Input
                  id="card-af-month"
                  type="number"
                  min="1"
                  max="12"
                  className="font-mono"
                  value={afDueMonth}
                  onChange={(e) => {
                    setAfMonthTouched(true);
                    setAfDueMonth(e.target.value);
                  }}
                  placeholder="e.g., 3"
                />
              </div>
              {(view === 'edit' || view === 'custom') && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="card-status">Status</Label>
                  <Select
                    items={CARD_STATUS_OPTIONS}
                    value={status}
                    onValueChange={(v) => {
                      if (v) setStatus(v as CardStatus);
                    }}
                  >
                    <SelectTrigger id="card-status" className="min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup alignItemWithTrigger={false}>
                      {CARD_STATUS_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              )}
            </div>

            {view === 'edit' && status !== 'active' && (
              <p className="text-xs text-muted-foreground">
                Closed and downgraded cards are hidden from the active queue while preserving your
                historical usage logs.
              </p>
            )}

            <div className="flex flex-col gap-2">
              <Label>Card Accent Color</Label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((hex) => {
                  const selected = accent.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      className={cn(
                        'size-6 cursor-pointer rounded-full border border-black/15 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:border-white/20',
                        selected && 'ring-2 ring-foreground ring-offset-2 ring-offset-popover',
                      )}
                      style={{ backgroundColor: hex }}
                      onClick={() => setAccent(hex)}
                      aria-label={`Select color ${hex}`}
                    />
                  );
                })}
                <input
                  type="color"
                  className="size-6 cursor-pointer overflow-hidden rounded-full border border-input bg-transparent p-0"
                  value={/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#3F4B5B'}
                  onChange={(e) => setAccent(e.target.value)}
                  title="Pick custom color"
                  aria-label="Pick custom accent color"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-notes">Notes (optional)</Label>
              <Textarea
                id="card-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Retention offer notes, downgrade path, renewal reminders…"
              />
            </div>

            {selectedTemplate && (
              <div className="space-y-2.5 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                    Statement Credits ({selectedCreditsCount} / {selectedTemplate.credits.length})
                  </h3>
                  {selectedTemplate.credits.length > 0 && (
                    <div className="flex items-center gap-1">
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => applySelectionPreset('recommended')}
                      >
                        Recommended
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => applySelectionPreset('all')}
                      >
                        All
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => applySelectionPreset('none')}
                      >
                        None
                      </Button>
                    </div>
                  )}
                </div>

                {selectedTemplate.credits.length === 0 ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    No recurring statement credits on this card — it will be tracked in your wallet
                    and annual fee total.
                  </p>
                ) : (
                  <Frame>
                    <FramePanel className="overflow-hidden divide-y divide-border p-0">
                      {selectedTemplate.credits.map((tpl) => {
                        const sel = creditSelections[tpl.template_id] ?? {
                          selected: false,
                          trackingMode: 'track',
                        };
                        return (
                          <div
                            key={tpl.template_id}
                            className={cn(
                              'flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors',
                              sel.selected ? 'bg-background' : 'bg-muted/25 opacity-65',
                            )}
                          >
                            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                              <Checkbox
                                className="mt-0.5"
                                checked={sel.selected}
                                onCheckedChange={() => toggleTemplateCredit(tpl.template_id)}
                              />
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-medium text-foreground">
                                    {tpl.name}
                                  </span>
                                  {tpl.period_overrides && (
                                    <Badge size="sm" variant="warning" className="font-mono">
                                      <Sparkles className="size-2.5" />
                                      <span>{tpl.period_overrides}</span>
                                    </Badge>
                                  )}
                                  {tpl.enrollment_required && (
                                    <Badge size="sm" variant="outline" className="text-muted-foreground">
                                      Enroll
                                    </Badge>
                                  )}
                                  {tpl.effective_to && (
                                    <Badge size="sm" variant="outline" className="text-muted-foreground">
                                      Ends {tpl.effective_to}
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                                  <span className="font-mono tabular-nums">
                                    {formatCurrency(tpl.amount)}
                                    {FREQ_SHORT[tpl.frequency] || ''}
                                  </span>
                                  <span className="opacity-45">·</span>
                                  <span>
                                    {tpl.reset_basis === 'anniversary' ? 'Anniversary' : 'Calendar'}
                                  </span>
                                  {tpl.default_tracking_mode === 'ignore' && (
                                    <>
                                      <span className="opacity-45">·</span>
                                      <span>Niche perk</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </label>

                            {sel.selected && (
                              <Badge
                                size="sm"
                                variant={sel.trackingMode === 'autopilot' ? 'info' : 'secondary'}
                                render={
                                  <button
                                    type="button"
                                    onClick={() => toggleTemplateCreditMode(tpl.template_id)}
                                    title="Click to toggle between Track actively and Autopilot"
                                  />
                                }
                              >
                                {sel.trackingMode === 'autopilot' ? 'Autopilot' : 'Track'}
                              </Badge>
                            )}
                          </div>
                        );
                      })}
                    </FramePanel>
                  </Frame>
                )}
              </div>
            )}
          </form>
        )}
      </DrawerPanel>

      {isFormView && (
        <DrawerFooter>
          <Button
            variant="ghost"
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
          </Button>
          <Button
            id="btn-save-card"
            type="submit"
            form="card-editor-form"
            loading={saving}
            disabled={saving || !name.trim()}
          >
            {saving
              ? 'Saving…'
              : view === 'edit'
                ? 'Save Card'
                : selectedTemplate && selectedCreditsCount > 0
                  ? `Add Card + ${selectedCreditsCount} ${selectedCreditsCount === 1 ? 'Credit' : 'Credits'}`
                  : 'Add Card'}
          </Button>
        </DrawerFooter>
      )}
    </>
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
    <Frame>
      <FrameHeader className="flex-row items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
            style={{ backgroundColor: diff.card.accent || diff.catalogCard.accent }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-foreground">{diff.card.name}</div>
            <div className="text-[11px] text-muted-foreground">
              {diff.catalogCard.issuer} · Verified {diff.catalogCard.last_verified}
            </div>
          </div>
        </div>
        <a
          href={diff.catalogCard.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>Terms</span>
          <ExternalLink className="size-3" />
        </a>
      </FrameHeader>

      <FramePanel className="overflow-hidden divide-y divide-border p-0">
        {diff.annualFeeChange && (
          <label className="flex cursor-pointer items-start gap-2.5 px-3.5 py-3 hover:bg-muted/35">
            <Checkbox
              className="mt-0.5"
              checked={applyAnnualFee}
              onCheckedChange={(checked) => setApplyAnnualFee(Boolean(checked))}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge size="sm" variant="warning">
                  Annual Fee
                </Badge>
                <strong className="font-mono text-xs font-semibold tabular-nums">
                  {formatCurrency(diff.annualFeeChange.current)} →{' '}
                  {formatCurrency(diff.annualFeeChange.latest)}
                </strong>
              </div>
              <span className="text-xs text-muted-foreground">
                Updates the card&apos;s annual fee in your Sheet.
              </span>
            </div>
          </label>
        )}

        {diff.updatedCredits.map((item) => (
          <label
            key={item.existing.credit_id}
            className="flex cursor-pointer items-start gap-2.5 px-3.5 py-3 hover:bg-muted/35"
          >
            <Checkbox
              className="mt-0.5"
              checked={selectedUpdated.has(item.existing.credit_id)}
              onCheckedChange={() => toggleInSet(setSelectedUpdated, item.existing.credit_id)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge size="sm" variant="info">
                  Changed
                </Badge>
                <strong className="text-xs font-semibold text-foreground">
                  {item.existing.name}
                </strong>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {item.changedFields.join(' · ')}
              </span>
            </div>
          </label>
        ))}

        {diff.retiredCredits.map((item) => (
          <label
            key={item.existing.credit_id}
            className="flex cursor-pointer items-start gap-2.5 px-3.5 py-3 hover:bg-muted/35"
          >
            <Checkbox
              className="mt-0.5"
              checked={selectedRetired.has(item.existing.credit_id)}
              onCheckedChange={() => toggleInSet(setSelectedRetired, item.existing.credit_id)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge size="sm" variant="error">
                  Retired
                </Badge>
                <strong className="text-xs font-semibold text-foreground">
                  {item.existing.name}
                </strong>
              </div>
              <span className="text-xs text-muted-foreground">
                Sets end date to <span className="font-mono">{item.retired.ended_on}</span>
                {item.retired.note ? ` — ${item.retired.note}` : ''}
              </span>
            </div>
          </label>
        ))}

        {diff.newCredits.map((tpl) => (
          <label
            key={tpl.template_id}
            className="flex cursor-pointer items-start gap-2.5 px-3.5 py-3 hover:bg-muted/35"
          >
            <Checkbox
              className="mt-0.5"
              checked={selectedNew.has(tpl.template_id)}
              onCheckedChange={() => toggleInSet(setSelectedNew, tpl.template_id)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge size="sm" variant="success">
                  New Perk
                </Badge>
                <strong className="text-xs font-semibold text-foreground">{tpl.name}</strong>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatCurrency(tpl.amount)}
                  {FREQ_SHORT[tpl.frequency] || ''}
                </span>
              </div>
              {tpl.notes && <span className="text-xs text-muted-foreground">{tpl.notes}</span>}
            </div>
          </label>
        ))}
      </FramePanel>

      <FrameFooter className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <span className="text-xs text-muted-foreground tabular-nums">
          {selectedCount} of {diff.totalChanges} selected
        </span>
        <Button
          size="sm"
          loading={applying}
          disabled={applying || selectedCount === 0}
          onClick={() => void handleApplyClick()}
          className="border-success bg-success text-white hover:bg-success/90 dark:text-stone-950"
        >
          {applying
            ? 'Applying…'
            : `Apply ${selectedCount} ${selectedCount === 1 ? 'Update' : 'Updates'}`}
        </Button>
      </FrameFooter>
    </Frame>
  );
}
