// MCP bridge test (058) — spawns umarker-mcp.mjs against a mock /api/v1/mcp and drives the
// newline-delimited JSON-RPC transport end to end. Run: node mcp/test/mcp.test.cjs
const assert = require('node:assert');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const seen = [];   // every request the bridge made: method, writes header, JSON-RPC method + tool
const DEFS = require('../tools.json');
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const msg = body ? JSON.parse(body) : {};
    seen.push({ path: `${req.method} ${req.url}`, writes: req.headers['x-umarker-mcp-writes'] || null, rpc: msg.method, tool: msg.params?.name });
    if (req.headers.authorization !== 'Bearer um_live_testkey') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'bad key' }));
    }
    if (req.headers['x-plan'] === 'starter') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'needs api_access' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const writes = req.headers['x-umarker-mcp-writes'] === '1';
    if (msg.method === 'tools/list') {
      // The real server filters by plan and writes; the mock drops one read tool to prove the bridge relays it.
      const tools = (writes ? [...DEFS.read, ...DEFS.write] : DEFS.read).filter((t) => t.name !== 'list_members');
      return res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools } }));
    }
    if (msg.method === 'tools/call' && msg.params.name === 'nope') {
      return res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool: nope' } }));
    }
    return res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `ran ${msg.params.name} ${JSON.stringify(msg.params.arguments)}` }], isError: false } }));
  });
});

