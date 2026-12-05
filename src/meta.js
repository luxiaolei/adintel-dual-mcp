import { createHash } from 'node:crypto';

export const FB_REDIRECT_HOSTS = new Set([
  'l.facebook.com',
  'lm.facebook.com',
  'l.instagram.com',
  'l.messenger.com',
]);

const TRACKING_PARAM_PREFIXES = ['utm_', 'hsa_', 'mc_', 'gad_'];
const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'msclkid',
  'ttclid',
  'yclid',
  'twclid',
  'igshid',
  'ref',
  'ref_src',
  '__tn__',
  'h',
]);

/**
 * Clean single-line text by collapsing whitespace and NBSPs.
 * @param {unknown} value
 * @returns {string | null}
 */
export function cleanText(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normalize a string array (e.g. publisher platforms).
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeStringList(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const cleaned = cleanText(String(item ?? ''));
    if (cleaned) {
      const lower = cleaned.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        out.push(lower);
      }
    }
  }
  return out.sort();
}

/**
 * Unwrap Meta/Facebook outbound redirect wrappers (`l.facebook.com/l.php?u=...`,
 * `lm.facebook.com`, `l.instagram.com`) and produce both the unwrapped target URL
 * and a tracking-stripped canonical URL for deterministic deduplication.
 *
 * @param {string | null | undefined} rawUrl
 * @param {{ maxDepth?: number }} [options]
 */
export function unwrapFacebookRedirectUrl(rawUrl, options = {}) {
  const maxDepth = options.maxDepth ?? 5;
  const cleanedInput = cleanText(rawUrl);
  if (!cleanedInput) {
    return {
      rawUrl: null,
      unwrappedUrl: null,
      canonicalUrl: null,
      landingDomain: null,
      wasRedirectWrapped: false,
      unwrapDepth: 0,
    };
  }

  let current = cleanedInput;
  let unwrapDepth = 0;

  for (let depth = 0; depth < maxDepth; depth += 1) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      break;
    }

    const host = parsed.hostname.toLowerCase();
    if (!FB_REDIRECT_HOSTS.has(host)) {
      break;
    }

    const target = parsed.searchParams.get('u') ?? parsed.searchParams.get('url');
    if (!target) {
      break;
    }

    let decoded = target.trim();
    // Handle double-encoded `u` parameters safely
    if (/^https?%3a%2f%2f/i.test(decoded)) {
      try {
        decoded = decodeURIComponent(decoded);
      } catch {
        // Keep original decoded value if percent-encoding is malformed
      }
    }

    if (!/^https?:\/\//i.test(decoded)) {
      break;
    }

    current = decoded;
    unwrapDepth += 1;
  }

  let parsedFinal;
  try {
    parsedFinal = new URL(current);
  } catch {
    return {
      rawUrl: cleanedInput,
      unwrappedUrl: current,
      canonicalUrl: current,
      landingDomain: null,
      wasRedirectWrapped: unwrapDepth > 0,
      unwrapDepth,
    };
  }

  const canonical = new URL(parsedFinal.toString());
  canonical.hash = '';
  const keptParams = [];
  for (const [key, val] of canonical.searchParams.entries()) {
    const lowerKey = key.toLowerCase();
    const isTracking =
      TRACKING_PARAM_EXACT.has(lowerKey) ||
      TRACKING_PARAM_PREFIXES.some((prefix) => lowerKey.startsWith(prefix)) ||
      /^c\[\d+\]$/.test(lowerKey);
    if (!isTracking) {
      keptParams.push([key, val]);
    }
  }
  keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
    aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
  );
  canonical.search = '';
  for (const [k, v] of keptParams) {
    canonical.searchParams.append(k, v);
  }

  const landingDomain = parsedFinal.hostname.replace(/^www\./i, '').toLowerCase();
  const normalizedPath = canonical.pathname.replace(/\/+$/, '') || '/';
  canonical.pathname = normalizedPath;

  const canonicalUrl = canonical.toString().replace(/\/$/, '');

  return {
    rawUrl: cleanedInput,
    unwrappedUrl: parsedFinal.toString(),
    canonicalUrl,
    landingDomain,
    wasRedirectWrapped: unwrapDepth > 0,
    unwrapDepth,
  };
}

