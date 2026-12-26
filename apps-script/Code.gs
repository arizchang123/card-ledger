/**
 * @OnlyCurrentDoc
 *
 * Card Ledger — Google Apps Script Backend (Zero-Server JSON API)
 *
 * Scope note: `@OnlyCurrentDoc` restricts SpreadsheetApp to this bound Sheet only
 * (`spreadsheets.currentonly`) rather than all spreadsheets in your Google Drive.
 * If you do not want the optional `sendExpiringDigest()` email reminder, you may
 * delete that function before authorizing so `script.send_mail` is not requested.
 *
 * Setup (takes ~2 minutes):
 * 1. Create a new Google Sheet (e.g. "Card Ledger") in Google Drive.
 * 2. Open Extensions -> Apps Script, delete the starter code, and paste this entire file.
 * 3. Save, select `setupCardLedger` in the function dropdown, and click Run (grant permissions once).
 *    - Creates Cards, Credits, and Usage_Log tabs with headers, dropdown validations, and starter rows.
 *    - Generates a random API_SECRET stored privately in Script Properties.
 * 4. Click Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone (requests are authenticated by your private API_SECRET in the POST body)
 * 5. Copy the Web App URL and API_SECRET into the Card Ledger app (Connect Sheet drawer).
 *
 * Optional: Add a time-driven trigger on `sendExpiringDigest` (e.g. weekly) for email reminders.
 */

const TAB_CARDS = 'Cards';
const TAB_CREDITS = 'Credits';
const TAB_USAGE_LOG = 'Usage_Log';
const SECRET_PROP_KEY = 'API_SECRET';

const MAX_BODY_BYTES = 100 * 1024;
const MIN_SECRET_LENGTH = 24;
const MAX_BUNDLE_CREDITS = 50;
const MAX_ID_LEN = 128;
const MAX_SHORT_TEXT_LEN = 200;
const MAX_OVERRIDES_LEN = 500;
const MAX_NOTES_LEN = 2000;
const MAX_MONETARY_AMOUNT = 1000000;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FORMULA_PREFIX_RE = /^[\t\r\n ]*[=+\-@]/;

const VALID_CARD_STATUSES = { active: true, closed: true, downgraded: true };
const VALID_FREQUENCIES = {
  monthly: true,
  quarterly: true,
  semiannual: true,
  annual: true,
  multi_year: true,
};
const VALID_RESET_BASES = { calendar: true, anniversary: true };
const VALID_TRACKING_MODES = { track: true, autopilot: true, ignore: true };

const CARD_HEADERS = [
  'card_id',
  'name',
  'short_name',
  'issuer',
  'owner',
  'status',
  'open_date',
  'annual_fee',
  'af_due_month',
  'accent',
  'notes',
  'catalog_id',
];

const CREDIT_HEADERS = [
  'credit_id',
  'card_id',
  'name',
  'category',
  'amount',
  'frequency',
  'reset_basis',
  'interval_years',
  'period_overrides',
  'tracking_mode',
  'personal_value_pct',
  'enrollment_required',
  'effective_from',
  'effective_to',
  'notes',
];

const USAGE_HEADERS = [
  'log_id',
  'credit_id',
  'used_date',
  'period_key',
  'amount_used',
  'personal_value',
  'note',
  'created_at',
];

/** Adds a convenient Card Ledger menu inside Google Sheets. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Card Ledger')
    .addItem('Initialize Tabs & Generate Secret', 'setupCardLedger')
    .addItem('Show API Secret', 'showApiSecret')
    .addItem('Rotate API Secret', 'rotateApiSecret')
    .addSeparator()
    .addItem('Send Test Expiring Digest Email', 'sendExpiringDigest')
    .addToUi();
}

/**
 * Displays the secret in the Sheets UI alert when available; only falls back to
 * Execution Logs when invoked headlessly from the Apps Script editor.
 */
