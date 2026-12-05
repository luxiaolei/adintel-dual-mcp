#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { handleJsonRpcRequest } from './src/mcp.js';

export { handleJsonRpcRequest };

/**
 * Start a newline-delimited JSON-RPC 2.0 MCP server over stdio streams.
 * All protocol responses are written as single-line JSON to `output`.
 *
 * @param {NodeJS.ReadableStream} [input=process.stdin]
 * @param {NodeJS.WritableStream} [output=process.stdout]
 * @returns {import('node:readline').Interface}
 */
export function startStdioServer(input = process.stdin, output = process.stdout) {
  const rl = createInterface({
    input,
    crlfDelay: Infinity,
    terminal: false,
  });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const parseErr = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON.' },
      };
      output.write(`${JSON.stringify(parseErr)}\n`);
      return;
    }

    const response = handleJsonRpcRequest(parsed);
    if (response !== null) {
      output.write(`${JSON.stringify(response)}\n`);
    }
  });

  return rl;
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  const rl = startStdioServer(process.stdin, process.stdout);
  const shutdown = () => {
    rl.close();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
