# AdIntel Dual MCP v0.1.0 Release Notes & GitHub Repository Manifest

- **Package**: `adintel-dual-mcp` (`v0.1.0`)
- **Release Date**: `2026-12-05`
- **Runtime**: Node.js `>=20.0.0` (Pure ESM, `0` npm dependencies)
- **Transport & Protocol**: Newline-delimited JSON-RPC 2.0 over `stdin`/`stdout` (MCP `2024-11-05`)
- **Tool Annotations**: `readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false`
- **Target GitHub Repository**: `https://github.com/luxiaolei/adintel-dual-mcp`

## 1. Open-Source License Declaration (MIT)

`AdIntel Dual MCP` (`v0.1.0`) is released as free and open-source software under the **MIT License** (`Copyright (c) 2026 IntelliFin Tools`; full text in [LICENSE](./LICENSE)).

- Commercial and personal use, modification, distribution, and private integration are permitted without royalty under MIT terms.
- All normalization, redirect unwrapping, SHA-256 hashing, and CSV formatting execute locally inside the Node.js standard library (`node:fs`, `node:readline`, `node:crypto`, `node:url`) with zero telemetry, zero outbound network sockets, and zero API keys.

## 2. Architecture Overview

```text
[Optional Browser Capture: AdScope CSV / ASINPulse Mode A+B JSON/CSV]
   |
   v
[MCP Host Client: Claude Desktop | Cursor | Antigravity]
   |  JSON-RPC 2.0 (newline-delimited stdin / stdout, MCP 2024-11-05)
   v
[server.mjs :: startStdioServer()]
   |  in-memory dispatch (0 network sockets, 0 third-party packages)
   v
[src/mcp.js :: handleJsonRpcRequest()]
   |  annotations: readOnlyHint=true, idempotentHint=true, openWorldHint=false
   |
   +==> normalize_meta_ad_record (src/meta.js)
   |      1. Unwrap l.facebook / lm.facebook / l.instagram / l.messenger (depth <= 5)
   |      2. Strip fbclid, gclid, msclkid, ttclid, utm_*, hsa_*, mc_*, gad_*, h, __tn__, c[n]
   |      3. Output canonicalLandingUrl + 16-char SHA-256 angleHash + batch dedupe
   |
   +==> audit_amazon_asin_batch (src/amazon.js)
          1. Resolve MODE_A_SEARCH (/s) vs MODE_B_DP (/dp/ or /gp/product/)
          2. Strip leaked /dp/ BSR fields from Mode A rows (MODE_A_DP_FIELD_STRIPPED)
          3. Output structured JSON summary/items + 21-column RFC-4180 CSV
```

## 3. Verified Performance & Test Metrics

Measured via Node.js built-in test runner (`node --test`) and syntax verifier (`node --check server.mjs`) on macOS Apple Silicon (`2026-12-05`):

- **Suite Pass Rate**: `12/12` tests passing across `4` suites (`0` failed, `0` skipped, `100%` PASS)
- **Full Test Runner Wall Time (`duration_ms`)**: `602.16 ms` (`602.156958 ms`)
- **Entrypoint Syntax Verification (`node --check server.mjs`)**: Exit `0` (`60 ms`)
- **Dependency & Code Footprint**: `0` packages in `node_modules` (`0 B`), `34,318 B` (`~33.5 KB`) across `server.mjs` and `src/*.js`

| Test Suite | Cases | Suite Latency | Per-Case Range | Verified Coverage |
| :--- | :---: | :---: | :---: | :--- |
| `test/amazon.test.js` | `2/2` PASS | `8.69 ms` | `0.27 ms` to `7.01 ms` | Mode A (`/s`) vs Mode B (`/dp/`) boundary isolation, `MODE_A_DP_FIELD_STRIPPED` warning, `MODE_B_MISSING_BSR` check, 21-column RFC-4180 CSV |
| `test/meta.test.js` | `5/5` PASS | `9.20 ms` | `0.21 ms` to `2.19 ms` | Single and 2-hop mobile/IG redirect unwrapping, tracking parameter removal, 16-char SHA-256 `angleHash` stability, batch deduplication |
| `test/mcp.test.js` | `3/3` PASS | `10.66 ms` | `0.17 ms` to `5.53 ms` | In-memory JSON-RPC 2.0 `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call` structured output, `-32601` / `-32602` errors |
| `test/server.e2e.test.js` | `2/2` PASS | `184.08 ms` | `62.22 ms` to `120.72 ms` | 2 spawned child-process `stdio` lifecycles (12 JSON-RPC round-trips, `-32700` / `-32600` / `-32601` / `-32602` error recovery, clean EOF exit `0`) |

## 4. 3-Line Client Setup (`Claude Desktop / Cursor / Antigravity`)

Add this 3-line JSON configuration to any of the three MCP host clients (replace `/absolute/path/to/adintel-mcp/server.mjs` with your local path):

- **Claude Desktop**: `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows)
- **Cursor**: `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (workspace)
- **Antigravity**: `~/.gemini/antigravity/mcp_config.json`

```json
{
  "mcpServers": { "adintel-dual": { "command": "node", "args": ["/absolute/path/to/adintel-mcp/server.mjs"] } }
}
```