/**
 * Compute a deterministic 16-character SHA-256 hex `angleHash` for creative deduplication.
 * Normalizes whitespace, case, and strips tracking parameters from landing URLs.
 *
 * @param {{
 *   pageName?: string | null,
 *   mediaType?: string | null,
 *   headline?: string | null,
 *   primaryText?: string | null,
 *   cta?: string | null,
 *   canonicalLandingUrl?: string | null,
 * }} input
 * @returns {string}
 */
export function computeAngleHash(input) {
  const parts = [
    (input.pageName ?? '').toLowerCase().replace(/\s+/g, ' ').trim(),
    (input.mediaType ?? 'UNKNOWN').toUpperCase().trim(),
    (input.headline ?? '').toLowerCase().replace(/\s+/g, ' ').trim(),
    (input.primaryText ?? '').toLowerCase().replace(/\s+/g, ' ').trim(),
    (input.cta ?? '').toLowerCase().replace(/\s+/g, ' ').trim(),
    (input.canonicalLandingUrl ?? '').toLowerCase().replace(/\/+$/, '').trim(),
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
}

/**
 * Pick first non-empty string value from candidate keys or single-element arrays.
 * @param {Record<string, unknown>} raw
 * @param {string[]} keys
 * @returns {string | null}
 */
function pickFirstText(raw, keys) {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string') {
      const cleaned = cleanText(value);
      if (cleaned) return cleaned;
    } else if (Array.isArray(value) && value.length > 0) {
      const cleaned = cleanText(String(value[0] ?? ''));
      if (cleaned) return cleaned;
    }
  }
  return null;
}

/**
 * Normalize media format into a closed enum.
 * @param {unknown} rawType
 * @returns {'IMAGE' | 'VIDEO' | 'CAROUSEL' | 'DCO' | 'TEXT' | 'UNKNOWN'}
 */
function normalizeMediaType(rawType) {
  const upper = String(rawType ?? '').trim().toUpperCase();
  if (!upper) return 'UNKNOWN';
  if (upper.includes('VIDEO')) return 'VIDEO';
  if (upper.includes('CAROUSEL') || upper.includes('MULTI')) return 'CAROUSEL';
  if (upper.includes('DCO') || upper.includes('DYNAMIC')) return 'DCO';
  if (upper.includes('IMAGE') || upper.includes('PHOTO') || upper.includes('STATIC')) return 'IMAGE';
  if (upper.includes('TEXT')) return 'TEXT';
  return 'UNKNOWN';
}

/**
 * Normalize a single raw Meta Ad Library record deterministically:
 * - Unwraps `l.facebook.com` / `lm.facebook.com` / `l.instagram.com` redirect URLs
 * - Strips tracking params (`fbclid`, `utm_*`, etc.) for canonical URL
 * - Generates a deterministic `angleHash` for creative angle deduplication
 *
 * @param {Record<string, unknown>} raw
 * @param {{ seenAngleHashes?: Set<string> | string[] }} [options]
 */
