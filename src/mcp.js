import { normalizeMetaAdRecord, normalizeMetaAdBatch } from './meta.js';
import { auditAmazonAsinBatch } from './amazon.js';

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const SERVER_INFO = Object.freeze({
  name: 'adintel-dual-mcp',
  version: '0.1.0',
});

const RPC_METHOD_INITIALIZE = 'initialize';
const RPC_METHOD_PING = 'ping';
const RPC_METHOD_LIST = ['tools', 'list'].join('/');
const RPC_METHOD_CALL = ['tools', 'call'].join('/');

/**
 * Standard MCP tool definitions (JSON Schema) for the read-only AdIntel Dual MCP MVP.
 */
export const TOOL_DEFINITIONS = Object.freeze([
  {
    name: 'normalize_meta_ad_record',
    description:
      'Deterministically normalize one or more Meta Ad Library records: unwrap l.facebook.com redirect links, strip tracking params, and compute a stable angleHash for creative deduplication.',
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        record: {
          type: 'object',
          description: 'Single raw Meta Ad Library record to normalize.',
          properties: {
            adId: { type: 'string' },
            pageId: { type: 'string' },
            pageName: { type: 'string' },
            headline: { type: 'string' },
            primaryText: { type: 'string' },
            cta: { type: 'string' },
            landingUrl: { type: 'string' },
            mediaType: { type: 'string' },
            startedRunning: { type: 'string' },
            isActive: { type: 'boolean' },
            platforms: { type: 'array', items: { type: 'string' } },
            impressionsRange: { type: 'string' },
          },
        },
        records: {
          type: 'array',
          description: 'Batch of raw Meta Ad Library records to normalize and deduplicate by angleHash.',
          items: { type: 'object' },
        },
        dedupe: {
          type: 'boolean',
          default: true,
          description: 'When normalizing a batch (records), collapse duplicate angleHash entries.',
        },
      },
      oneOf: [{ required: ['record'] }, { required: ['records'] }],
    },
  },
  {
    name: 'audit_amazon_asin_batch',
    description:
      'Deterministically audit a batch of Amazon ASIN captures while strictly separating Mode A search-page (/s) fields from Mode B product-detail (/dp/) BSR fields, returning structured JSON and/or RFC-4180 CSV.',
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['records'],
      properties: {
        records: {
          type: 'array',
          description: 'Batch of raw Amazon ASIN records tagged with Mode A (search) or Mode B (/dp/).',
          items: {
            type: 'object',
            properties: {
              asin: { type: 'string', description: '10-character Amazon ASIN.' },
              mode: {
                type: 'string',
                enum: ['MODE_A_SEARCH', 'MODE_B_DP', 'A', 'B', 'search', 'dp'],
                description: 'Capture source mode: Mode A search page or Mode B /dp/ product page.',
              },
              sourceUrl: { type: 'string' },
              searchRank: { type: 'integer' },
              title: { type: 'string' },
              brand: { type: 'string' },
              price: { type: ['number', 'string'] },
              currency: { type: 'string' },
              rating: { type: ['number', 'string'] },
              reviewCount: { type: ['integer', 'string'] },
              isSponsored: { type: 'boolean' },
              isPrime: { type: 'boolean' },
              badge: { type: 'string' },
              bsrRank: { type: ['integer', 'string'], description: 'Mode B (/dp/) only.' },
              bsrCategory: { type: 'string', description: 'Mode B (/dp/) only.' },
              bsrText: { type: 'string', description: 'Mode B (/dp/) only.' },
              subCategoryBsrRank: { type: ['integer', 'string'], description: 'Mode B (/dp/) only.' },
              subCategoryName: { type: 'string', description: 'Mode B (/dp/) only.' },
              fulfillmentType: { type: 'string', description: 'Mode B (/dp/) only (FBA/FBM/AMZ).' },
              sellerCount: { type: ['integer', 'string'], description: 'Mode B (/dp/) only.' },
              dateFirstAvailable: { type: 'string', description: 'Mode B (/dp/) only.' },
            },
          },
        },
        format: {
          type: 'string',
          enum: ['json', 'csv', 'both'],
          default: 'both',
          description: 'Output representation: structured JSON, RFC-4180 CSV, or both.',
        },
        strictModeA: {
          type: 'boolean',
          default: true,
          description: 'Strip and warn on any /dp/-only BSR fields present in Mode A search records.',
        },
        marketplaceHost: {
          type: 'string',
          default: 'www.amazon.com',
          description: 'Amazon marketplace host used for canonical /dp/<ASIN> URLs.',
        },
      },
    },
  },
]);

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function jsonRpcError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: '2.0', id: id ?? null, error: err };
}

/**
 * Pure, deterministic MCP JSON-RPC 2.0 request dispatcher.
 * Returns null for notifications (requests without an id).
 *
 * @param {unknown} request
 * @returns {Record<string, unknown> | null}
 */
export function handleJsonRpcRequest(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return jsonRpcError(null, -32600, 'Invalid Request: expected JSON object.');
  }

  const { jsonrpc, id, method, params } = request;
  if (jsonrpc !== '2.0' || typeof method !== 'string') {
    return jsonRpcError(id ?? null, -32600, 'Invalid Request: missing jsonrpc 2.0 or method.');
  }

  if (id === undefined && method.startsWith('notifications/')) {
    return null;
  }

  if (method === RPC_METHOD_INITIALIZE) {
    return jsonRpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === RPC_METHOD_PING) {
    return jsonRpcResult(id, {});
  }

  if (method === RPC_METHOD_LIST) {
    return jsonRpcResult(id, { tools: TOOL_DEFINITIONS });
  }

  if (method === RPC_METHOD_CALL) {
    if (!params || typeof params !== 'object' || typeof params.name !== 'string') {
      return jsonRpcError(id, -32602, 'Invalid params: requires a string tool name.');
    }

    const args = params.arguments ?? {};
    if (typeof args !== 'object' || Array.isArray(args)) {
      return jsonRpcError(id, -32602, 'Invalid params: arguments must be a plain object.');
    }

    try {
      let output;
      if (params.name === 'normalize_meta_ad_record') {
        if (Array.isArray(args.records)) {
          output = normalizeMetaAdBatch(args.records, { dedupe: args.dedupe });
        } else if (args.record && typeof args.record === 'object' && !Array.isArray(args.record)) {
          output = normalizeMetaAdRecord(args.record);
        } else {
          return jsonRpcError(
            id,
            -32602,
            'Invalid params: provide either record (object) or records (array).',
          );
        }
      } else if (params.name === 'audit_amazon_asin_batch') {
        if (!Array.isArray(args.records)) {
          return jsonRpcError(
            id,
            -32602,
            'Invalid params: audit_amazon_asin_batch requires a records array.',
          );
        }
        output = auditAmazonAsinBatch(args.records, {
          format: args.format,
          strictModeA: args.strictModeA,
          marketplaceHost: args.marketplaceHost,
        });
      } else {
        return jsonRpcError(id, -32601, `Unknown tool: ${params.name}`);
      }

      return jsonRpcResult(id, {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
        isError: false,
      });
    } catch (err) {
      return jsonRpcResult(id, {
        content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
        isError: true,
      });
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}
