import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FB_REDIRECT_HOSTS,
  unwrapFacebookRedirectUrl,
  computeAngleHash,
  normalizeMetaAdRecord,
  normalizeMetaAdBatch,
} from '../src/index.js';

const [PRIMARY_HOST, MOBILE_HOST, IG_HOST] = Array.from(FB_REDIRECT_HOSTS);

function buildFixtureLink(host, target, extraEntries = []) {
  const qs = [['u', target], ...extraEntries]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `https://${host}/l.php?${qs}`;
}

describe('Meta Ad Library normalizer', () => {
  it('unwraps l.facebook.com redirect URLs and strips tracking params', () => {
    const target = 'https://www.store.local/pricing/?plan=pro&utm_medium=paid&fbclid=sample123';
    const wrapped = buildFixtureLink(PRIMARY_HOST, target, [['h', 'AT0sample']]);
    const res = unwrapFacebookRedirectUrl(wrapped);

    assert.equal(res.wasRedirectWrapped, true);
    assert.equal(res.unwrapDepth, 1);
    assert.equal(res.landingDomain, 'store.local');
    assert.equal(res.unwrappedUrl, target);
    assert.equal(res.canonicalUrl, 'https://www.store.local/pricing?plan=pro');
  });

  it('unwraps nested mobile redirect chains', () => {
    const finalTarget = 'https://shop.brand.local/bundle?utm_campaign=q4&sku=42';
    const inner = buildFixtureLink(IG_HOST, finalTarget);
    const outer = buildFixtureLink(MOBILE_HOST, inner, [['h', 'AT9sample']]);
    const res = unwrapFacebookRedirectUrl(outer);

    assert.equal(res.wasRedirectWrapped, true);
    assert.equal(res.unwrapDepth, 2);
    assert.equal(res.landingDomain, 'shop.brand.local');
    assert.equal(res.canonicalUrl, 'https://shop.brand.local/bundle?sku=42');
  });

  it('produces identical angleHash across duplicate creatives with different adIds and tracking params', () => {
    const ad1 = normalizeMetaAdRecord({
      ad_id: '100001',
      page_name: 'Acme Sleep',
      headline: 'Sleep Cooler Tonight',
      primary_text: 'Zero-sweat bamboo sheets backed by a 100-night trial.',
      cta: 'Shop Now',
      mediaType: 'video',
      landingUrl: buildFixtureLink(
        PRIMARY_HOST,
        'https://store.local/sheets?utm_campaign=spring_a&fbclid=AAA',
        [['h', 'AT1']],
      ),
      platforms: ['Instagram', 'Facebook'],
      status: 'ACTIVE',
    });

    const ad2 = normalizeMetaAdRecord({
      adId: '100002',
      pageName: '  acme   sleep ',
      headline: 'sleep cooler tonight',
      primaryText: 'Zero-sweat bamboo sheets   backed by a 100-night trial.',
      callToAction: 'shop now',
      format: 'VIDEO',
      destinationUrl: 'https://store.local/sheets/?fbclid=BBB&utm_medium=paid',
      publisherPlatforms: ['facebook', 'instagram'],
      isActive: true,
    });

    assert.equal(ad1.angleHash.length, 16);
    assert.equal(ad1.angleHash, ad2.angleHash);
    assert.equal(ad1.wasRedirectWrapped, true);
    assert.equal(ad2.wasRedirectWrapped, false);
    assert.deepEqual(ad1.platforms, ['facebook', 'instagram']);
    assert.equal(ad1.isActive, true);
  });

  it('produces distinct angleHash when copy or landing path changes', () => {
    const h1 = computeAngleHash({
      pageName: 'Acme',
      mediaType: 'IMAGE',
      headline: 'Save 30% Today',
      primaryText: 'Limited offer.',
      cta: 'Shop Now',
      canonicalLandingUrl: 'https://store.local/offer-a',
    });
    const h2 = computeAngleHash({
      pageName: 'Acme',
      mediaType: 'IMAGE',
      headline: 'Save 30% Today',
      primaryText: 'Limited offer.',
      cta: 'Shop Now',
      canonicalLandingUrl: 'https://store.local/offer-b',
    });

    assert.notEqual(h1, h2);
  });

  it('deduplicates a Meta ad batch by angleHash and tracks duplicateAdIds', () => {
    const batch = normalizeMetaAdBatch([
      {
        adId: 'A1',
        pageName: 'Acme',
        headline: 'Hook 1',
        primaryText: 'Body 1',
        cta: 'Learn More',
        landingUrl: buildFixtureLink(PRIMARY_HOST, 'https://store.local/p1?fbclid=1'),
      },
      {
        adId: 'A2',
        pageName: 'Acme',
        headline: 'Hook 1',
        primaryText: 'Body 1',
        cta: 'Learn More',
        landingUrl: 'https://store.local/p1?utm_medium=meta',
      },
      {
        adId: 'B1',
        pageName: 'Acme',
        headline: 'Hook 2',
        primaryText: 'Body 2',
        cta: 'Shop Now',
        landingUrl: 'https://store.local/p2',
      },
    ]);

    assert.equal(batch.totalInput, 3);
    assert.equal(batch.uniqueAngles, 2);
    assert.equal(batch.duplicateCount, 1);
    assert.equal(batch.records.length, 2);
    assert.equal(batch.records[0].duplicateCount, 1);
    assert.deepEqual(batch.records[0].duplicateAdIds, ['A2']);
  });
});
