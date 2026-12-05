export const MODE_A_SEARCH = 'MODE_A_SEARCH';
export const MODE_B_DP = 'MODE_B_DP';

export const MODE_A_SEARCH_FIELDS = Object.freeze([
  'searchRank',
  'title',
  'brand',
  'price',
  'currency',
  'rating',
  'reviewCount',
  'isSponsored',
  'isPrime',
  'badge',
  'boughtPastMonth',
  'searchUrl',
]);

export const MODE_B_DP_FIELDS = Object.freeze([
  'bsrRank',
  'bsrCategory',
  'subCategoryBsrRank',
  'subCategoryName',
  'fulfillmentType',
  'sellerCount',
  'dateFirstAvailable',
  'dpUrl',
]);

const ASIN_REGEX = /^[A-Z0-9]{10}$/;

/**
 * Clean trimmed string or null.
 * @param {unknown} val
 * @returns {string | null}
 */
function cleanString(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Parse a finite number from number or formatted numeric string (e.g. "$29.99", "1,234").
 * @param {unknown} val
 * @returns {number | null}
 */
function parseNumeric(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const stripped = val.replace(/[^0-9.-]/g, '');
    if (!stripped) return null;
    const num = Number(stripped);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/**
 * Parse positive integer (e.g. BSR rank, review count, search rank).
 * @param {unknown} val
 * @returns {number | null}
 */
function parsePositiveInt(val) {
  const num = parseNumeric(val);
  if (num === null) return null;
  const intVal = Math.trunc(num);
  return intVal > 0 ? intVal : null;
}

/**
 * Parse BSR text such as "#1,234 in Kitchen & Dining" into rank + category.
 * @param {unknown} rawText
 * @returns {{ bsrRank: number | null, bsrCategory: string | null }}
 */
export function parseBsrText(rawText) {
  const text = cleanString(rawText);
  if (!text) return { bsrRank: null, bsrCategory: null };
  const match = /#?\s*([\d,]+)\s+in\s+(.+?)(?:\s*\(|$)/i.exec(text);
  if (!match) {
    return { bsrRank: parsePositiveInt(text), bsrCategory: null };
  }
  return {
    bsrRank: parsePositiveInt(match[1]),
    bsrCategory: cleanString(match[2]),
  };
}

/**
 * Extract or normalize an Amazon ASIN (10 uppercase alphanumeric chars).
 * Also supports extracting from `/dp/<ASIN>` or `/gp/product/<ASIN>` URLs.
 * @param {Record<string, unknown>} raw
 * @returns {string | null}
 */
export function extractAsin(raw) {
  const direct = cleanString(raw.asin ?? raw.ASIN)?.toUpperCase();
  if (direct && ASIN_REGEX.test(direct)) return direct;

  const urlCandidate = cleanString(raw.dpUrl ?? raw.sourceUrl ?? raw.url);
  if (urlCandidate) {
    const match = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:[/?#]|$)/i.exec(urlCandidate);
    if (match) return match[1].toUpperCase();
  }
  return null;
}

/**
 * Resolve capture mode strictly between Mode A (search page `/s`) and Mode B (`/dp/` detail page).
 * @param {Record<string, unknown>} raw
 * @returns {'MODE_A_SEARCH' | 'MODE_B_DP' | null}
 */
export function resolveCaptureMode(raw) {
  const explicit = cleanString(raw.mode ?? raw.captureMode)?.toUpperCase();
  if (explicit) {
    if (['A', 'MODE_A', 'MODE_A_SEARCH', 'SEARCH', 'SEARCH_PAGE'].includes(explicit)) {
      return MODE_A_SEARCH;
    }
    if (['B', 'MODE_B', 'MODE_B_DP', 'DP', 'PRODUCT_PAGE', 'BSR'].includes(explicit)) {
      return MODE_B_DP;
    }
  }

  const urlCandidate = cleanString(raw.dpUrl ?? raw.sourceUrl ?? raw.searchUrl ?? raw.url);
  if (urlCandidate) {
    if (/\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(urlCandidate)) {
      return MODE_B_DP;
    }
    if (/\/s(?:\?|$|\/)/i.test(urlCandidate)) {
      return MODE_A_SEARCH;
    }
  }

  return null;
}

/**
 * Escape a single CSV cell per RFC 4180.
 * @param {unknown} value
 * @returns {string}
 */
function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADERS = [
  'mode',
  'asin',
  'search_rank',
  'title',
  'brand',
  'price',
  'currency',
  'rating',
  'review_count',
  'is_sponsored',
  'is_prime',
  'badge',
  'bsr_rank',
  'bsr_category',
  'sub_bsr_rank',
  'sub_bsr_category',
  'fulfillment_type',
  'seller_count',
  'date_first_available',
  'dp_url',
  'warnings',
];

/**
 * Convert audited Amazon ASIN items into a deterministic RFC-4180 CSV string.
 * Mode A rows leave all Mode B `/dp/` BSR columns empty.
 *
 * @param {Array<Record<string, any>>} items
 * @returns {string}
 */
export function formatAuditCsv(items) {
  const lines = [CSV_HEADERS.join(',')];
  for (const item of items) {
    const s = item.searchFields ?? {};
    const d = item.dpBsrFields ?? {};
    const row = [
      item.mode,
      item.asin,
      s.searchRank ?? '',
      s.title ?? '',
      s.brand ?? '',
      s.price ?? '',
      s.currency ?? '',
      s.rating ?? '',
      s.reviewCount ?? '',
      s.isSponsored ?? '',
      s.isPrime ?? '',
      s.badge ?? '',
      d.bsrRank ?? '',
      d.bsrCategory ?? '',
      d.subCategoryBsrRank ?? '',
      d.subCategoryName ?? '',
      d.fulfillmentType ?? '',
      d.sellerCount ?? '',
      d.dateFirstAvailable ?? '',
      d.dpUrl ?? '',
      Array.isArray(item.warnings) ? item.warnings.join('; ') : '',
    ];
    lines.push(row.map(csvEscape).join(','));
  }
  return lines.join('\n');
}

/**
 * Audit a batch of Amazon ASIN records with strict Mode A (search page) vs
 * Mode B (`/dp/` BSR) field separation.
 *
 * - Mode A (`MODE_A_SEARCH`): populates `searchFields`, sets `dpBsrFields: null`,
 *   and strips + warns on any leaked `/dp/`-only BSR fields (`bsrRank`, `bsrCategory`, etc.).
 * - Mode B (`MODE_B_DP`): populates `dpBsrFields` (parsing BSR rank/category and
 *   canonical `https://www.amazon.com/dp/<ASIN>`), warns if `bsrRank` is absent.
 *
 * @param {Array<Record<string, unknown>>} records
 * @param {{ format?: 'json' | 'csv' | 'both', strictModeA?: boolean, marketplaceHost?: string }} [options]
 */
export function auditAmazonAsinBatch(records, options = {}) {
  if (!Array.isArray(records)) {
    throw new TypeError('auditAmazonAsinBatch expects an array of ASIN records.');
  }

  const format = options.format ?? 'both';
  if (!['json', 'csv', 'both'].includes(format)) {
    throw new RangeError(`Unsupported format "${format}". Expected "json", "csv", or "both".`);
  }
  const strictModeA = options.strictModeA !== false;
  const marketplaceHost = cleanString(options.marketplaceHost) ?? 'www.amazon.com';

  const items = [];
  const invalidRecords = [];
  const uniqueAsins = new Set();
  let modeACount = 0;
  let modeBCount = 0;
  let warningCount = 0;

  for (let idx = 0; idx < records.length; idx += 1) {
    const raw = records[idx];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      invalidRecords.push({ index: idx, reason: 'Record must be a plain object.' });
      continue;
    }

    const asin = extractAsin(raw);
    if (!asin) {
      invalidRecords.push({
        index: idx,
        rawAsin: raw.asin ?? null,
        reason: 'Missing or invalid 10-character Amazon ASIN.',
      });
      continue;
    }

    const mode = resolveCaptureMode(raw);
    if (!mode) {
      invalidRecords.push({
        index: idx,
        asin,
        reason:
          'Ambiguous capture mode: specify mode ("MODE_A_SEARCH" or "MODE_B_DP") or provide a /s or /dp/ URL.',
      });
      continue;
    }

    const warnings = [];
    uniqueAsins.add(asin);

    const searchFields = {
      searchRank: parsePositiveInt(raw.searchRank ?? raw.search_rank ?? raw.position),
      title: cleanString(raw.title),
      brand: cleanString(raw.brand),
      price: parseNumeric(raw.price),
      currency: cleanString(raw.currency)?.toUpperCase() ?? (raw.price !== undefined && raw.price !== null ? 'USD' : null),
      rating: parseNumeric(raw.rating),
      reviewCount: parsePositiveInt(raw.reviewCount ?? raw.review_count ?? raw.reviews),
      isSponsored: typeof raw.isSponsored === 'boolean' ? raw.isSponsored : (typeof raw.is_sponsored === 'boolean' ? raw.is_sponsored : null),
      isPrime: typeof raw.isPrime === 'boolean' ? raw.isPrime : (typeof raw.is_prime === 'boolean' ? raw.is_prime : null),
      badge: cleanString(raw.badge),
      boughtPastMonth: cleanString(raw.boughtPastMonth ?? raw.bought_past_month),
      searchUrl: cleanString(raw.searchUrl ?? (mode === MODE_A_SEARCH ? raw.sourceUrl ?? raw.url : null)),
    };

    if (mode === MODE_A_SEARCH) {
      modeACount += 1;

      // Enforce strict separation: detect and strip Mode B `/dp/` BSR fields leaked into Mode A
      const leakedFields = [];
      const dpKeysToCheck = [
        'bsrRank',
        'bsr_rank',
        'bsrCategory',
        'bsr_category',
        'bsrText',
        'bsr_text',
        'subCategoryBsrRank',
        'sub_category_bsr_rank',
        'subCategoryName',
        'sub_category_name',
        'fulfillmentType',
        'fulfillment_type',
        'sellerCount',
        'seller_count',
        'dateFirstAvailable',
        'date_first_available',
      ];
      for (const key of dpKeysToCheck) {
        if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
          leakedFields.push(key);
        }
      }

      if (leakedFields.length > 0 && strictModeA) {
        warnings.push(
          `MODE_A_DP_FIELD_STRIPPED: Ignored /dp/-only field(s) [${leakedFields.join(', ')}] in Mode A search capture.`,
        );
      }

      warningCount += warnings.length;

      items.push({
        asin,
        mode: MODE_A_SEARCH,
        fieldBoundary: 'SEARCH_PAGE_ONLY',
        searchFields,
        dpBsrFields: null,
        warnings,
      });
    } else {
      modeBCount += 1;

      const parsedBsr = parseBsrText(raw.bsrText ?? raw.bsr_text);
      const bsrRank = parsePositiveInt(raw.bsrRank ?? raw.bsr_rank) ?? parsedBsr.bsrRank;
      const bsrCategory = cleanString(raw.bsrCategory ?? raw.bsr_category) ?? parsedBsr.bsrCategory;

      const parsedSubBsr = parseBsrText(raw.subBsrText ?? raw.sub_bsr_text);
      const subCategoryBsrRank =
        parsePositiveInt(raw.subCategoryBsrRank ?? raw.sub_category_bsr_rank) ??
        parsedSubBsr.bsrRank;
      const subCategoryName =
        cleanString(raw.subCategoryName ?? raw.sub_category_name) ?? parsedSubBsr.bsrCategory;

      const fulfillmentRaw = cleanString(raw.fulfillmentType ?? raw.fulfillment_type)?.toUpperCase();
      const fulfillmentType =
        fulfillmentRaw && ['FBA', 'FBM', 'AMZ', 'AMAZON'].includes(fulfillmentRaw)
          ? fulfillmentRaw === 'AMAZON'
            ? 'AMZ'
            : fulfillmentRaw
          : null;

      const sellerCount = parsePositiveInt(raw.sellerCount ?? raw.seller_count);
      const dateFirstAvailable = cleanString(raw.dateFirstAvailable ?? raw.date_first_available);
      const dpUrl = `https://${marketplaceHost}/dp/${asin}`;

      if (bsrRank === null) {
        warnings.push('MODE_B_MISSING_BSR: Mode B /dp/ record did not include a parseable bsrRank.');
      }

      const hasAnySearchField = Object.values(searchFields).some((v) => v !== null);
      warningCount += warnings.length;

      items.push({
        asin,
        mode: MODE_B_DP,
        fieldBoundary: 'DP_DETAIL_WITH_BSR',
        searchFields: hasAnySearchField ? searchFields : null,
        dpBsrFields: {
          bsrRank,
          bsrCategory,
          subCategoryBsrRank,
          subCategoryName,
          fulfillmentType,
          sellerCount,
          dateFirstAvailable,
          dpUrl,
        },
        warnings,
      });
    }
  }

  const summary = {
    totalInput: records.length,
    validCount: items.length,
    invalidCount: invalidRecords.length,
    uniqueAsins: uniqueAsins.size,
    modeACount,
    modeBCount,
    warningCount,
  };

  const result = { summary };
  if (format === 'json' || format === 'both') {
    result.items = items;
    result.invalidRecords = invalidRecords;
  }
  if (format === 'csv' || format === 'both') {
    result.csv = formatAuditCsv(items);
  }
  return result;
}
