import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMessage, filterModels, TOOLS } from '../src/mcp.js';
import worker from '../src/worker.js';

const NOW_S = Date.UTC(2026, 11, 15) / 1000;
const models = [
	{ id: 'anthropic/a', lab: 'anthropic', released: '2026-12-10', created: NOW_S - 5 * 86400, input_per_m: 8, output_per_m: 40, context: 1e6, tools: true, open_weight: false },
	{ id: 'deepseek/d', lab: 'deepseek', released: '2026-12-14', created: NOW_S - 86400, input_per_m: 0.1, output_per_m: 0.4, context: 1048576, tools: true, open_weight: true },
	{ id: 'qwen/q', lab: 'qwen', released: '2025-01-01', created: NOW_S - 400 * 86400, input_per_m: 0.01, output_per_m: 0.02, context: 32000, tools: false, open_weight: true },
];
const seen = [];
const env = {
	MODELS: { fetch: async (u) => { seen.push(String(u.url || u)); return String(u).endsWith('models.json') ? Response.json({ generated: '2026-12-15T00:00:00Z', models }) : new Response('# Current LLMs, for agents'); } },
	SINCE: { fetch: async (req) => { seen.push(req.url); return req.url.includes('nope') ? new Response('npm has no package "nope".', { status: 404 }) : new Response('# react since 2025-06-01 (npm)'); } },
};
const rpc = (method, params, id = 1) => handleMessage({ jsonrpc: '2.0', id, method, params }, env);

test('initialize echoes a known protocol version and advertises tools', async () => {
	const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
	assert.equal(r.result.protocolVersion, '2025-06-18');
	assert.ok(r.result.capabilities.tools);
	assert.match(r.result.instructions, /training data is out of date/);
	const old = await rpc('initialize', { protocolVersion: '2024-01-01' });
	assert.equal(old.result.protocolVersion, '2025-11-25');
});

test('notifications get no reply; unknown methods get -32601', async () => {
	assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, env), null);
	assert.equal((await rpc('nope/nope')).error.code, -32601);
});

test('tools/list returns the read-only tools with schemas', async () => {
	const r = await rpc('tools/list');
	assert.deepEqual(r.result.tools.map((t) => t.name), ['latest_models', 'check_model_id', 'package_changes_since']);
	for (const t of TOOLS) assert.equal(t.annotations.readOnlyHint, true);
});

test('latest_models: no args returns the markdown page, filters return a table', async () => {
	const plain = await rpc('tools/call', { name: 'latest_models', arguments: {} });
	assert.match(plain.result.content[0].text, /Current LLMs/);
	const r = await rpc('tools/call', { name: 'latest_models', arguments: { open_weight: true, needs_tools: true } });
	const t = r.result.content[0].text;
	assert.match(t, /`deepseek\/d`/);
	assert.ok(!t.includes('qwen/q') && !t.includes('anthropic/a'));
	assert.deepEqual(filterModels(models, { lab: 'Anthropic' }).map((m) => m.id), ['anthropic/a']);
	assert.deepEqual(filterModels(models, { released_within_days: 3 }, NOW_S * 1000).map((m) => m.id), ['deepseek/d']);
});

test('check_model_id passes the IDs to /models/check in one request', async () => {
	const r = await rpc('tools/call', { name: 'check_model_id', arguments: { model_ids: ['openai/gpt-4o', 'claude-3-opus'] } });
	assert.ok(!r.result.isError);
	assert.ok(seen.includes('https://devrel-models/check/openai%2Fgpt-4o%2Cclaude-3-opus'));
	assert.equal((await rpc('tools/call', { name: 'check_model_id', arguments: {} })).result.isError, true);
});

test('package_changes_since calls /since with Accept markdown and passes errors through', async () => {
	const r = await rpc('tools/call', { name: 'package_changes_since', arguments: { ecosystem: 'npm', package: '@scope/x', from: '2025-06' } });
	assert.match(r.result.content[0].text, /since/);
	assert.ok(seen.includes('https://devrel-since/npm/@scope/x?from=2025-06'));
	const bad = await rpc('tools/call', { name: 'package_changes_since', arguments: { ecosystem: 'npm', package: 'nope' } });
	assert.equal(bad.result.isError, true);
	const missing = await rpc('tools/call', { name: 'package_changes_since', arguments: {} });
	assert.equal(missing.result.isError, true);
});

test('HTTP: POST JSON-RPC, 202 for notifications, 405 for SSE GET, markdown GET', async () => {
	const post = (body) => worker.fetch(new Request('https://x/', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
	const r = await post({ jsonrpc: '2.0', id: 7, method: 'tools/list' });
	assert.equal(r.status, 200);
	assert.equal((await r.json()).id, 7);
	assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
	const sse = await worker.fetch(new Request('https://x/', { headers: { accept: 'text/event-stream' } }), env);
	assert.equal(sse.status, 405);
	const page = await worker.fetch(new Request('https://x/'), env);
	assert.match(await page.text(), /claude mcp add --transport http/);
	const bad = await worker.fetch(new Request('https://x/', { method: 'POST', body: '{' }), env);
	assert.equal(bad.status, 400);
});