function presentSecretToOwner_(title, messagePrefix, messageSuffix, secret) {
  try {
    SpreadsheetApp.getUi().alert(
      title,
      messagePrefix + secret + (messageSuffix || ''),
      SpreadsheetApp.getUi().ButtonSet.OK,
    );
    return;
  } catch (err) {
    // Running from the Apps Script editor (no interactive Sheet UI available).
    Logger.log(title + ' — API_SECRET: ' + secret);
  }
}

/**
 * One-click initializer: creates missing tabs, headers, validations, and API_SECRET.
 * Safe to re-run — never overwrites existing data.
 */
function setupCardLedger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const cardsSheet = ensureTab_(ss, TAB_CARDS, CARD_HEADERS);
  const creditsSheet = ensureTab_(ss, TAB_CREDITS, CREDIT_HEADERS);
  const usageSheet = ensureTab_(ss, TAB_USAGE_LOG, USAGE_HEADERS);

  applyValidations_(cardsSheet, creditsSheet);

  // Seed one minimal example if Cards is completely empty so columns are immediately clear.
  if (cardsSheet.getLastRow() <= 1 && creditsSheet.getLastRow() <= 1) {
    cardsSheet.appendRow([
      'amex-plat',
      'Platinum Card',
      'Amex Plat',
      'American Express',
      '',
      'active',
      '2023-03-15',
      895,
      3,
      '#3F4B5B',
      'Replace or edit from the Cards drawer',
      'amex-platinum',
    ]);
    creditsSheet.appendRow([
      'plat-uber',
      'amex-plat',
      'Uber Cash',
      'Rideshare & Dining',
      15,
      'monthly',
      'calendar',
      '',
      '12=35',
      'track',
      100,
      false,
      '',
      '',
      '$15 Jan-Nov, $35 in December ($200/yr)',
    ]);
  }

  const secret = getOrCreateSecret_(false);
  Logger.log('Card Ledger initialized for spreadsheet: ' + ss.getName());
  Logger.log('Next: Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).');

  presentSecretToOwner_(
    'Card Ledger Initialized',
    'Tabs ready (Cards, Credits, Usage_Log).\n\nYour API_SECRET (stored in Script Properties):\n',
    '\n\nNext step: Extensions -> Apps Script -> Deploy -> New deployment -> Web app.',
    secret,
  );

  // Touch usageSheet so linter/IDE doesn't flag unused variable; never return secret.
  return {
    sheetTitle: ss.getName(),
    tabs: [cardsSheet.getName(), creditsSheet.getName(), usageSheet.getName()],
  };
}

function showApiSecret() {
  const secret = getOrCreateSecret_(false);
  presentSecretToOwner_('Card Ledger API Secret', '', '', secret);
}

function rotateApiSecret() {
  const secret = getOrCreateSecret_(true);
  presentSecretToOwner_(
    'API Secret Rotated',
    'New API_SECRET:\n',
    '\n\nUpdate this secret in your connected Card Ledger devices.',
    secret,
  );
}

/** Health check for browser visits — never exposes Sheet contents. */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'Card Ledger Apps Script API',
    hint: 'Connect via POST requests from the Card Ledger web app.',
  });
}

