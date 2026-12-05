import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODE_A_SEARCH,
  MODE_B_DP,
  auditAmazonAsinBatch,
} from '../src/index.js';

describe('Amazon ASIN batch auditor', () => {
  it('strictly isolates Mode A search fields from Mode B /dp/ BSR fields and strips leaked BSR in Mode A', () => {
    const audit = auditAmazonAsinBatch([
      {
        asin: 'B08N5WRWNW',
        mode: 'MODE_A_SEARCH',
        searchRank: 3,
        title: 'Echo Dot (4th Gen), Smart speaker',
        brand: 'Amazon',
        price: '$49.99',
        rating: '4.7',
        reviewCount: '12,345',
        isSponsored: true,
        isPrime: true,
        bsrRank: 15,
        bsrCategory: 'Amazon Devices',
      },
      {
        asin: 'B09V3KXJPB',
        sourceUrl: 'https://www.amazon.com/dp/B09V3KXJPB?th=1',
        title: 'Apple AirPods Pro (2nd Gen)',
        brand: 'Apple',
        price: 189.99,
        bsrText: '#4 in Electronics (See Top 100 in Electronics)',
        subBsrText: '#1 in Earbud Headphones',
        fulfillmentType: 'FBA',
        sellerCount: 14,
        dateFirstAvailable: '2022-09-07',
      },
    ]);

    assert.equal(audit.summary.totalInput, 2);
    assert.equal(audit.summary.validCount, 2);
    assert.equal(audit.summary.invalidCount, 0);
    assert.equal(audit.summary.modeACount, 1);
    assert.equal(audit.summary.modeBCount, 1);
    assert.equal(audit.summary.warningCount, 1);

    const modeAItem = audit.items[0];
    assert.equal(modeAItem.mode, MODE_A_SEARCH);
    assert.equal(modeAItem.fieldBoundary, 'SEARCH_PAGE_ONLY');
    assert.equal(modeAItem.dpBsrFields, null);
    assert.equal(modeAItem.searchFields.searchRank, 3);
    assert.equal(modeAItem.searchFields.price, 49.99);
    assert.equal(modeAItem.searchFields.reviewCount, 12345);
    assert.equal(modeAItem.warnings.length, 1);
    assert.match(modeAItem.warnings[0], /MODE_A_DP_FIELD_STRIPPED/);

    const modeBItem = audit.items[1];
    assert.equal(modeBItem.mode, MODE_B_DP);
    assert.equal(modeBItem.fieldBoundary, 'DP_DETAIL_WITH_BSR');
    assert.equal(modeBItem.dpBsrFields.bsrRank, 4);
    assert.equal(modeBItem.dpBsrFields.bsrCategory, 'Electronics');
    assert.equal(modeBItem.dpBsrFields.subCategoryBsrRank, 1);
    assert.equal(modeBItem.dpBsrFields.subCategoryName, 'Earbud Headphones');
    assert.equal(modeBItem.dpBsrFields.fulfillmentType, 'FBA');
    assert.equal(modeBItem.dpBsrFields.dpUrl, 'https://www.amazon.com/dp/B09V3KXJPB');
    assert.equal(modeBItem.warnings.length, 0);

    const csvLines = audit.csv.split('\n');
    assert.equal(csvLines.length, 3);
    assert.match(csvLines[1], /^MODE_A_SEARCH,B08N5WRWNW,3,"Echo Dot \(4th Gen\), Smart speaker"/);
    assert.match(csvLines[1], /,,,,,,,,"?MODE_A_DP_FIELD_STRIPPED/);
    assert.match(
      csvLines[2],
      /^MODE_B_DP,B09V3KXJPB,,Apple AirPods Pro \(2nd Gen\),Apple,189\.99,USD,,,,,,4,Electronics,1,Earbud Headphones,FBA,14,2022-09-07,https:\/\/www\.amazon\.com\/dp\/B09V3KXJPB,$/,
    );
  });

  it('flags invalid ASINs, ambiguous modes, and Mode B missing BSR cleanly', () => {
    const audit = auditAmazonAsinBatch(
      [
        { asin: 'INVALID', mode: 'A' },
        { asin: 'B07FZ8S74R' },
        { asin: 'B07FZ8S74R', mode: 'B', title: 'No BSR yet' },
      ],
      { format: 'json' },
    );

    assert.equal(audit.summary.validCount, 1);
    assert.equal(audit.summary.invalidCount, 2);
    assert.equal(audit.csv, undefined);
    assert.match(audit.items[0].warnings[0], /MODE_B_MISSING_BSR/);
  });
});
