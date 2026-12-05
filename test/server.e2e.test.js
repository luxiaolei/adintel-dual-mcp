import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FB_REDIRECT_HOSTS, MCP_PROTOCOL_VERSION } from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = join(__dirname, '..', 'server.mjs');
const [PRIMARY_REDIRECT_HOST] = Array.from(FB_REDIRECT_HOSTS);

function buildRedirectFixture(host, target, extraEntries = []) {
  const qs = [['u', target], ...extraEntries]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `https://${host}/l.php?${qs}`;
}

function spawnMcpServer() {
  const child = spawn(process.execPath, [SERVER_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const stderrChunks = [];
  child.stderr.on('data', (chunk) => stderrChunks.push(chunk.toString('utf8')));

  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pendingLines = [];
  const waiters = [];

  rl.on('line', (line) => {
    if (waiters.length > 0) {
      const resolve = waiters.shift();
      resolve(line);
    } else {
      pendingLines.push(line);
    }
  });

  function nextResponse(timeoutMs = 5000) {
    if (pendingLines.length > 0) {
      return Promise.resolve(JSON.parse(pendingLines.shift()));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(onLine);
        if (idx !== -1) waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for MCP stdio response after ${timeoutMs}ms`));
      }, timeoutMs);

      function onLine(line) {
        clearTimeout(timer);
        try {
          resolve(JSON.parse(line));
        } catch (err) {
          reject(err);
        }
      }

      waiters.push(onLine);
    });
  }

  function send(payload) {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    child.stdin.write(`${raw}\n`);
  }

  function closeAndWait() {
    return new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => {
        rl.close();
        resolve({
          code,
          signal,
          stderr: stderrChunks.join(''),
          remainingLines: pendingLines.length,
        });
      });
      child.stdin.end();
    });
  }

  return { child, send, nextResponse, closeAndWait };
}

describe('AdIntel Dual MCP stdio server E2E', () => {
  it('completes initialize, notification, ping, tools/list, and both tools/call over real stdio', async () => {
    const srv = spawnMcpServer();

    try {
      // 1. initialize
      srv.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'e2e-test-client', version: '1.0.0' },
        },
      });
      const initRes = await srv.nextResponse();
      assert.equal(initRes.jsonrpc, '2.0');
      assert.equal(initRes.id, 1);
      assert.equal(initRes.result.protocolVersion, MCP_PROTOCOL_VERSION);
      assert.equal(initRes.result.serverInfo.name, 'adintel-dual-mcp');
      assert.deepEqual(initRes.result.capabilities, { tools: { listChanged: false } });

      // 2. notifications/initialized (must produce no response) + blank line + ping
      srv.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      srv.send('');
      srv.send({ jsonrpc: '2.0', id: 2, method: 'ping' });
      const pingRes = await srv.nextResponse();
      assert.equal(pingRes.id, 2);
      assert.deepEqual(pingRes.result, {});

      // 3. tools/list
      srv.send({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} });
      const listRes = await srv.nextResponse();
      assert.equal(listRes.id, 3);
      assert.equal(listRes.result.tools.length, 2);
      assert.deepEqual(
        listRes.result.tools.map((t) => t.name),
        ['normalize_meta_ad_record', 'audit_amazon_asin_batch'],
      );
      for (const tool of listRes.result.tools) {
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.equal(tool.annotations.openWorldHint, false);
      }

      // 4. tools/call -> normalize_meta_ad_record (single record with redirect wrapper)
      const wrappedUrl = buildRedirectFixture(
        PRIMARY_REDIRECT_HOST,
        'https://shop.local/offer?plan=pro&utm_medium=paid&fbclid=sample123',
        [['h', 'AT0test']],
      );
      srv.send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'normalize_meta_ad_record',
          arguments: {
            record: {
              adId: 'AD-1001',
              pageName: 'Acme Labs',
              headline: 'Cut Ad Waste',
              primaryText: 'Deterministic normalization for Meta Ad Library exports.',
              cta: 'Learn More',
              landingUrl: wrappedUrl,
              platforms: ['Instagram', 'Facebook'],
              isActive: true,
            },
          },
        },
      });
      const metaSingleRes = await srv.nextResponse();
      assert.equal(metaSingleRes.id, 4);
      assert.equal(metaSingleRes.result.isError, false);
      assert.equal(metaSingleRes.result.structuredContent.wasRedirectWrapped, true);
      assert.equal(metaSingleRes.result.structuredContent.landingDomain, 'shop.local');
      assert.equal(
        metaSingleRes.result.structuredContent.canonicalLandingUrl,
        'https://shop.local/offer?plan=pro',
      );
      assert.equal(metaSingleRes.result.structuredContent.angleHash.length, 16);
      assert.deepEqual(
        JSON.parse(metaSingleRes.result.content[0].text),
        metaSingleRes.result.structuredContent,
      );

      // 5. tools/call -> normalize_meta_ad_record (batch deduplication)
      srv.send({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'normalize_meta_ad_record',
          arguments: {
            dedupe: true,
            records: [
              {
                adId: 'AD-1',
                pageName: 'Acme Labs',
                headline: 'Hook A',
                primaryText: 'Body A',
                cta: 'Shop Now',
                landingUrl: 'https://shop.local/p1?fbclid=111',
              },
              {
                adId: 'AD-2',
                pageName: '  acme labs ',
                headline: 'hook a',
                primaryText: 'Body A',
                cta: 'shop now',
                landingUrl: 'https://shop.local/p1?utm_campaign=retarget',
              },
            ],
          },
        },
      });
      const metaBatchRes = await srv.nextResponse();
      assert.equal(metaBatchRes.id, 5);
      assert.equal(metaBatchRes.result.isError, false);
      assert.equal(metaBatchRes.result.structuredContent.totalInput, 2);
      assert.equal(metaBatchRes.result.structuredContent.uniqueAngles, 1);
      assert.equal(metaBatchRes.result.structuredContent.duplicateCount, 1);
      assert.deepEqual(metaBatchRes.result.structuredContent.records[0].duplicateAdIds, ['AD-2']);

      // 6. tools/call -> audit_amazon_asin_batch (Mode A strict strip + Mode B /dp/ BSR + CSV)
      srv.send({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'audit_amazon_asin_batch',
          arguments: {
            format: 'both',
            strictModeA: true,
            records: [
              {
                asin: 'B08N5WRWNW',
                mode: 'MODE_A_SEARCH',
                searchRank: 2,
                title: 'Smart Speaker Gen 4',
                price: '$49.99',
                bsrRank: 12,
                bsrCategory: 'Electronics',
              },
              {
                asin: 'B09V3KXJPB',
                sourceUrl: 'https://www.amazon.com/dp/B09V3KXJPB',
                title: 'Wireless Earbuds Pro',
                price: 189.99,
                bsrText: '#4 in Electronics (See Top 100 in Electronics)',
                fulfillmentType: 'FBA',
              },
            ],
          },
        },
      });
      const amazonRes = await srv.nextResponse();
      assert.equal(amazonRes.id, 6);
      assert.equal(amazonRes.result.isError, false);
      const audit = amazonRes.result.structuredContent;
      assert.equal(audit.summary.totalInput, 2);
      assert.equal(audit.summary.modeACount, 1);
      assert.equal(audit.summary.modeBCount, 1);
      assert.equal(audit.summary.warningCount, 1);
      assert.equal(audit.items[0].dpBsrFields, null);
      assert.match(audit.items[0].warnings[0], /MODE_A_DP_FIELD_STRIPPED/);
      assert.equal(audit.items[1].dpBsrFields.bsrRank, 4);
      assert.equal(audit.items[1].dpBsrFields.bsrCategory, 'Electronics');
      assert.match(audit.csv, /MODE_A_SEARCH,B08N5WRWNW/);
      assert.match(audit.csv, /MODE_B_DP,B09V3KXJPB/);
    } finally {
      const exit = await srv.closeAndWait();
      assert.equal(exit.code, 0);
      assert.equal(exit.stderr, '');
      assert.equal(exit.remainingLines, 0);
    }
  });

  it('returns standard JSON-RPC errors over stdio without crashing the server', async () => {
    const srv = spawnMcpServer();

    try {
      // Malformed JSON -> -32700
      srv.send('{not valid json');
      const parseErr = await srv.nextResponse();
      assert.equal(parseErr.error.code, -32700);
      assert.equal(parseErr.id, null);

      // Invalid Request -> -32600
      srv.send({ jsonrpc: '1.0', id: 10, method: 'ping' });
      const invalidReq = await srv.nextResponse();
      assert.equal(invalidReq.error.code, -32600);
      assert.equal(invalidReq.id, 10);

      // Unknown method -> -32601
      srv.send({ jsonrpc: '2.0', id: 11, method: 'prompts/list' });
      const unknownMethod = await srv.nextResponse();
      assert.equal(unknownMethod.error.code, -32601);
      assert.equal(unknownMethod.id, 11);

      // Unknown tool -> -32601
      srv.send({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'nonexistent_tool', arguments: {} },
      });
      const unknownTool = await srv.nextResponse();
      assert.equal(unknownTool.error.code, -32601);
      assert.equal(unknownTool.id, 12);

      // Invalid params -> -32602
      srv.send({
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'normalize_meta_ad_record', arguments: {} },
      });
      const badParams = await srv.nextResponse();
      assert.equal(badParams.error.code, -32602);
      assert.equal(badParams.id, 13);

      // Server remains alive after errors
      srv.send({ jsonrpc: '2.0', id: 14, method: 'ping' });
      const aliveRes = await srv.nextResponse();
      assert.equal(aliveRes.id, 14);
      assert.deepEqual(aliveRes.result, {});
    } finally {
      const exit = await srv.closeAndWait();
      assert.equal(exit.code, 0);
      assert.equal(exit.stderr, '');
      assert.equal(exit.remainingLines, 0);
    }
  });
});