/**
 * Main JSON API endpoint.
 * Frontend posts with Content-Type: text/plain;charset=utf-8 to avoid CORS preflight.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string' || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Missing request body.' });
    }
    if (e.postData.contents.length > MAX_BODY_BYTES) {
      return jsonResponse_({ ok: false, error: 'Request body exceeds maximum allowed size.' });
    }

    let req;
    try {
      req = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'Invalid JSON request body.' });
    }
    if (!isPlainObject_(req)) {
      return jsonResponse_({ ok: false, error: 'Request body must be a JSON object.' });
    }

    const expectedSecret = PropertiesService.getScriptProperties().getProperty(SECRET_PROP_KEY);
    if (!expectedSecret) {
      return jsonResponse_({
        ok: false,
        error: 'API_SECRET is not initialized. Run setupCardLedger() in Apps Script first.',
      });
    }
    if (expectedSecret.length < MIN_SECRET_LENGTH) {
      return jsonResponse_({
        ok: false,
        error: 'API_SECRET does not meet minimum length. Run rotateApiSecret() in Apps Script.',
      });
    }
    if (typeof req.secret !== 'string' || !constantTimeEqual_(req.secret, expectedSecret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized: invalid API secret.' });
    }

    const action = typeof req.action === 'string' ? req.action.trim() : '';
    const payload = isPlainObject_(req.payload) ? req.payload : {};
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const serverTime = new Date().toISOString();

    if (action === 'ping') {
      const cards = readCards_(ss);
      const credits = readCredits_(ss);
      const usageLogs = readUsageLogs_(ss);
      return jsonResponse_({
        ok: true,
        sheetTitle: ss.getName(),
        serverTime: serverTime,
        counts: {
          cards: cards.length,
          credits: credits.length,
          usageLogs: usageLogs.length,
        },
      });
    }

    if (action === 'sync') {
      return jsonResponse_({
        ok: true,
        sheetTitle: ss.getName(),
        serverTime: serverTime,
        cards: readCards_(ss),
        credits: readCredits_(ss),
        usageLogs: readUsageLogs_(ss),
      });
    }

    // Mutations take a script lock to prevent concurrent row collisions.
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      if (action === 'log_usage') {
        const parsedLog = validateUsageLogPayload_(payload, serverTime);
        if (parsedLog.error) {
          return jsonResponse_({ ok: false, error: parsedLog.error });
        }
        const sheet = ensureTab_(ss, TAB_USAGE_LOG, USAGE_HEADERS);
        appendRowByHeaders_(sheet, parsedLog.value);
        return jsonResponse_({ ok: true, log: parsedLog.value, serverTime: serverTime });
      }

      if (action === 'delete_usage') {
        const sheet = ss.getSheetByName(TAB_USAGE_LOG);
        const targetId = trimMax_(payload.log_id, MAX_ID_LEN);
        if (!sheet || !targetId) {
          return jsonResponse_({ ok: false, error: 'Missing log_id or Usage_Log tab.' });
        }
        const deleted = deleteRowById_(sheet, 'log_id', targetId);
        return jsonResponse_({ ok: true, deleted: deleted, log_id: targetId, serverTime: serverTime });
      }

      if (action === 'upsert_credit') {
        const parsedCredit = validateCreditPayload_(payload);
        if (parsedCredit.error) {
          return jsonResponse_({ ok: false, error: parsedCredit.error });
        }
        const sheet = ensureTab_(ss, TAB_CREDITS, CREDIT_HEADERS);
        upsertRowsById_(sheet, 'credit_id', [parsedCredit.value]);
        return jsonResponse_({ ok: true, credit: parsedCredit.value, serverTime: serverTime });
      }

      if (action === 'upsert_card') {
        const parsedCard = validateCardPayload_(payload);
        if (parsedCard.error) {
          return jsonResponse_({ ok: false, error: parsedCard.error });
        }
        const sheet = ensureTab_(ss, TAB_CARDS, CARD_HEADERS);
        upsertRowsById_(sheet, 'card_id', [parsedCard.value]);
        return jsonResponse_({ ok: true, card: parsedCard.value, serverTime: serverTime });
      }

      if (action === 'upsert_card_bundle') {
        // Validate the entire bundle BEFORE writing anything to Google Sheets.
        let validatedCard = null;
        if (payload.card !== undefined && payload.card !== null) {
          const parsedCard = validateCardPayload_(payload.card);
          if (parsedCard.error) {
            return jsonResponse_({ ok: false, error: parsedCard.error });
          }
          validatedCard = parsedCard.value;
        }

        const rawCredits = payload.credits === undefined ? [] : payload.credits;
        if (!Array.isArray(rawCredits)) {
          return jsonResponse_({ ok: false, error: 'credits must be an array.' });
        }
        if (rawCredits.length > MAX_BUNDLE_CREDITS) {
          return jsonResponse_({
            ok: false,
            error: 'Too many credits in one batch (max ' + MAX_BUNDLE_CREDITS + ').',
          });
        }

        const validatedCredits = [];
        for (let i = 0; i < rawCredits.length; i++) {
          const parsedCredit = validateCreditPayload_(rawCredits[i]);
          if (parsedCredit.error) {
            return jsonResponse_({
              ok: false,
              error: 'Credit #' + (i + 1) + ': ' + parsedCredit.error,
            });
          }
          validatedCredits.push(parsedCredit.value);
        }

        if (validatedCard) {
          const cardsSheet = ensureTab_(ss, TAB_CARDS, CARD_HEADERS);
          upsertRowsById_(cardsSheet, 'card_id', [validatedCard]);
        }
        if (validatedCredits.length > 0) {
          const creditsSheet = ensureTab_(ss, TAB_CREDITS, CREDIT_HEADERS);
          upsertRowsById_(creditsSheet, 'credit_id', validatedCredits);
        }

        return jsonResponse_({
          ok: true,
          card: validatedCard,
          credits: validatedCredits,
          serverTime: serverTime,
        });
      }

      return jsonResponse_({ ok: false, error: 'Unknown action: ' + action.slice(0, 64) });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    // Log diagnostics internally without exposing stack traces or internal errors to callers.
    Logger.log('doPost internal error: ' + (err && err.message ? err.message : String(err)));
    return jsonResponse_({
      ok: false,
      error: 'Internal server error.',
    });
  }
}

/**
 * Optional email reminder trigger.
 * Attach via Triggers -> Add Trigger -> sendExpiringDigest -> Time-driven (e.g., weekly).
 */
