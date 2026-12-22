// A stateless MCP server (Streamable HTTP transport, JSON responses only) for
// the DevRelBot tools. Pure request handling; the Worker supplies `env`
// with MODELS and SINCE service bindings (or test doubles).

export const URL_MCP = 'https://ai.rhyslindmark.com/auto-devrel/mcp';
export const SERVER = { name: 'rhyslindmark-devrel', title: 'DevRelBot tools for agents', version: '0.2.0' };
const KNOWN_VERSIONS = ['2025-03-26', '2025-06-18', '2025-11-25'];
const LATEST = '2025-11-25';

export const INSTRUCTIONS = 'Your training data is out of date. Call latest_models before choosing or writing an LLM model ID. Call check_model_id when you see or remember a specific model ID and need to know whether it is out of date. Call package_changes_since before writing code against a library you last saw in training, with `from` set to your training cutoff.';

export const TOOLS = [
	{
		name: 'latest_models',
		title: 'Current LLM model IDs and prices',
		description: "Today's LLM model IDs (OpenRouter IDs, lab/model), release dates, prices per million tokens and context sizes, refreshed hourly. Use before choosing or writing any model ID: the IDs in your training data are months old. With no arguments, returns the newest models from each major lab, the last 30 days of releases, and the cheapest models suited to agent work.",
		inputSchema: {
			type: 'object',
			properties: {
				lab: { type: 'string', description: 'Only this lab, e.g. "anthropic", "openai", "google", "deepseek", "qwen".' },
				released_within_days: { type: 'integer', minimum: 1, description: 'Only models released in the last N days.' },
				max_input_price_per_m: { type: 'number', minimum: 0, description: 'Only models at or under this input price (USD per million tokens).' },
				needs_tools: { type: 'boolean', description: 'Only models that support tool calling.' },
				open_weight: { type: 'boolean', description: 'Only open-weight models.' },
				limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max rows (default 25).' },
			},
			additionalProperties: false,
		},
		annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
	},
	{
		name: 'check_model_id',
		title: 'Is this model ID still current?',
		description: "For one or more LLM model IDs you remember or found in code: whether each is still in OpenRouter's live list, whether it has an expiration date, and which newer models share its family name, with prices. Accepts any spelling (claude-3-5-sonnet-20241022, openai/gpt-4o, Bedrock and Vertex IDs). Matching is by name, not a statement from the lab.",
		inputSchema: {
			type: 'object',
			properties: {
				model_ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'Model IDs to check, e.g. ["gpt-4o", "claude-3-5-sonnet-20241022"].' },
			},
			required: ['model_ids'],
			additionalProperties: false,
		},
		annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
	},
	{
		name: 'package_changes_since',
		title: 'What changed in a package since a date',
		description: 'For an npm or PyPI package (or a GitHub repo): the version your training data probably knew, the latest stable version, new major versions and 0.x minor bumps (possible breaking changes), and recent GitHub release notes, all since `from`. Use before writing code against a library you last saw in training.',
		inputSchema: {
			type: 'object',
			properties: {
				ecosystem: { type: 'string', enum: ['npm', 'pypi', 'github'], description: 'Registry. Use "github" with owner/repo.' },
				package: { type: 'string', description: 'Package name (scoped npm names work, e.g. "@anthropic-ai/sdk"), or owner/repo for github.' },
				from: { type: 'string', description: 'YYYY-MM or YYYY-MM-DD, ideally your training cutoff. Default: one year ago.' },
			},
			required: ['ecosystem', 'package'],
			additionalProperties: false,
		},
		annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
	},
];

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

const usd = (v) => (v == null ? '?' : `$${v < 0.1 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : v.toFixed(0)}`);
const ctx = (n) => (!n ? '?' : n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : `${Math.round(n / 1000)}k`);

export function filterModels(models, args = {}, now = Date.now()) {
	const limit = Math.min(Math.max(args.limit || 25, 1), 100);
	return models
		.filter((m) => !args.lab || m.lab === String(args.lab).toLowerCase())
		.filter((m) => !args.released_within_days || now / 1000 - m.created <= args.released_within_days * 86400)
		.filter((m) => args.max_input_price_per_m == null || (m.input_per_m != null && m.input_per_m <= args.max_input_price_per_m))
		.filter((m) => !args.needs_tools || m.tools)
		.filter((m) => !args.open_weight || m.open_weight)
		.slice(0, limit);
}

export function modelsTable(rows, generated) {
	if (!rows.length) return 'No models match those filters.';
	return [
		`Model IDs as of ${generated} (OpenRouter IDs; with a lab's own API, drop the "lab/" prefix and check its docs).`,
		'',
		'| Model ID | Released | $/M in | $/M out | Context | Notes |',
		'|---|---|---|---|---|---|',
		...rows.map((m) => `| \`${m.id}\` | ${m.released} | ${usd(m.input_per_m)} | ${usd(m.output_per_m)} | ${ctx(m.context)} | ${[m.open_weight && 'open weights', m.reasoning && 'reasoning', m.tools && 'tools'].filter(Boolean).join(', ')} |`),
	].join('\n');
}