// One MCP server process on the mock, with extra env / argv; rpc() drives it.
function start(port, env = {}, args = []) {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'umarker-mcp.mjs'), ...args], {
    env: { ...process.env, UMARKER_MCP_ALLOW_WRITES: '',
      UMARKER_URL: `http://127.0.0.1:${port}`, UMARKER_API_KEY: 'um_live_testkey', ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let buf = '';
  server.stdout.on('data', (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  const rpc = (id, method, params) => new Promise((resolve) => {
    pending.set(id, resolve);
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  return { server, rpc };
}
const toolNames = async (rpc) => (await rpc(900, 'tools/list', {})).result.tools.map((t) => t.name).sort();

mock.listen(0, async () => {
  const port = mock.address().port;
  let n = 0;

  // Read-only by default: the bridge lists what the SERVER returns (plan + scope), never sends the writes header,
  // and refuses a write tool locally without a request.
  {
    const { server, rpc } = start(port);
    const names = await toolNames(rpc);
    assert.deepStrictEqual(names, DEFS.read.map((t) => t.name).filter((x) => x !== 'list_members').sort(), 'tools/list is not the server\'s list'); n++;
    const before = seen.length;
    const w = await rpc(2, 'tools/call', { name: 'set_report_priority', arguments: { id: 7, priority: 'high' } });
    assert.ok(w.result.isError && /write tools are off/.test(w.result.content[0].text), 'a read-only bridge ran a write tool'); n++;
    assert.strictEqual(seen.length, before, 'a refused write still made a request'); n++;
    const r = await rpc(3, 'tools/call', { name: 'list_reports', arguments: { project_id: 1, status: ['new'] } });
    assert.ok(!r.result.isError && /ran list_reports \{"project_id":1,"status":\["new"\]\}/.test(r.result.content[0].text), 'arguments not forwarded'); n++;
    assert.ok(seen.every((x) => x.path === 'POST /api/v1/mcp' && x.writes === null), 'read-only bridge sent the writes header or hit another path'); n++;
    const u = await rpc(4, 'tools/call', { name: 'nope', arguments: {} });
    assert.ok(u.result.isError && /Unknown tool/.test(u.result.content[0].text), 'a server JSON-RPC error was not surfaced as a tool error'); n++;
    server.kill();
  }

  // No key: inspection mode — every tool listed (directories rate the full set), every call refused offline.
  {
    const before = seen.length;
    const { server, rpc } = start(port, { UMARKER_API_KEY: '' });
    assert.strictEqual((await rpc(5, 'tools/list', {})).result.tools.length, DEFS.read.length + DEFS.write.length, 'inspection list is not the full toolset'); n++;
    const c = await rpc(6, 'tools/call', { name: 'list_projects', arguments: {} });
    assert.ok(c.result.isError && /No API key configured/.test(c.result.content[0].text)); n++;
    assert.strictEqual(seen.length, before, 'inspection mode made a request'); n++;
    server.kill();
  }

  // --allow-writes sends the opt-in header and lists what the server allows with it.
  {
    const { server, rpc } = start(port, {}, ['--allow-writes']);
    assert.ok((await toolNames(rpc)).includes('create_report'), '--allow-writes did not list the write tools'); n++;
    await rpc(7, 'tools/call', { name: 'assign_report', arguments: { id: 7, assignee_id: null } });
    assert.strictEqual(seen.at(-1).writes, '1', 'write mode did not send the opt-in header'); n++;
    assert.strictEqual(seen.at(-1).tool, 'assign_report'); n++;
    server.kill();
  }

  // Write mode (env), the rest of the smoke test.
  const { server, rpc } = start(port, { UMARKER_MCP_ALLOW_WRITES: '1' });

  const init = await rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.strictEqual(init.result.serverInfo.name, 'umarker'); n++;

  // The package is what npm and the MCP registry will be handed. Three files state a version and two
  // state the registry name; the registry rejects a publish where they disagree, and a client that shows
  // "umarker 1.1.0" for package 0.1.0 is a bug report waiting to be filed. Held together here.
  {
    const fs = require('node:fs');
    const dir = path.join(__dirname, '..');
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const reg = JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8'));
    const src = fs.readFileSync(path.join(dir, 'umarker-mcp.mjs'), 'utf8');
    assert.strictEqual(init.result.serverInfo.version, pkg.version, 'serverInfo.version is not package.json version'); n++;
    assert.strictEqual(reg.version, pkg.version, 'server.json version is not package.json version'); n++;
    assert.strictEqual(pkg.type, 'module'); n++;
    assert.deepStrictEqual(pkg.dependencies || {}, {}, 'the server is zero-dependency; package.json must not add one'); n++;

    // bin → a file that exists, is shipped, starts with a shebang and is executable (npx runs it directly).
    const bin = pkg.bin['umarker-mcp'];
    assert.ok(pkg.files.includes(bin), 'the bin file is not in package.json files'); n++;
    assert.ok(src.startsWith('#!/usr/bin/env node\n'), 'umarker-mcp.mjs lost its shebang'); n++;
    if (process.platform !== 'win32') {
      assert.ok(fs.statSync(path.join(dir, bin)).mode & 0o111, 'umarker-mcp.mjs is not executable'); n++;
    }
    for (const f of [...pkg.files, 'README.md', 'LICENSE', 'tools.json']) assert.ok(fs.existsSync(path.join(dir, f)), `${f} is missing`);
    n++;

    // The registry entry: the shape the official registry validates (name pattern, description ≤ 100,
    // npm from registry.npmjs.org, stdio), and its ownership check — package.json mcpName === server.json name.
    assert.match(reg.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/); n++;
    assert.strictEqual(pkg.mcpName, reg.name, 'package.json mcpName must equal server.json name (registry ownership check)'); n++;
    assert.ok(reg.description.length >= 1 && reg.description.length <= 100, `server.json description is ${reg.description.length} chars (max 100)`); n++;
    assert.match(reg.$schema, /^https:\/\/static\.modelcontextprotocol\.io\/schemas\/\d{4}-\d{2}-\d{2}\/server\.schema\.json$/); n++;
    assert.strictEqual(reg.packages.length, 1); n++;
    const p = reg.packages[0];
    assert.deepStrictEqual([p.registryType, p.registryBaseUrl, p.identifier, p.version, p.transport.type],
      ['npm', 'https://registry.npmjs.org', pkg.name, pkg.version, 'stdio'], 'server.json package does not describe this npm package'); n++;

    // Every environment variable the registry entry and the README offer is one the code reads, and the
    // other way round — a documented setting that does nothing is worse than a missing one.
    // UMARKER_URL is the one exception: it defaults to the uMarker API and exists only for our own testing
    // against a local API, so the listings and the README do not offer it to customers.
    const INTERNAL = ['UMARKER_URL'];
    const read = [...new Set([...src.matchAll(/process\.env\.(UMARKER_[A-Z_]+)/g)].map((x) => x[1]))].filter((v) => !INTERNAL.includes(v)).sort();
    assert.deepStrictEqual(p.environmentVariables.map((v) => v.name).sort(), read, 'server.json env vars are not the ones umarker-mcp.mjs reads'); n++;
    const key = p.environmentVariables.find((v) => v.name === 'UMARKER_API_KEY');
    assert.ok(key.isSecret && key.isRequired, 'the API key must be marked required and secret'); n++;
    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
    for (const v of read) assert.ok(readme.includes(v), `README does not document ${v}`);
    n++;
    // …and every tool the README names is a tool the server registers in write mode, and vice versa.
    const inReadme = [...new Set([...readme.matchAll(/^\| `([a-z_]+)` \| (?:read|write) \|/gm)].map((x) => x[1]))].sort();
    assert.deepStrictEqual(inReadme, [...DEFS.read, ...DEFS.write].map((t) => t.name).sort(), 'the README tool table is not the tool list'); n++;
  }
  assert.ok(init.result.capabilities.tools); n++;

  server.kill();

  // SC-13a: plain http to a non-local host would send the key in cleartext — refused before any request.
  const plain = spawn(process.execPath, [path.join(__dirname, '..', 'umarker-mcp.mjs')], {
    env: { ...process.env, UMARKER_URL: 'http://api.example.invalid', UMARKER_API_KEY: 'um_live_testkey' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const plainReply = await new Promise((resolve) => {
    let b = '';
    plain.stdout.on('data', (c) => { b += c; if (b.includes('\n')) resolve(JSON.parse(b.split('\n')[0])); });
    plain.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_projects', arguments: {} } }) + '\n');
  });
  assert.ok(plainReply.result.isError && /must use https/.test(plainReply.result.content[0].text), 'plain http to a remote host was not refused'); n++;
  plain.kill();
  mock.close();
  console.log(`mcp.test.cjs: ${n} assertions passed`);
});
