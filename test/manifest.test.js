import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_PROTOCOL_VERSION, SERVER_INFO, handleJsonRpcRequest } from '../src/index.js';
import { startStdioServer } from '../src/server.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readText(relPath) {
  return readFileSync(join(ROOT, relPath), 'utf8');
}

function readJson(relPath) {
  return JSON.parse(readText(relPath));
}

function hasStandaloneAiBuzzword(text) {
  // Strip URLs (.ai TLDs) before checking standalone "AI" marketing tokens
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, ' ').replace(/\b[\w-]+\.ai\b/gi, ' ');
  return /\bAI\b/i.test(withoutUrls) || /人工智能/.test(withoutUrls);
}

describe('Public repository & 5-directory MCP manifest compliance', () => {
  it('validates package.json, server.json, glama.json, and smithery.yaml parity', () => {
    const pkg = readJson('package.json');
    const serverJson = readJson('server.json');
    const glamaJson = readJson('glama.json');
    const smitheryYaml = readText('smithery.yaml');

    assert.equal(pkg.name, 'adintel-dual-mcp');
    assert.equal(pkg.version, SERVER_INFO.version);
    assert.equal(pkg.license, 'MIT');
    assert.equal(pkg.type, 'module');
    assert.equal(pkg.engines?.node, '>=20.0.0');
    assert.equal(pkg.dependencies, undefined);
    assert.equal(pkg.devDependencies, undefined);
    assert.equal(pkg.mcpName, serverJson.name);
    assert.ok(existsSync(join(ROOT, pkg.bin['adintel-mcp'])));

    assert.equal(
      serverJson.$schema,
      'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    );
    assert.equal(serverJson.name, 'io.github.luxiaolei/adintel-dual-mcp');
    assert.equal(serverJson.version, pkg.version);
    assert.ok(serverJson.description.length > 20 && serverJson.description.length <= 100);
    assert.equal(serverJson.repository?.url, 'https://github.com/luxiaolei/adintel-dual-mcp');
    assert.equal(serverJson.packages?.[0]?.transport?.type, 'stdio');

    assert.equal(glamaJson.$schema, 'https://glama.ai/mcp/schemas/server.json');
    assert.ok(Array.isArray(glamaJson.maintainers) && glamaJson.maintainers.includes('luxiaolei'));

    assert.match(smitheryYaml, /startCommand:/);
    assert.match(smitheryYaml, /type:\s*stdio/);
    assert.match(smitheryYaml, /command:\s*'node'/);
    assert.match(smitheryYaml, /args:\s*\['\.\/server\.mjs'\]/);
    assert.match(smitheryYaml, /exampleConfig:\s*\{\}/);
  });

  it('enforces README top-5-line MIT vs $29 banner, valid JSON blocks, 0 em-dashes, and 0 AI buzzwords', () => {
    const readme = readText('README.md');
    const topFiveLines = readme.split('\n').slice(0, 5).join('\n');

    assert.match(topFiveLines, /MIT/);
    assert.match(topFiveLines, /\$0/);
    assert.match(topFiveLines, /\$29/);
    assert.match(topFiveLines, /AdScope/);
    assert.match(topFiveLines, /ASINPulse/);
    assert.match(readme, /mcp-name:\s*io\.github\.luxiaolei\/adintel-dual-mcp/);

    const jsonBlocks = [...readme.matchAll(/```json\s*([\s\S]*?)```/g)];
    assert.ok(jsonBlocks.length >= 3, 'Expected at least 3 JSON code blocks in README.md');
    for (const block of jsonBlocks) {
      assert.doesNotThrow(() => JSON.parse(block[1]));
    }

    const requiredDocs = [
      'README.md',
      'package.json',
      'server.json',
      'glama.json',
      'smithery.yaml',
      'RELEASE_v0.1.0.md',
    ];
    const optionalLocalDocs = ['DIRECTORY_SUBMISSION_PACK.md', 'PUBLISH_CHECKLIST.md'];

    for (const file of [...requiredDocs, ...optionalLocalDocs]) {
      const fullPath = join(ROOT, file);
      if (!existsSync(fullPath)) {
        assert.ok(optionalLocalDocs.includes(file), `Missing required file: ${file}`);
        continue;
      }
      const content = readFileSync(fullPath, 'utf8');
      assert.equal(
        /[\u2014\u2013]/.test(content),
        false,
        `Found forbidden em-dash or en-dash in ${file}`,
      );
      assert.equal(
        hasStandaloneAiBuzzword(content),
        false,
        `Found forbidden standalone AI buzzword in ${file}`,
      );
    }
  });

  it('guarantees zero outbound network or socket imports across server.mjs and src/', () => {
    const netImportRegex =
      /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:node:)?(?:http|https|http2|net|tls|dgram|dns)['"]/;
    const sourceFiles = [
      join(ROOT, 'server.mjs'),
      ...readdirSync(join(ROOT, 'src'))
        .filter((f) => f.endsWith('.js'))
        .map((f) => join(ROOT, 'src', f)),
    ];
    for (const filePath of sourceFiles) {
      const code = readFileSync(filePath, 'utf8');
      assert.equal(
        netImportRegex.test(code),
        false,
        `Unexpected network module import in ${filePath}`,
      );
      assert.equal(/\bfetch\s*\(/.test(code), false, `Unexpected fetch() call in ${filePath}`);
    }
  });
});