If your config file already has a `"mcpServers"` block, insert these 3 lines inside `"mcpServers"`:

```json
"adintel-dual": {
  "command": "node",
  "args": ["/absolute/path/to/adintel-mcp/server.mjs"]
}
```

## 5. Optional $29 Companion Pro Chrome Extensions

`AdIntel Dual MCP` normalizes and audits structured records locally at `$0` under the MIT License. Teams that want one-click in-browser capture in Chrome before piping exports into Claude Desktop, Cursor, or Antigravity can pair it with two optional companion extensions (flat `$29` one-time Pro lifetime license each, zero recurring subscription):

- **AdScope ($29 Pro one-time license)**: Local Meta Ad Library batch capture and CSV export in Chrome (up to 500 ads per batch). Product page: [https://tools.intellifin.org/adscope](https://tools.intellifin.org/adscope) | Chrome Web Store ID: `jmigcgdcpoghgkbokfelloifipklndbf`.
- **ASINPulse ($29 Pro one-time license)**: Local Amazon US `/s` search and `/dp/` product-page ASIN capture with Mode A/B separation and BSR/fee CSV export. Product page: [https://tools.intellifin.org/asinpulse](https://tools.intellifin.org/asinpulse) | Chrome Web Store ID: `gcjhpekakbcemolnbmplaaaankbhdmoi`.

## 6. GitHub Repository Manifest & Publish Checklist (`v0.1.0`)

### Repository Metadata
- **Repository Slug**: `https://github.com/luxiaolei/adintel-dual-mcp`
- **Release Tag**: `v0.1.0` (`AdIntel Dual MCP v0.1.0`)
- **GitHub About Description (142 chars)**: `Zero-dependency Node.js stdio MCP server for deterministic Meta Ad Library URL/angle normalization and Amazon ASIN Mode A/B field auditing.`
- **Topics**: `mcp`, `model-context-protocol`, `meta-ad-library`, `amazon-asin`, `claude-desktop`, `cursor`, `antigravity`, `nodejs`, `zero-dependency`, `csv`

### File-Level Repository Manifest

| Path | Size | Public GitHub Repo Disposition | Purpose |
| :--- | :---: | :---: | :--- |
| `LICENSE` | `1,073 B` | `SHIP` | MIT License (`Copyright (c) 2026 IntelliFin Tools`) |
| `package.json` | `645 B` | `SHIP` | Package metadata (`v0.1.0`, ESM, `node >=20.0.0`, `bin: adintel-mcp`) |
| `README.md` | `2,194 B` | `SHIP` | 30-second setup, tool documentation, `$29` Pro extension reference |
| `RELEASE_v0.1.0.md` | `8,525 B` | `SHIP` | `v0.1.0` release notes, architecture, benchmarks, 3-line setup, manifest |
| `server.mjs` | `1,699 B` | `SHIP` | Executable newline-delimited JSON-RPC 2.0 `stdio` MCP entrypoint |
| `src/index.js` | `474 B` | `SHIP` | Public programmatic ESM exports |
| `src/server.js` | `483 B` | `SHIP` | Secondary programmatic `stdio` server wrapper |
| `src/mcp.js` | `8,538 B` | `SHIP` | Pure MCP `2024-11-05` JSON-RPC dispatcher and JSON Schemas |
| `src/meta.js` | `10,943 B` | `SHIP` | Meta redirect unwrapper and 16-char SHA-256 `angleHash` deduplicator |
| `src/amazon.js` | `12,181 B` | `SHIP` | Amazon ASIN Mode A/B field-boundary auditor and RFC-4180 CSV writer |
| `test/meta.test.js` | `4,728 B` | `SHIP` | 5 unit tests for redirect unwrapping and `angleHash` deduplication |
| `test/amazon.test.js` | `3,557 B` | `SHIP` | 2 unit tests for Mode A/B boundary enforcement and CSV output |
| `test/mcp.test.js` | `3,004 B` | `SHIP` | 3 unit tests for JSON-RPC 2.0 lifecycle and error codes |
| `test/server.e2e.test.js` | `11,162 B` | `SHIP` | 2 child-process `stdio` E2E tests covering normal and error flows |
| `DIRECTORY_SUBMISSION_PACK.md` | `12,497 B` | `EXCLUDE` (local ops) | Internal 5-directory launch copy pack kept in `money-scout/adintel-mcp/` |

### Pre-Publish Verification Checklist
- [x] `node --test` passes `12/12` cases across `4` suites (`602.16 ms`, exit `0`).
- [x] `node --check server.mjs` exits `0`.
- [x] Zero runtime or dev dependencies in `package.json` (`"private": true` set for git-first release; flip to `"private": false` only if publishing to npm registry).
- [x] Zero em-dashes (`U+2014` / `U+2013`) across `README.md`, `RELEASE_v0.1.0.md`, and `DIRECTORY_SUBMISSION_PACK.md`.
- [x] Zero credentials, tokens, or private endpoints in tracked files; exclude `DIRECTORY_SUBMISSION_PACK.md` when exporting standalone public git tree.
