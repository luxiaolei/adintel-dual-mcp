import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOOL_DEFINITIONS,
  handleJsonRpcRequest,
  MCP_PROTOCOL_VERSION,
} from '../src/index.js';

describe('MCP JSON-RPC 2.0 read-only server', () => {
  it('handles initialize, ping, notifications, and tool listing', () => {
    const initRes = handleJsonRpcRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(initRes.result.protocolVersion, MCP_PROTOCOL_VERSION);
    assert.equal(initRes.result.serverInfo.name, 'adintel-dual-mcp');

    const notifRes = handleJsonRpcRequest({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(notifRes, null);

    const pingRes = handleJsonRpcRequest({ jsonrpc: '2.0', id: 2, method: 'ping' });
    assert.deepEqual(pingRes.result, {});

    const listRes = handleJsonRpcRequest({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    assert.equal(listRes.result.tools.length, 2);
    for (const tool of TOOL_DEFINITIONS) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.inputSchema.type, 'object');
    }
  });

  it('executes both tools via tools/call and returns structuredContent', () => {
    const metaRes = handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'normalize_meta_ad_record',
        arguments: {
          record: {
            adId: '999',
            pageName: 'TestBrand',
            headline: 'Fast Setup',
            landingUrl: 'https://shop.local/start?utm_medium=paid',
          },
        },
      },
    });
    assert.equal(metaRes.result.isError, false);
    assert.equal(metaRes.result.structuredContent.landingDomain, 'shop.local');
    assert.equal(metaRes.result.structuredContent.canonicalLandingUrl, 'https://shop.local/start');

    const amazonRes = handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'audit_amazon_asin_batch',
        arguments: {
          format: 'csv',
          records: [
            {
              asin: 'B01DFKC2SO',
              mode: 'A',
              searchRank: 1,
              title: 'Sample Product',
              price: 19.99,
            },
          ],
        },
      },
    });
    assert.equal(amazonRes.result.isError, false);
    assert.equal(amazonRes.result.structuredContent.summary.modeACount, 1);
    assert.match(amazonRes.result.structuredContent.csv, /MODE_A_SEARCH,B01DFKC2SO/);
  });

  it('returns JSON-RPC -32601 for unknown method and -32602 for invalid params', () => {
    const unknown = handleJsonRpcRequest({ jsonrpc: '2.0', id: 20, method: 'resources/list' });
    assert.equal(unknown.error.code, -32601);

    const badParams = handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: { name: 'audit_amazon_asin_batch', arguments: {} },
    });
    assert.equal(badParams.error.code, -32602);
  });
});