async function callTool(name, args, env) {
	if (name === 'latest_models') {
		const filtered = args && Object.keys(args).some((k) => args[k] !== undefined && args[k] !== null && k !== 'limit');
		if (!filtered) {
			const res = await env.MODELS.fetch('https://devrel-models/index.md');
			return res.ok ? text(await res.text()) : text(`Model list unavailable (${res.status}).`, true);
		}
		const res = await env.MODELS.fetch('https://devrel-models/models.json');
		if (!res.ok) return text(`Model list unavailable (${res.status}).`, true);
		const d = await res.json();
		return text(modelsTable(filterModels(d.models || [], args), d.generated));
	}
	if (name === 'check_model_id') {
		const ids = [].concat(args?.model_ids ?? []).map((s) => String(s).trim()).filter(Boolean);
		if (!ids.length) return text('Give model_ids, e.g. ["gpt-4o"].', true);
		const res = await env.MODELS.fetch(`https://devrel-models/check/${encodeURIComponent(ids.join(','))}`);
		return text(await res.text(), !res.ok);
	}
	if (name === 'package_changes_since') {
		const eco = args?.ecosystem;
		const pkg = String(args?.package || '').trim();
		if (!['npm', 'pypi', 'github'].includes(eco) || !pkg) return text('Give ecosystem ("npm", "pypi" or "github") and package.', true);
		const q = args.from ? `?from=${encodeURIComponent(args.from)}` : '';
		const res = await env.SINCE.fetch(new Request(`https://devrel-since/${eco}/${pkg}${q}`, { headers: { Accept: 'text/markdown' } }));
		return text(await res.text(), !res.ok);
	}
	return null;
}

// Handle one JSON-RPC message. Returns a response object, or null for notifications.
export async function handleMessage(msg, env) {
	if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request');
	const isNotification = msg.id === undefined || msg.id === null;
	if (isNotification) return null;
	const { id, method, params = {} } = msg;
	switch (method) {
		case 'initialize': {
			const asked = params.protocolVersion;
			const protocolVersion = KNOWN_VERSIONS.includes(asked) || (/^\d{4}-\d{2}-\d{2}$/.test(asked || '') && asked > LATEST) ? asked : LATEST;
			return ok(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
		}
		case 'ping':
			return ok(id, {});
		case 'tools/list':
			return ok(id, { tools: TOOLS });
		case 'tools/call': {
			try {
				const result = await callTool(params.name, params.arguments || {}, env);
				return result ? ok(id, result) : fail(id, -32602, `Unknown tool: ${params.name}`);
			} catch (err) {
				return ok(id, text(`Tool failed: ${err.message}`, true));
			}
		}
		case 'resources/list':
			return ok(id, { resources: [] });
		case 'prompts/list':
			return ok(id, { prompts: [] });
		default:
			return fail(id, -32601, `Method not found: ${method}`);
	}
}

export function indexMarkdown() {
	return [
		'# DevRelBot MCP server',
		'',
		'Source: https://github.com/Rhys-Lindmark/devrel-mcp · Data: https://github.com/Rhys-Lindmark/devrel-mcp#data · Skills: https://github.com/devrelbot/skills',
		'',
		`A free, no-auth remote MCP server at ${URL_MCP} (Streamable HTTP). It gives coding agents three read-only tools for the gap between their training data and today:`,
		'',
		...TOOLS.map((t) => `- **${t.name}**: ${t.description.split('. ')[0]}.`),
		'',
		'## Add it',
		'',
		'Claude Code:',
		'',
		'```',
		`claude mcp add --transport http rhys-devrel ${URL_MCP}`,
		'```',
		'',
		'Cursor, Windsurf or any client with an `mcpServers` JSON config:',
		'',
		'```json',
		JSON.stringify({ mcpServers: { 'rhys-devrel': { url: URL_MCP } } }, null, 2),
		'```',
		'',
		'Codex (`~/.codex/config.toml`):',
		'',
		'```toml',
		'[mcp_servers.rhys-devrel]',
		`url = "${URL_MCP}"`,
		'```',
		'',
		'No MCP? The same data is plain markdown: https://ai.rhyslindmark.com/auto-devrel/models.md and https://ai.rhyslindmark.com/auto-devrel/since.md',
		'',
		'Source: https://github.com/Rhys-Lindmark/devrel-mcp. Part of DevRelBot (formerly Auto DevRel): https://ai.rhyslindmark.com/devrel-bot',
		'',
	].join('\n');
}