function sendExpiringDigest() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cards = readCards_(ss);
  const credits = readCredits_(ss);
  const logs = readUsageLogs_(ss);
  const cardById = {};
  cards.forEach(function (c) {
    cardById[c.card_id] = c;
  });

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const lastDay = new Date(y, m, 0).getDate();
  const daysLeftInMonth = lastDay - now.getDate();

  const lines = [];
  credits.forEach(function (cr) {
    const card = cardById[cr.card_id];
    if (!card || card.status !== 'active' || cr.tracking_mode !== 'track') return;
    if (cr.frequency !== 'monthly') return;

    const periodKey = y + '-' + String(m).padStart(2, '0');
    const allowance = resolveMonthlyAllowance_(cr, m, periodKey);
    const used = logs
      .filter(function (l) {
        return l.credit_id === cr.credit_id && l.period_key === periodKey;
      })
      .reduce(function (sum, l) {
        return sum + (Number(l.amount_used) || 0);
      }, 0);
    const remaining = Math.max(0, allowance - used);
    if (remaining > 0 && daysLeftInMonth <= 10) {
      lines.push(
        '• ' + card.short_name + ' — ' + cr.name + ': $' + remaining.toFixed(2).replace(/\.00$/, '') + ' remaining (' + daysLeftInMonth + 'd left)',
      );
    }
  });

  if (lines.length === 0) {
    Logger.log('No expiring monthly credits within 10 days.');
    return;
  }

  const recipient = Session.getActiveUser().getEmail();
  if (!recipient) return;

  MailApp.sendEmail({
    to: recipient,
    subject: 'Card Ledger: ' + lines.length + ' credit(s) expiring soon',
    body:
      'Unused credits resetting at month end:\n\n' +
      lines.join('\n') +
      '\n\nSheet: ' +
      ss.getUrl(),
  });
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function ensureTab_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#F3F4F6');
  }
  return sheet;
}

function applyValidations_(cardsSheet, creditsSheet) {
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['active', 'closed', 'downgraded'], true)
    .build();
  cardsSheet.getRange('F2:F200').setDataValidation(statusRule);

  const freqRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['monthly', 'quarterly', 'semiannual', 'annual', 'multi_year'], true)
    .build();
  const basisRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['calendar', 'anniversary'], true)
    .build();
  const modeRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['track', 'autopilot', 'ignore'], true)
    .build();

  creditsSheet.getRange('F2:F500').setDataValidation(freqRule);
  creditsSheet.getRange('G2:G500').setDataValidation(basisRule);
  creditsSheet.getRange('J2:J500').setDataValidation(modeRule);
}

