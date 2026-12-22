# devrel-mcp

**`https://ai.rhyslindmark.com/auto-devrel/mcp`** is a free, no-auth remote MCP server (Streamable HTTP) with three read-only tools for the gap between an agent's training data and today:

- **latest_models**: today's LLM model IDs, prices, release dates and context sizes, from [/models](https://ai.rhyslindmark.com/auto-devrel/models). It can filter by lab, recency, price, tool support and open weights.
- **check_model_id**: whether model IDs you remember are still listed, when they expire, and which newer models share their family name, from [/models/check](https://ai.rhyslindmark.com/auto-devrel/models/check).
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

## Data

The server stores nothing. `latest_models` reads https://ai.rhyslindmark.com/auto-devrel/models/models.json (OpenRouter's public model list, refreshed hourly; see [devrel-models](https://github.com/Rhys-Lindmark/devrel-models)). `package_changes_since` reads the npm and PyPI registries and GitHub release feeds through [devrel-since](https://github.com/Rhys-Lindmark/devrel-since#data).

## How it works

The server is stateless: JSON responses only, with no sessions and no server-initiated stream (a GET with `Accept: text/event-stream` gets a 405, as the spec allows). It calls the `devrel-models` and `devrel-since` Workers through Cloudflare service bindings. It's one experiment in [DevRelBot](https://ai.rhyslindmark.com/devrel-bot) (formerly Auto DevRel).

```sh
npm test        # node --test, no dependencies
npm run deploy  # wrangler deploy → devrel-mcp.rhyslindmark.workers.dev
```