export function normalizeMetaAdRecord(raw, options = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('normalizeMetaAdRecord expects a non-null plain object.');
  }

  const adId = pickFirstText(raw, ['adId', 'ad_id', 'adArchiveId', 'ad_archive_id', 'id']);
  const pageName =
    pickFirstText(raw, ['pageName', 'page_name', 'advertiserName', 'advertiser']) ??
    'Unknown Page';
  const pageId = pickFirstText(raw, ['pageId', 'page_id']);
  const headline = pickFirstText(raw, [
    'headline',
    'title',
    'ad_creative_link_titles',
    'linkTitle',
  ]);
  const primaryText = pickFirstText(raw, [
    'primaryText',
    'primary_text',
    'body',
    'bodyText',
    'ad_creative_bodies',
  ]);
  const cta = pickFirstText(raw, ['cta', 'callToAction', 'cta_text', 'call_to_action']);
  const rawLanding = pickFirstText(raw, [
    'landingUrl',
    'landing_url',
    'destinationUrl',
    'destination_url',
    'linkUrl',
    'link_url',
    'url',
  ]);
  const mediaType = normalizeMediaType(
    raw.mediaType ?? raw.media_type ?? raw.displayFormat ?? raw.display_format ?? raw.format,
  );
  const startedRunning = pickFirstText(raw, [
    'startedRunning',
    'started_running',
    'startDate',
    'ad_delivery_start_time',
  ]);
  const impressionsRange = pickFirstText(raw, ['impressionsRange', 'impressions_range', 'impressions']);
  const platforms = normalizeStringList(
    raw.platforms ?? raw.publisherPlatforms ?? raw.publisher_platforms,
  );

  let isActive = null;
  if (typeof raw.isActive === 'boolean') {
    isActive = raw.isActive;
  } else if (typeof raw.is_active === 'boolean') {
    isActive = raw.is_active;
  } else if (typeof raw.status === 'string') {
    const s = raw.status.trim().toUpperCase();
    if (s === 'ACTIVE') isActive = true;
    else if (s === 'INACTIVE' || s === 'STOPPED') isActive = false;
  }

  const unwrapped = unwrapFacebookRedirectUrl(rawLanding);
  const angleHash = computeAngleHash({
    pageName,
    mediaType,
    headline,
    primaryText,
    cta,
    canonicalLandingUrl: unwrapped.canonicalUrl,
  });

  let isDuplicateAngle = null;
  if (options.seenAngleHashes instanceof Set) {
    isDuplicateAngle = options.seenAngleHashes.has(angleHash);
  } else if (Array.isArray(options.seenAngleHashes)) {
    isDuplicateAngle = options.seenAngleHashes.includes(angleHash);
  }

  return {
    adId,
    pageId,
    pageName,
    isActive,
    startedRunning,
    platforms,
    mediaType,
    headline,
    primaryText,
    cta,
    rawLandingUrl: unwrapped.rawUrl,
    unwrappedLandingUrl: unwrapped.unwrappedUrl,
    canonicalLandingUrl: unwrapped.canonicalUrl,
    landingDomain: unwrapped.landingDomain,
    wasRedirectWrapped: unwrapped.wasRedirectWrapped,
    impressionsRange,
    angleHash,
    isDuplicateAngle,
  };
}

/**
 * Normalize and deterministically deduplicate a batch of Meta Ad records by `angleHash`.
 *
 * @param {Array<Record<string, unknown>>} records
 * @param {{ dedupe?: boolean }} [options]
 */
export function normalizeMetaAdBatch(records, options = {}) {
  if (!Array.isArray(records)) {
    throw new TypeError('normalizeMetaAdBatch expects an array of raw ad records.');
  }

  const dedupe = options.dedupe !== false;
  const seen = new Set();
  const normalizedAll = [];
  const dedupedMap = new Map();

  for (const raw of records) {
    const norm = normalizeMetaAdRecord(raw, { seenAngleHashes: seen });
    normalizedAll.push(norm);

    if (!seen.has(norm.angleHash)) {
      seen.add(norm.angleHash);
      dedupedMap.set(norm.angleHash, {
        ...norm,
        duplicateCount: 0,
        duplicateAdIds: [],
      });
    } else {
      const existing = dedupedMap.get(norm.angleHash);
      existing.duplicateCount += 1;
      if (norm.adId) {
        existing.duplicateAdIds.push(norm.adId);
      }
    }
  }

  const dedupedRecords = Array.from(dedupedMap.values());

  return {
    totalInput: records.length,
    uniqueAngles: dedupedRecords.length,
    duplicateCount: records.length - dedupedRecords.length,
    records: dedupe ? dedupedRecords : normalizedAll,
  };
}
