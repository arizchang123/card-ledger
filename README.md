# Card Ledger

A zero-server personal credit card **Credits & Action Queue** PWA backed by your private Google Sheet via Google Apps Script.

- **$0 hosting & compute:** Static React + TypeScript PWA deployed on GitHub Pages + Google Apps Script JSON API bound to your private Sheet.
- **Add & manage cards in-app:** Pick from a bundled, verified 2026 US card catalog (pre-filling current annual fees and selectable statement credits in one click) or add custom cards manually, plus edit fees, open dates, and closed/downgraded status.
- **In-app catalog update review:** Automatically compares your active cards against the latest verified catalog and flags annual fee changes, updated credit schedules, new perks, and retired benefits without ever overwriting your custom valuations or tracking modes.
- **Total control over data & quirks:** Built-in `period_overrides` support handles irregular schedules cleanly (e.g., Amex Platinum Uber Cash `12=35` → $15 Jan–Nov, $35 Dec, $200/yr) plus `effective_from` / `effective_to` dates for issuer refreshes.
- **Customizable presentation:** Group by **Urgency**, **Card** (with YTD vs. Annual Fee ROI), **Cycle**, or **Flat**; toggle **Face Value vs. My Value**; switch **Comfort / Compact** density; tune the urgent window; and preview any date to inspect upcoming resets.
- **Desktop + iOS Home Screen PWA:** Cache-first loads (`localStorage`), optimistic 1-tap check-offs with instant Undo, and 1-scan QR pairing from desktop to iPhone.

---

## 2-Minute Google Sheet Backend Setup

All personal data lives strictly in your own private Google Sheet—never in this repository.

1. Create a new Google Sheet in Google Drive (e.g., **Card Ledger**).
2. Open **Extensions → Apps Script**, delete the placeholder code, and paste [`apps-script/Code.gs`](apps-script/Code.gs) (or click **Copy Code.gs** inside the app's **Connect Sheet** drawer).
3. Save, select **`setupCardLedger`** in the function dropdown, and click **Run** once.
   - Creates `Cards`, `Credits`, and `Usage_Log` tabs with headers and dropdown validations.
   - Generates a random `API_SECRET` stored privately in Apps Script **Script Properties** and logs it in the Execution Log.
4. Click **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone *(requests are verified against your private `API_SECRET` sent in the POST body—never in URL query strings)*
5. Open the Card Ledger web app, click **Demo · Connect**, paste your `/exec` URL and `API_SECRET`, and click **Test & Connect Sheet**.
6. *(iPhone)* Click the connected status pill on desktop to display your **QR Pairing Code**, scan with iPhone Camera, open in Safari, and tap **Share → Add to Home Screen**.

> **Upgrading from v1:** Redeploying the latest `Code.gs` adds atomic batch writes (`upsert_card_bundle`) when adding a card + multiple perks or applying catalog updates. Existing v1 deployments keep working automatically via a sequential fallback.

### Optional: Expiring Credits Email Reminders
In Apps Script (**Triggers → Add Trigger**), attach a weekly or monthly time-driven trigger to `sendExpiringDigest` to receive an email summary of unused monthly credits expiring within 10 days.

---

## Keeping Card Data Current (`cardCatalog.json`)

No major card issuer exposes a free public API for statement credits. Card Ledger keeps card templates current at **$0/mo** using a versioned catalog in [`src/data/cardCatalog.json`](src/data/cardCatalog.json) paired with automated monthly checks:

- Every catalog entry carries `last_verified` and `source_url` pointing directly to the official issuer page, plus `retired_credits` metadata for discontinued perks.
- [`scripts/audit-catalog.mjs`](scripts/audit-catalog.mjs) validates the catalog schema, flags cards older than 60 days, detects credits approaching or past `effective_to`, verifies issuer URLs, and cross-checks annual fees against open public datasets.
- [`.github/workflows/catalog-audit.yml`](.github/workflows/catalog-audit.yml) runs automatically on the 1st of each month (and on demand via `workflow_dispatch`) and opens/updates a `catalog-audit` GitHub Issue whenever updates or re-verifications are needed.

---

## Google Sheet Schema

All tabs are read and written **by header name**, so you can reorder columns or add extra personal notes/formula columns without breaking sync.

### `Cards`
| Column | Example | Notes |
| :--- | :--- | :--- |
| `card_id` | `amex-plat` | Stable unique slug |
| `name` | `Platinum Card` | Full display name |
| `short_name` | `Amex Plat` | Compact label used in rows & filters |
| `issuer` | `American Express` | Bank / issuer |
| `owner` | `P1` | Useful for multi-player setups |
| `status` | `active` | `active`, `closed`, or `downgraded` |
| `open_date` | `2022-03-15` | `YYYY-MM-DD` (anchors `anniversary` resets) |
| `annual_fee` | `895` | Used for YTD fee-offset summary |
| `af_due_month` | `3` | Optional `1`–`12` |
| `accent` | `#3F4B5B` | Optional hex swatch |
| `notes` | — | Optional notes |
| `catalog_id` | `amex-platinum` | Optional catalog link for fee/perk update checks |

### `Credits`
| Column | Example | Notes |
| :--- | :--- | :--- |
| `credit_id` | `plat-uber` | Stable unique slug |
| `card_id` | `amex-plat` | Matches `Cards.card_id` |
| `name` | `Uber Cash` | Benefit name |
| `category` | `Rideshare & Dining` | Free-form category |
| `amount` | `15` | Base allowance per period |
| `frequency` | `monthly` | `monthly`, `quarterly`, `semiannual`, `annual`, `multi_year` |
| `reset_basis` | `calendar` | `calendar` or `anniversary` |
| `interval_years` | `4` | Only for `multi_year` (e.g., Global Entry) |
| `period_overrides` | `12=35` | Slot (`12=35`, `Q4=100`, `H2=75`) or exact period (`2026-12=35`) |
| `tracking_mode` | `track` | `track`, `autopilot`, or `ignore` |
| `personal_value_pct` | `90` | `0`–`100` for **My Value** lens |
| `enrollment_required` | `FALSE` | `TRUE` / `FALSE` |
| `effective_from` | — | Optional `YYYY-MM-DD` start date |
| `effective_to` | — | Optional `YYYY-MM-DD` retirement date |
| `notes` | — | Terms or reminders |

### `Usage_Log` *(append-only)*
`log_id`, `credit_id`, `used_date`, `period_key`, `amount_used`, `personal_value`, `note`, `created_at`

---

## Local Development

```bash
npm install
npm run dev            # Start local dev server
npm run catalog:audit  # Validate cardCatalog.json schema & freshness
npm test               # Run Vitest unit tests
npm run build          # Type-check and build production bundle
```

### Enabling GitHub Pages (one-time)
In your GitHub repo **Settings → Pages → Build and deployment**, select **Source: GitHub Actions**. Every push to `main` automatically runs catalog validation, unit tests, and deploys to `https://<username>.github.io/card-ledger/`.