function getOrCreateSecret_(forceRotate) {
  const props = PropertiesService.getScriptProperties();
  const existing = props.getProperty(SECRET_PROP_KEY);
  if (existing && !forceRotate) return existing;
  const generated =
    Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  props.setProperty(SECRET_PROP_KEY, generated);
  return generated;
}

function readTable_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) {
    return String(h || '').trim();
  });
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const hasAny = row.some(function (cell) {
      return cell !== '' && cell !== null && cell !== undefined;
    });
    if (!hasAny) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      obj[headers[c]] = formatCell_(row[c]);
    }
    rows.push(obj);
  }
  return rows;
}

function formatCell_(val) {
  if (val instanceof Date) {
    return formatDateYmd_(val);
  }
  return val;
}

function formatDateYmd_(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function readCards_(ss) {
  return readTable_(ss.getSheetByName(TAB_CARDS))
    .filter(function (r) {
      return String(r.card_id || '').trim() !== '';
    })
    .map(function (r) {
      return {
        card_id: String(r.card_id).trim(),
        name: String(r.name || '').trim(),
        short_name: String(r.short_name || r.name || '').trim(),
        issuer: String(r.issuer || '').trim(),
        owner: String(r.owner || '').trim() || undefined,
        status: String(r.status || 'active').trim().toLowerCase(),
        open_date: String(r.open_date || '').trim(),
        annual_fee: Number(r.annual_fee) || 0,
        af_due_month: r.af_due_month ? Number(r.af_due_month) : undefined,
        accent: String(r.accent || '').trim() || undefined,
        notes: String(r.notes || '').trim() || undefined,
        catalog_id: String(r.catalog_id || '').trim() || undefined,
      };
    });
}

function readCredits_(ss) {
  return readTable_(ss.getSheetByName(TAB_CREDITS))
    .filter(function (r) {
      return String(r.credit_id || '').trim() !== '';
    })
    .map(function (r) {
      return {
        credit_id: String(r.credit_id).trim(),
        card_id: String(r.card_id || '').trim(),
        name: String(r.name || '').trim(),
        category: String(r.category || 'General').trim(),
        amount: Number(r.amount) || 0,
        frequency: String(r.frequency || 'monthly').trim().toLowerCase(),
        reset_basis: String(r.reset_basis || 'calendar').trim().toLowerCase(),
        interval_years: r.interval_years ? Number(r.interval_years) : undefined,
        period_overrides: String(r.period_overrides || '').trim() || undefined,
        tracking_mode: String(r.tracking_mode || 'track').trim().toLowerCase(),
        personal_value_pct:
          r.personal_value_pct === '' || r.personal_value_pct === undefined
            ? 100
            : Number(r.personal_value_pct),
        enrollment_required: String(r.enrollment_required).toLowerCase() === 'true',
        effective_from: String(r.effective_from || '').trim() || undefined,
        effective_to: String(r.effective_to || '').trim() || undefined,
        notes: String(r.notes || '').trim() || undefined,
      };
    });
}

function readUsageLogs_(ss) {
  return readTable_(ss.getSheetByName(TAB_USAGE_LOG))
    .filter(function (r) {
      return String(r.log_id || '').trim() !== '';
    })
    .map(function (r) {
      return {
        log_id: String(r.log_id).trim(),
        credit_id: String(r.credit_id || '').trim(),
        used_date: String(r.used_date || '').trim(),
        period_key: String(r.period_key || '').trim(),
        amount_used: Number(r.amount_used) || 0,
        personal_value:
          r.personal_value === '' || r.personal_value === undefined
            ? undefined
            : Number(r.personal_value),
        note: String(r.note || '').trim() || undefined,
        created_at: String(r.created_at || '').trim(),
      };
    });
}

function isPlainObject_(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function trimMax_(val, maxLen) {
  if (val === undefined || val === null) return '';
  return String(val).trim().slice(0, maxLen);
}

/**
 * Prevents Google Sheets formula injection by prefixing strings that start with
 * `=`, `+`, `-`, or `@` (after optional whitespace/control chars) with a leading
 * apostrophe so Sheets stores them strictly as literal text.
 */
function sanitizeCellValue_(val) {
  if (typeof val === 'string' && FORMULA_PREFIX_RE.test(val)) {
    return "'" + val;
  }
  return val;
}

function appendRowByHeaders_(sheet, obj) {
  const headers = sheet
    .getRange(1, 1, 1, sheet.getLastColumn())
    .getValues()[0]
    .map(function (h) {
      return String(h || '').trim();
    });
  const row = headers.map(function (h) {
    if (Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined) {
      return sanitizeCellValue_(obj[h]);
    }
    return '';
  });
  sheet.appendRow(row);
}

/**
 * Upserts one or more records by ID while escaping formula-like strings in written
 * fields and preserving user-added custom formula columns on existing rows.
 */
function upsertRowsById_(sheet, idColumn, objs) {
  if (!objs || objs.length === 0) return;

  const range = sheet.getDataRange();
  const data = range.getValues();
  const formulas = range.getFormulas();
  const headers = data[0].map(function (h) {
    return String(h || '').trim();
  });
  const idIdx = headers.indexOf(idColumn);
  if (idIdx < 0) throw new Error('Column not found: ' + idColumn);

  const rowIndexById = {};
  for (let r = 1; r < data.length; r++) {
    const idVal = String(data[r][idIdx]).trim();
    if (idVal && rowIndexById[idVal] === undefined) {
      rowIndexById[idVal] = r; // 0-based index into data/formulas
    }
  }

  const newRows = [];
  const pendingNewIndexById = {};

  for (let i = 0; i < objs.length; i++) {
    const obj = objs[i];
    const targetId = String(obj[idColumn]);

    if (rowIndexById[targetId] !== undefined) {
      const r = rowIndexById[targetId];
      const existingRow = data[r];
      const existingFormulas = formulas[r];
      const updatedRow = headers.map(function (h, c) {
        if (Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined) {
          return sanitizeCellValue_(obj[h]);
        }
        if (existingFormulas && existingFormulas[c]) {
          return existingFormulas[c];
        }
        return sanitizeCellValue_(existingRow[c]);
      });
      sheet.getRange(r + 1, 1, 1, headers.length).setValues([updatedRow]);
      data[r] = updatedRow;
      continue;
    }

    const rowValues = headers.map(function (h) {
      if (Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined) {
        return sanitizeCellValue_(obj[h]);
      }
      return '';
    });

    if (pendingNewIndexById[targetId] !== undefined) {
      newRows[pendingNewIndexById[targetId]] = rowValues;
    } else {
      pendingNewIndexById[targetId] = newRows.length;
      newRows.push(rowValues);
    }
  }

  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
  }
}

function deleteRowById_(sheet, idColumn, targetId) {
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return false;
  const headers = data[0].map(function (h) {
    return String(h || '').trim();
  });
  const idIdx = headers.indexOf(idColumn);
  if (idIdx < 0) return false;

  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][idIdx]).trim() === targetId) {
      sheet.deleteRow(r + 1);
      return true;
    }
  }
  return false;
}

