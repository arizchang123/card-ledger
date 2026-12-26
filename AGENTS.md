# AGENTS.md — Card Ledger

Guidance for coding agents working in `arizchang123/card-ledger`.

## 1. Project Overview & Non-Negotiables

Card Ledger is a **zero-server ($0/mo)** personal credit card **Credits & Action Queue** PWA deployed as a static site on GitHub Pages, backed by each user's own private Google Sheet via a Google Apps Script JSON API.

- **Public repository — zero personal data:** Never commit personal card portfolios, real balances, personal names/emails, live Google Sheet IDs, Apps Script `/exec` URLs, or `API_SECRET`s. All user data lives exclusively in the user's private Google Sheet and browser `localStorage`.
- **Zero-server constraint:** Keep hosting and runtime costs at `$0/mo` (static bundle + Apps Script + GitHub Actions). Do not introduce paid backends, external auth servers, or server-side databases.
- **Desktop + iOS Home Screen PWA:** Preserve `viewport-fit=cover`, safe-area padding (`env(safe-area-inset-*)`), relative asset paths (`base: './'`), cache-first `localStorage` startup, and `#pair=...` QR pairing.
- **Demo-first + optimistic UX:** Every mutation must work identically in Demo Mode and Live Sheets Mode, apply optimistically to local state + cache, and roll back cleanly to `prevSnapshot` on sync error.

## 2. Tech Stack & Dependencies

Runtime (`package.json`):
- **React 19** (`react`, `react-dom`) + **TypeScript 7** (`typescript ~7.1.2`)
- **Vite 8** (`vite`, `@vitejs/plugin-react`) with `base: './'` for GitHub Pages subpath builds (`/card-ledger/`)
- **Tailwind CSS v4** (`tailwindcss`, `@tailwindcss/vite`) — CSS-first tokens in `src/index.css` (no `tailwind.config.*`)
- **coss ui** (`@coss` registry in `components.json`) built on **`@base-ui/react`** + `class-variance-authority`, `clsx`, `tailwind-merge`
- **Icons & QR:** `lucide-react`, `qrcode`

Tooling & CI (Node 22):
- **Tests:** `vitest` (`src/lib/*.test.ts`)
- **Lint:** `oxlint` (`.oxlintrc.json`)
- **Catalog validation:** `scripts/audit-catalog.mjs` (zero-dependency ESM script using Node built-ins)

## 3. Commands & CI Checks

```bash
npm install            # Install dependencies
npm run dev            # Vite dev server
npm run lint           # Oxlint (react, typescript, oxc plugins)
npm run catalog:audit  # Validate src/data/cardCatalog.json schema & freshness
npm test               # Vitest unit tests (single run)
npm run test:watch     # Vitest watch mode
npm run build          # tsc -b && vite build (production bundle -> dist/)
```

**Before committing**, run `npm run lint`, `npm run catalog:audit`, `npm test`, and `npm run build`.
- `.github/workflows/deploy.yml` runs `npm ci`, `npm run catalog:audit`, `npm test`, and `npm run build` on every push to `main`, then deploys `dist/` to GitHub Pages.
- `.github/workflows/catalog-audit.yml` runs on the 1st of each month (`16:00 UTC`) with `--max-age-days 60 --check-urls --cross-check-fees` and opens/updates a `catalog-audit` GitHub Issue when findings exist.

## 4. Directory Structure

