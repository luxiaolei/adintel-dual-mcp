# AdIntel Dual MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-luxiaolei-adintel-dual-mcp-dc707024/badge.svg)](https://www.tensorblock.co/mcp/servers/github-luxiaolei-adintel-dual-mcp-dc707024)

> **Free MIT Local MCP (`$0`) vs. Browser Capture Extensions (`$29` One-Time Pro)**: This repository provides a free MIT-licensed Node.js stdio MCP server (`0` dependencies, `0` network calls, `0` API keys) for normalizing exported Meta Ad Library records and auditing Amazon ASIN Mode A/B schemas.
> **Optional In-Browser Capture & Video Hook Audit**: Need 1-click Chrome DOM export before running local audits? Companion extensions **AdScope** (`tools.intellifin.org/adscope`, CWS ID `jmigcgdcpoghgkbokfelloifipklndbf`, up to 500 Meta ads/batch) and **ASINPulse** (`tools.intellifin.org/asinpulse`, CWS ID `gcjhpekakbcemolnbmplaaaankbhdmoi`, Amazon US `/s` and `/dp/` BSR capture) include a free 20-row tier or a flat **$29 one-time Pro license** (no subscription). Need shot-by-shot 0-3s hook breakdowns from exported Meta ad MP4s? Try **[AdHook X-Ray](https://tools.intellifin.org/adhook-xray)** (free daily check, `$9` for 25 runs, or `$29` for 120 runs).

<!-- mcp-name: io.github.luxiaolei/adintel-dual-mcp -->

Zero-dependency, read-only Node.js (`>=20.0.0`) ESM stdio MCP server implementing protocol `2024-11-05`. All redirect unwrapping, SHA-256 creative hashing, and Mode A/B schema boundary checks execute locally over newline-delimited JSON-RPC 2.0 `stdin`/`stdout` with zero external npm packages, zero outbound sockets, and zero credentials.

| Component | Input Source | Execution & Boundary | License / Price |
| :--- | :--- | :--- | :--- |
| **AdIntel Dual MCP (This Repo)** | Exported Meta Ad Library & Amazon ASIN JSON/CSV payloads | Local Node.js `>=20` `stdio` (`readOnlyHint: true`, `openWorldHint: false`) | **Free (`MIT`)** |
| **AdScope Chrome Extension** | Live Meta Ad Library browser DOM | Local Chrome capture to CSV/JSON (up to 500 ads/batch in Pro) | **Free (20 rows/run) / `$29` one-time** |
| **ASINPulse Chrome Extension** | Live Amazon US `/s` search & `/dp/` detail DOM | Local Mode A bulk search + Mode B `/dp/` BSR & fee CSV export | **Free (20 rows/run) / `$29` one-time** |
| **[AdHook X-Ray](https://tools.intellifin.org/adhook-xray)** | Exported competitor MP4/WebM clips or SRT/scripts | 0-3s hook score, beat timeline, CSV/JSON & remake brief | **Free daily check / `$9` (25) or `$29` (120)** |

## 30-Second Local Setup

1. Run the offline test suite:

```bash
node --test
```

2. Start the stdio MCP server:

```bash
node ./server.mjs
```

3. Register in your MCP client (`Claude Desktop`, `Cursor`, or `Antigravity`):

```json
{
  "mcpServers": {
    "adintel-dual": {
      "command": "node",
      "args": ["/absolute/path/to/adintel-dual-mcp/server.mjs"]
    }
  }
}
```

## MCP Tools

Both tools declare `readOnlyHint: true`, `idempotentHint: true`, and `openWorldHint: false`.

### 1. `normalize_meta_ad_record` (`src/meta.js`)

- Unwraps nested `l.facebook.com`, `lm.facebook.com`, `l.instagram.com`, and `l.messenger.com` redirect links (up to depth 5, including double-encoded targets).
- Strips tracking query parameters (`fbclid`, `gclid`, `msclkid`, `ttclid`, `utm_*`, `hsa_*`, `mc_*`, `gad_*`, `h`, `__tn__`, `c[n]`) to build `canonicalLandingUrl`.
- Computes a deterministic 16-character SHA-256 `angleHash` for creative deduplication across single records or batches.

Example `tools/call` payload:

```json
{
  "name": "normalize_meta_ad_record",
  "arguments": {
    "dedupe": true,
    "records": [
      {
        "adId": "AD-1001",
        "pageName": "Acme Sleep",
        "headline": "Cooler Bamboo Sheets",
        "primaryText": "100-night trial with free returns.",
        "cta": "Shop Now",
        "mediaType": "VIDEO",
        "landingUrl": "https://store.local/sheets?sku=king&utm_campaign=q4&fbclid=sample123"
      }
    ]
  }
}
```

### 2. `audit_amazon_asin_batch` (`src/amazon.js`)

- Enforces strict separation between **Mode A (`MODE_A_SEARCH`, `/s` search page fields)** and **Mode B (`MODE_B_DP`, `/dp/` product page BSR fields)**.
- Strips and flags any `/dp/`-only BSR fields leaked into Mode A records (`MODE_A_DP_FIELD_STRIPPED`).
- Outputs structured JSON and/or 21-column RFC-4180 CSV.

Example `tools/call` payload:

```json
{
  "name": "audit_amazon_asin_batch",
  "arguments": {
    "format": "both",
    "strictModeA": true,
    "records": [
      {
        "asin": "B08N5WRWNW",
        "mode": "MODE_A_SEARCH",
        "searchRank": 2,
        "title": "Compact Smart Speaker",
        "price": "$49.99",
        "bsrRank": 15
      },
      {
        "asin": "B09V3KXJPB",
        "sourceUrl": "https://www.amazon.com/dp/B09V3KXJPB",
        "title": "Noise-Cancelling Earbuds",
        "price": 189.99,
        "bsrText": "#4 in Electronics (See Top 100 in Electronics)",
        "fulfillmentType": "FBA"
      }
    ]
  }
}
```

## Companion Pro Chrome Extensions ($29 One-Time)

This MCP server normalizes and audits structured records locally at `$0`. For one-click browser capture directly in Chrome:

- **AdScope ($29 Pro lifetime license)**: Local Meta Ad Library capture and CSV export (free 20 rows/run; up to 500 ads per batch in Pro). Chrome Web Store ID: `jmigcgdcpoghgkbokfelloifipklndbf` (`https://tools.intellifin.org/adscope`).
- **ASINPulse ($29 Pro lifetime license)**: Local Amazon US `/s` and `/dp/` ASIN capture with Mode A/B separation and BSR/fee CSV export (free 20 rows/run; `$29` one-time Pro). Chrome Web Store ID: `gcjhpekakbcemolnbmplaaaankbhdmoi` (`https://tools.intellifin.org/asinpulse`).

## License

MIT License. See [LICENSE](./LICENSE).