function validateUsageLogPayload_(p, serverTime) {
  if (!isPlainObject_(p)) {
    return { error: 'Usage log payload must be an object.' };
  }
  const creditId = trimMax_(p.credit_id, MAX_ID_LEN);
  const periodKey = trimMax_(p.period_key, 64);
  if (!creditId || !periodKey) {
    return { error: 'credit_id and period_key are required.' };
  }

  const usedDate = trimMax_(p.used_date, 32) || formatDateYmd_(new Date());
  if (!ISO_DATE_RE.test(usedDate)) {
    return { error: 'used_date must be YYYY-MM-DD.' };
  }

  const amountUsed = Number(p.amount_used);
  if (!isFinite(amountUsed) || amountUsed <= 0 || amountUsed > MAX_MONETARY_AMOUNT) {
    return { error: 'amount_used must be a positive number.' };
  }

  let personalValue = '';
  if (p.personal_value !== '' && p.personal_value !== undefined && p.personal_value !== null) {
    const pv = Number(p.personal_value);
    if (!isFinite(pv) || pv < 0 || pv > MAX_MONETARY_AMOUNT) {
      return { error: 'personal_value must be a non-negative number.' };
    }
    personalValue = pv;
  }

  const logId = trimMax_(p.log_id, MAX_ID_LEN) || 'log_' + Utilities.getUuid().slice(0, 8);
  const createdAt = trimMax_(p.created_at, 64) || serverTime;

  return {
    value: {
      log_id: logId,
      credit_id: creditId,
      used_date: usedDate,
      period_key: periodKey,
      amount_used: amountUsed,
      personal_value: personalValue,
      note: trimMax_(p.note, MAX_NOTES_LEN),
      created_at: createdAt,
    },
  };
}