```text
.
├── apps-script/
│   └── Code.gs                  # Google Sheets Apps Script JSON API (also imported via ?raw into UI)
├── scripts/
│   └── audit-catalog.mjs        # Schema, freshness, URL, and external annual-fee cross-check CLI
├── .github/workflows/
│   ├── deploy.yml               # CI checks + GitHub Pages deployment on push to main
│   └── catalog-audit.yml        # Monthly automated catalog freshness audit -> GitHub Issue
├── public/
│   ├── manifest.webmanifest     # PWA manifest (relative start_url/scope/icons)
│   └── icon*.png, icon.svg, apple-touch-icon.png
├── src/
│   ├── main.tsx                 # App root wrapped in TooltipProvider + ToastProvider
│   ├── index.css                # Tailwind v4 @theme inline + light/dark CSS tokens
│   ├── types.ts                 # Canonical domain, UI preference, sync, and catalog types
│   ├── vite-env.d.ts            # Vite client types + *.gs?raw module declaration
│   ├── App.tsx                  # Top-level state, optimistic mutations, shortcuts, queue shell
│   ├── data/
│   │   ├── cardCatalog.json     # Verified US card catalog (32 cards, 90 credits across 6 issuers)
│   │   └── demoData.ts          # Demo portfolio builder (must stay aligned with cardCatalog.json)
│   ├── hooks/
│   │   └── use-media-query.ts   # useMediaQuery & useIsMobile (max-md = 800px breakpoint)
│   ├── lib/
│   │   ├── periods.ts           # Period windows, period_overrides, evaluation, grouping/sorting
│   │   ├── periods.test.ts      # Unit tests for overrides, cycles, anniversary & queue evaluation
│   │   ├── catalog.ts           # Catalog search, fuzzy card/credit matching, non-destructive diffing
│   │   ├── catalog.test.ts      # Catalog integrity, demo-alignment, matching & diff tests
│   │   ├── api.ts               # Apps Script POST client, URL hardening, #pair= QR helpers
│   │   ├── storage.ts           # Safe localStorage persistence for sync config, snapshots, prefs
│   │   └── utils.ts             # cn() helper (clsx + tailwind-merge)
│   └── components/
│       ├── AppSidebar.tsx       # Collapsible desktop sidebar (248px/60px) + mobile swipeable drawer
│       ├── Header.tsx           # Mobile-only sticky top bar (lg:hidden)
│       ├── SummaryStrip.tsx     # 4-metric KPI strip (Remaining, Expiring, Captured Cycle, YTD vs Fees)
│       ├── ControlBar.tsx       # Group/lens/sort controls, search, card/cycle filters, visibility chips
│       ├── CreditRow.tsx        # Single credit action row (progress bar, urgency badge, 1-tap Use)
│       ├── ResponsiveModal.tsx  # Desktop floating Dialog modal + mobile swipeable bottom Drawer shell
│       ├── CreditDrawer.tsx     # Partial usage log, period history, and credit edit modal/sheet
│       ├── CardDrawer.tsx       # Wallet, catalog picker, custom card, edit card, and catalog updates
│       ├── SettingsDrawer.tsx   # Unified Settings modal/sheet (General prefs/date preview + Sheet Sync/QR)
│       └── ui/                  # coss ui / Base UI primitives (alert, badge, button, dialog, drawer, frame, etc.)
├── components.json              # coss ui registry (@coss) & path aliases
├── vite.config.ts               # Vite + Tailwind v4 + @ alias -> ./src
├── tsconfig.json / tsconfig.app.json / tsconfig.node.json
└── .oxlintrc.json               # Oxlint config
```

## 5. Architecture & Key Invariants

### State, Persistence & Sync (`App.tsx`, `src/lib/storage.ts`, `src/lib/api.ts`)
- `App.tsx` owns `prefs`, `filters`, `simulatedDate`, `syncConfig`, `snapshot`, and drawer states.
- `localStorage` keys live exclusively in `src/lib/storage.ts` (`card_ledger_sync_config_v1`, `card_ledger_snapshot_live_v1`, `card_ledger_snapshot_demo_v1`, `card_ledger_prefs_v1`). Always guard reads/writes against restricted storage.
- **QR Pairing:** `buildPairingUrl()` encodes `{ e, s }` in the URL hash (`#pair=...`) so credentials never hit static-host request logs. `App.tsx` extracts it on mount and immediately clears the hash via `history.replaceState`.
- **Apps Script CORS rules (critical):**
  - `postAction()` in `src/lib/api.ts` must send a plain JSON string body with **no custom `Content-Type` header** (defaults to `text/plain;charset=UTF-8` to avoid CORS preflight), `redirect: 'follow'`, and `credentials: 'omit'`.
  - Always pass URLs through `normalizeAppsScriptUrl()` to strip Google multi-login `/macros/u/N/s/` segments; reject `/dev` and Workspace `/a/macros/` URLs with actionable errors.
  - `API_SECRET` goes only in the POST body—never in URL query strings.
- **Apps Script Backend (`apps-script/Code.gs`):**
  - Reads and writes `Cards`, `Credits`, and `Usage_Log` strictly **by header name** so users can reorder or add personal columns without breaking sync.
  - Actions: `ping`, `sync`, `log_usage`, `delete_usage`, `upsert_credit`, `upsert_card`, `upsert_card_bundle`. All write actions acquire `LockService.getScriptLock()`.
  - `remoteUpsertCardBundle()` automatically falls back to sequential `upsert_card` + `upsert_credit` calls if talking to an older deployed v1 `Code.gs`. Preserve backward compatibility when adding new actions.
  - `SettingsDrawer.tsx` embeds `apps-script/Code.gs` via `import appsScriptSource from '../../apps-script/Code.gs?raw'` for the in-app **Copy Code.gs** button—edits to `Code.gs` automatically update the bundled copy.

