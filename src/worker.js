// ai.rhyslindmark.com/auto-devrel/mcp : a stateless remote MCP server (Streamable HTTP,
// JSON responses, no sessions, no auth). Mounted by rhyslindmark-website's
// middleware, which strips the /auto-devrel/mcp prefix, so the endpoint is "/" here.
import { handleMessage, indexMarkdown } from './mcp.js';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
	'Access-Control-Expose-Headers': 'Mcp-Session-Id',
};

const prefersHtml = (accept = '') => {
	const h = accept.search(/text\/html/i);
	const md = accept.search(/text\/(?:x-)?markdown/i);
	return h >= 0 && (md < 0 || h < md);
};

function htmlPage(md) {
	const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Auto DevRel MCP server</title>
<link rel="alternate" type="text/markdown" href="https://ai.rhyslindmark.com/auto-devrel/mcp.md">
<style>body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1a1a1a}main{max-width:44rem;margin:0 auto;padding:3rem 1.25rem}pre{background:#f5f5f5;padding:1rem;white-space:pre-wrap;font:.9rem ui-monospace,Menlo,monospace}</style></head>
<body><main><p style="color:#6b6b6b;font-size:.85rem;margin:0 0 1rem"><a href="https://github.com/Rhys-Lindmark/devrel-mcp" style="color:inherit">Source</a> · <a href="https://github.com/Rhys-Lindmark/devrel-mcp#data" style="color:inherit">Data</a> · <a href="https://github.com/devrelbot/skills" style="color:inherit">Skills</a></p><pre style="background:none;padding:0;font:inherit;white-space:pre-wrap">${esc(md)}</pre></main></body></html>`;
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const path = url.pathname.replace(/\/+$/, '') || '/';
		const accept = request.headers.get('accept') || '';

		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

		if (path === '/index.md' || path === '/llms.txt') {
			return new Response(indexMarkdown(), { headers: { ...CORS, 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
		}

		if (path !== '/') return new Response('Not found. The MCP endpoint is https://ai.rhyslindmark.com/auto-devrel/mcp', { status: 404, headers: CORS });

		if (request.method === 'GET' || request.method === 'HEAD') {
			// No server-initiated stream: the spec allows 405 for an SSE GET.
			if (/text\/event-stream/i.test(accept)) return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } });
			const md = indexMarkdown();
			return prefersHtml(accept)
				? new Response(htmlPage(md), { headers: { ...CORS, 'Content-Type': 'text/html; charset=utf-8' } })
				: new Response(md, { headers: { ...CORS, 'Content-Type': 'text/markdown; charset=utf-8' } });
		}

		if (request.method === 'DELETE') return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } });
		if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...CORS, Allow: 'GET, POST, OPTIONS' } });

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400, headers: CORS });
		}
		const messages = Array.isArray(body) ? body : [body];
		const replies = (await Promise.all(messages.map((m) => handleMessage(m, env)))).filter(Boolean);
		if (!replies.length) return new Response(null, { status: 202, headers: CORS });
		return Response.json(Array.isArray(body) ? replies : replies[0], { headers: CORS });
	},
};