function validateCreditPayload_(p) {
  if (!isPlainObject_(p)) {
    return { error: 'Credit payload must be an object.' };
  }
  const creditId = trimMax_(p.credit_id, MAX_ID_LEN);
  const cardId = trimMax_(p.card_id, MAX_ID_LEN);
  const name = trimMax_(p.name, MAX_SHORT_TEXT_LEN);
  if (!creditId || !cardId || !name) {
    return { error: 'credit_id, card_id, and name are required.' };
  }

  const amount = Number(p.amount === undefined || p.amount === '' ? 0 : p.amount);
  if (!isFinite(amount) || amount < 0 || amount > MAX_MONETARY_AMOUNT) {
    return { error: 'amount must be a non-negative finite number.' };
  }

  const frequency = trimMax_(p.frequency || 'monthly', 32).toLowerCase();
  if (!VALID_FREQUENCIES[frequency]) {
    return { error: 'Invalid frequency.' };
  }

  const resetBasis = trimMax_(p.reset_basis || 'calendar', 32).toLowerCase();
  if (!VALID_RESET_BASES[resetBasis]) {
    return { error: 'Invalid reset_basis.' };
  }

  let intervalYears = '';
  if (p.interval_years !== undefined && p.interval_years !== null && p.interval_years !== '') {
    const iv = Math.round(Number(p.interval_years));
    if (!isFinite(iv) || iv < 1 || iv > 20) {
      return { error: 'interval_years must be between 1 and 20.' };
    }
    intervalYears = iv;
  }

  const trackingMode = trimMax_(p.tracking_mode || 'track', 32).toLowerCase();
  if (!VALID_TRACKING_MODES[trackingMode]) {
    return { error: 'Invalid tracking_mode.' };
  }

  const pctRaw =
    p.personal_value_pct === undefined || p.personal_value_pct === null || p.personal_value_pct === ''
      ? 100
      : Number(p.personal_value_pct);
  if (!isFinite(pctRaw) || pctRaw < 0 || pctRaw > 100) {
    return { error: 'personal_value_pct must be between 0 and 100.' };
  }

  const effectiveFrom = trimMax_(p.effective_from, 32);
  if (effectiveFrom && !ISO_DATE_RE.test(effectiveFrom)) {
    return { error: 'effective_from must be YYYY-MM-DD.' };
  }
  const effectiveTo = trimMax_(p.effective_to, 32);
  if (effectiveTo && !ISO_DATE_RE.test(effectiveTo)) {
    return { error: 'effective_to must be YYYY-MM-DD.' };
  }

  return {
    value: {
      credit_id: creditId,
      card_id: cardId,
      name: name,
      category: trimMax_(p.category, MAX_SHORT_TEXT_LEN) || 'General',
      amount: amount,
      frequency: frequency,
      reset_basis: resetBasis,
      interval_years: intervalYears,
      period_overrides: trimMax_(p.period_overrides, MAX_OVERRIDES_LEN),
      tracking_mode: trackingMode,
      personal_value_pct: pctRaw,
      enrollment_required: Boolean(p.enrollment_required),
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
      notes: trimMax_(p.notes, MAX_NOTES_LEN),
    },
  };
}