### Domain & Period Engine (`src/lib/periods.ts`)
- All dates are calendar-only ISO strings (`YYYY-MM-DD`); arithmetic uses `Date.UTC(...)` to prevent timezone/DST off-by-one bugs.
- Period keys:
  - `monthly`: `YYYY-MM` (slot `"1"`–`"12"`)
  - `quarterly`: `YYYY-Q1`..`Q4` (slot `"Q1"`–`"Q4"`)
  - `semiannual`: `YYYY-H1`..`H2` (slot `"H1"`–`"H2"`)
  - `annual`: `YYYY` (calendar) or `ANNIV-YYYY` (anchored on `card.open_date`, leap-day clamped via `addYearsClamped`)
  - `multi_year`: `MY-YYYY` (anchored on latest log's `used_date` + `interval_years`) or `MY-OPEN-YYYY` when ready
- `period_overrides` accepts comma/semicolon/newline tokens (`12=35`, `dec:35`, `Q4=100`, `2026-12=40`) or JSON (`{"12":35}`). Precedence: exact period key > recurring slot key > base `credit.amount`.
- `effective_from` / `effective_to` filter active credits against `referenceDate` (supports date simulation in Settings).

### Card Catalog & Diff Engine (`src/data/cardCatalog.json`, `src/lib/catalog.ts`)
- Every catalog card requires unique `catalog_id`, `https://` `source_url`, ISO `last_verified`, and valid credit templates.
- `computeCardCatalogDiff()` performs greedy 1-to-1 scored matching so similar credits (e.g., Uber Cash vs. Uber One) never cross-match.
- **Non-destructive updates:** `buildCatalogDiffPatch()` updates issuer terms (`amount`, `frequency`, `reset_basis`, `period_overrides`, `effective_from`/`effective_to`, `enrollment_required`) while **preserving** the user's `personal_value_pct`, `tracking_mode`, and `notes`.
- **Demo alignment invariant:** `src/lib/catalog.test.ts` asserts that `buildDemoSnapshot()` produces **zero spurious diffs** against `cardCatalog.json`. Whenever you edit a demo card's fee or perks in `cardCatalog.json`, update `src/data/demoData.ts` to match.

## 6. UI, Styling & Product Conventions

- **Visual language:** Editorial financial ledger aesthetic — warm stone/alabaster paper canvas (`--canvas: #f8f7f4` light, `#0e0e0d` dark), crisp elevated surfaces, translucent borders, emerald `--success` accents (`#0f7657` / `#10b981`), `Inter` sans + `Geist Mono` monospace. Always apply `tabular-nums` to currency, counts, percentages, and countdowns.
- **Primitives & Base UI:** Prefer existing coss ui components in `src/components/ui/`. Add new ones via the `@coss` registry in `components.json`. Base UI uses the `render={<Component />}` prop for composition—**never** Radix's `asChild`.
- **Theme sync:** `App.tsx` toggles both `document.documentElement.classList.toggle('dark', ...)` and `dataset.theme` (`'dark' | 'light'`) so Tailwind `dark:` variants and `[data-theme='dark']` stay aligned.
- **Responsive modals & forms:** Use `ResponsiveModal` (`src/components/ResponsiveModal.tsx`, powered by `useIsMobile()` at `max-md` = `< 800px`) to render a centered floating `Dialog` modal over a blurred backdrop on desktop and a swipeable bottom `Drawer` (`position="bottom"`, `variant="default"`, `showBar`) on mobile. Reset internal form state by keying inner `*DrawerContent` components rather than syncing via `useEffect`.
- **Layout & shortcuts:** Desktop (`lg+`) uses the persistent collapsible `AppSidebar` (`248px` / `60px`); mobile (`< lg`) shows `Header` + swipeable left `Drawer`. Global keyboard shortcuts (inactive when inputs or drawers are open): `/` focuses search, `r` syncs connected Sheet, `⌘B`/`Ctrl+B` toggles sidebar.
- **Intentional UI removals (do not reintroduce unprompted):**
  - No standalone "Add Credit" flow — cards and their credits are added via `CardDrawer` (catalog or custom) and edited in `CreditDrawer`.
  - No header date chip — date simulation lives in `SettingsDrawer` → General (with an inline banner only while simulating).
  - No row density toggle.
  - No card Owner / Player badges, sidebar tags, or form input (and no `'P1'` default) — the optional `owner` column is preserved non-destructively in Google Sheets only.

## 7. Code Style & Git Workflow

- **Strict TypeScript (`tsconfig.app.json`):**
  - `verbatimModuleSyntax: true` — always use `import type` for type-only imports.
  - `erasableSyntaxOnly: true` — do not use TypeScript `enum`, `namespace`, or constructor parameter properties; use union types and `as const` objects.
  - `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` are enforced.
  - Path alias `@/*` resolves to `./src/*` (prefer `@/components/ui/*`, `@/hooks/*`, `@/lib/utils`; relative imports are also used within `src/`).
- **Oxlint (`.oxlintrc.json`):** `react/rules-of-hooks` is an error; `react/only-export-components` is a warning (constants allowed).
- **Git commits:** Prefer small, **atomic commits per feature** using Conventional Commits (`feat(ui): ...`, `fix(api): ...`, `chore(catalog): ...`, `refactor(ui): ...`).
