# devrel-mcp

**`https://ai.rhyslindmark.com/auto-devrel/mcp`** is a free, no-auth remote MCP server (Streamable HTTP) with two read-only tools for the gap between an agent's training data and today:

- **latest_models**: today's LLM model IDs, prices, release dates and context sizes, from [/models](https://ai.rhyslindmark.com/auto-devrel/models). It can filter by lab, recency, price, tool support and open weights.
- **package_changes_since**: what changed in an npm or PyPI package (or a GitHub repo) since a date: new majors, 0.x minor bumps and release notes. It comes from [/since](https://ai.rhyslindmark.com/auto-devrel/since).

## Add it

```sh
claude mcp add --transport http rhys-devrel https://ai.rhyslindmark.com/auto-devrel/mcp
```

Cursor and other `mcpServers` configs:

```json
{ "mcpServers": { "rhys-devrel": { "url": "https://ai.rhyslindmark.com/auto-devrel/mcp" } } }
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.rhys-devrel]
url = "https://ai.rhyslindmark.com/auto-devrel/mcp"
```

## How it works

The server is stateless: JSON responses only, with no sessions and no server-initiated stream (a GET with `Accept: text/event-stream` gets a 405, as the spec allows). It calls the `devrel-models` and `devrel-since` Workers through Cloudflare service bindings. It's one experiment in [Auto DevRel](https://ai.rhyslindmark.com/auto-devrel).

```sh
npm test        # node --test, no dependencies
npm run deploy  # wrangler deploy → devrel-mcp.rhyslindmark.workers.dev
```