function validateCardPayload_(p) {
  if (!isPlainObject_(p)) {
    return { error: 'Card payload must be an object.' };
  }
  const cardId = trimMax_(p.card_id, MAX_ID_LEN);
  const name = trimMax_(p.name, MAX_SHORT_TEXT_LEN);
  if (!cardId || !name) {
    return { error: 'card_id and name are required.' };
  }

  const status = trimMax_(p.status || 'active', 32).toLowerCase();
  if (!VALID_CARD_STATUSES[status]) {
    return { error: 'Invalid card status.' };
  }

  const openDate = trimMax_(p.open_date, 32);
  if (openDate && !ISO_DATE_RE.test(openDate)) {
    return { error: 'open_date must be YYYY-MM-DD.' };
  }

  const annualFee = Number(p.annual_fee === undefined || p.annual_fee === '' ? 0 : p.annual_fee);
  if (!isFinite(annualFee) || annualFee < 0 || annualFee > MAX_MONETARY_AMOUNT) {
    return { error: 'annual_fee must be a non-negative finite number.' };
  }

  let afDueMonth = '';
  if (p.af_due_month !== undefined && p.af_due_month !== null && p.af_due_month !== '') {
    const due = Math.round(Number(p.af_due_month));
    if (!isFinite(due) || due < 1 || due > 12) {
      return { error: 'af_due_month must be between 1 and 12.' };
    }
    afDueMonth = due;
  }

  const accent = trimMax_(p.accent, 16);
  if (accent && !HEX_COLOR_RE.test(accent)) {
    return { error: 'accent must be a #RRGGBB hex color.' };
  }

  return {
    value: {
      card_id: cardId,
      name: name,
      short_name: trimMax_(p.short_name, MAX_SHORT_TEXT_LEN) || name,
      issuer: trimMax_(p.issuer, MAX_SHORT_TEXT_LEN),
      owner: p.owner !== undefined ? trimMax_(p.owner, MAX_SHORT_TEXT_LEN) : undefined,
      status: status,
      open_date: openDate,
      annual_fee: annualFee,
      af_due_month: afDueMonth,
      accent: accent,
      notes: trimMax_(p.notes, MAX_NOTES_LEN),
      catalog_id: trimMax_(p.catalog_id, MAX_ID_LEN),
    },
  };
}

function resolveMonthlyAllowance_(credit, monthNum, periodKey) {
  const raw = String(credit.period_overrides || '').trim();
  if (!raw) return Number(credit.amount) || 0;
  const tokens = raw.split(/[,;\n]+/);
  let slotMatch = null;
  for (let i = 0; i < tokens.length; i++) {
    const parts = tokens[i].split(/[=:]/);
    if (parts.length !== 2) continue;
    const k = parts[0].trim().toUpperCase();
    const v = Number(parts[1].trim().replace(/^\$/, ''));
    if (!isFinite(v)) continue;
    if (k === periodKey.toUpperCase()) return v;
    if (String(Number(k)) === String(monthNum)) slotMatch = v;
  }
  return slotMatch !== null ? slotMatch : Number(credit.amount) || 0;
}

/**
 * Constant-time equality over fixed-length SHA-256 digests so neither character
 * values nor secret length leak through timing.
 */
function constantTimeEqual_(a, b) {
  const digestA = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(a),
    Utilities.Charset.UTF_8,
  );
  const digestB = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(b),
    Utilities.Charset.UTF_8,
  );
  let diff = digestA.length ^ digestB.length;
  const len = Math.min(digestA.length, digestB.length);
  for (let i = 0; i < len; i++) {
    diff |= (digestA[i] & 0xff) ^ (digestB[i] & 0xff);
  }
  return diff === 0;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
