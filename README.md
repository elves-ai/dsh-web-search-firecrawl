# dsh-web-search-firecrawl

English | [中文](README.zh.md)

A [Firecrawl](https://firecrawl.dev)-backed search provider for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) web capability seam (`ctx.web`): it makes the built-in `web_search` tool run on Firecrawl's search API instead of the shipped DeepSeek route.

The plugin is a Cordis function plugin that registers a `WebSearchProvider` (`id: firecrawl`) into the seam — it does not own `ctx.web` and does not register a model-facing tool (the tool schema stays with `@deepseek-ai/dsh-tool-web`). It calls Firecrawl's `POST /v2/search` endpoint and maps web results from `data.web[]` into the seam's normalized `WebSearchResult`.

The API key is configured in **Plugins → Firecrawl plugin details**, not a separate Settings navigation entry. The form follows Harness semantic colors in both light and dark themes; `$FIRECRAWL_API_KEY` remains available as a compatibility fallback.

## Requirements

- Plugin `1.2.1` targets DSH `^0.3.0-rc.1`. Requires Node.js `^24.22.3 || >=26.13.1`, Cordis `4.2.x` and host-provided React 19. Development uses `rc.4`; keep DSH packages aligned within a profile.
- Version `1.2.1` switches to Firecrawl Search v2. Keep your API key and base URL unchanged. Self-hosted servers and proxies must support `POST /v2/search`.
- Upgrade DSH first. Keep the `web-search-firecrawl` row, settings and key from `1.1.0`. For DSH `0.2.1-rc.5`, stay on plugin `1.1.0` and see the [older guide](docs/upgrading-0.2.md).
- A Firecrawl API key. Get one at [firecrawl.dev](https://firecrawl.dev).

## Install

**Choose npm in the DSH plugin manager** and enter `@elves-ai/dsh-web-search-firecrawl@latest`, not a GitHub repository URL. Alternatively, download `elves-ai-dsh-web-search-firecrawl-<version>.tgz` and `SHA256SUMS` from [Releases](https://github.com/elves-ai/dsh-web-search-firecrawl/releases/latest) and run `sha256sum -c SHA256SUMS` to verify the installer.

If activation fails with `Cannot find module .../lib/index.js`, check the install source. Neither `github:elves-ai/dsh-web-search-firecrawl` nor the GitHub Source code archives include compiled entrypoints. Remove the source bundle in the plugin manager and reinstall from npm; toggling the plugin cannot restore missing files. For local development, build the checkout first as described below.

For CLI installation, choose **one** of the following:

**Option 1 — global `dsh` CLI**

```sh
dsh plugin --profile web add @elves-ai/dsh-web-search-firecrawl@latest
```

**Option 2 — `deepseek-harness` source checkout** (there `dsh` is a pnpm workspace script, not a global binary; run it from the workspace root):

```sh
pnpm dsh plugin --profile web add @elves-ai/dsh-web-search-firecrawl@latest
```

`dsh plugin` forwards to pnpm inside the profile directory and appends the bundle automatically. Its patch inserts `web-search-firecrawl` and replaces automatic selection with `searchProvider: firecrawl`, preserving the base `fetchProvider: http`. Restate both fields in a later profile override to select another fetch provider.

After installing, **restart `dsh web`**, then hard-refresh the page (Cmd/Ctrl+Shift+R) so the browser half and its settings page load:

```sh
dsh web
```

Verify: set the key under **Plugins → Firecrawl plugin details**, check that the built-in `tool-web` is enabled and the session allows `web_search`, then ask the agent to search. Without a key, `searchReady()` returns `false`, allowing DSH to withhold `web_search` for that model request. Direct calls fail with `WEB_PROVIDER_CREDENTIAL_MISSING` without network traffic or switching providers.

For native selection, choose **Automatic** under Web search and fetch, or restate the `web` row with `config: { fetchProvider: http }` in the profile's `cordis.patch.yml`. `$DSH_WEB_SEARCH_PROVIDER` only applies when `searchProvider` is unset. The plugin switch only acts when `firecrawl` is selected.

## Update

Global `dsh` CLI:

```sh
dsh plugin --profile web update --latest @elves-ai/dsh-web-search-firecrawl
```

`deepseek-harness` source checkout — run from the workspace root:

```sh
pnpm dsh plugin --profile web update --latest @elves-ai/dsh-web-search-firecrawl
```

`dsh plugin update` forwards to pnpm inside the profile directory; `--latest` upgrades to the latest published version regardless of the currently installed range. After updating, **restart `dsh web`**, then hard-refresh the page (Cmd/Ctrl+Shift+R). If the plugin is installed in another profile, replace `web` with that profile name.

## Uninstall

Global `dsh` CLI:

```sh
dsh plugin --profile web remove @elves-ai/dsh-web-search-firecrawl
```

`deepseek-harness` source checkout — run from the workspace root:

```sh
pnpm dsh plugin --profile web remove @elves-ai/dsh-web-search-firecrawl
```

`dsh plugin remove` forwards to pnpm inside the profile directory and removes the package from `dsh.profile.bundles`. Without other overrides DSH resumes automatic selection. If the profile explicitly pins `firecrawl`, switch to Automatic before removal. Restart `dsh web` after CLI removal.

The command removes the package and its mount, but not settings-page values. If you also want to delete the saved API key, clear it on the **Firecrawl** page before uninstalling. If the plugin was installed into another profile, replace `web` with that profile name.

## Switching search providers

Installing the plugin switches the `web` seam's `searchProvider` to `firecrawl`, so Firecrawl replaces the original web search by default. In **Plugins → Firecrawl plugin details**, the **Use Firecrawl** switch at the top selects between the two providers live:

- **On (default)**: Firecrawl `POST /v2/search` is used.
- **Off**: the `deepseek-official` and `deepseek-account` model routes use Messages search (`web-search-deepseek`), billed by model tokens and logged as `web/deepseek-search-llm-request`. Other routes and searches outside model requests use the per-search DeepSeek Search API (`web-deepseek-api`), respecting `searchBilling` and `sendOriginalQuestion` (the original user question may be included by default).

The fallback uses the corresponding official module loaded by Cordis Loader, its live settings and `deepseekAuth`. Custom profiles without that provider cannot fall back on that route; no other billing route is tried. Switching is immediate and preserves Firecrawl credentials and request settings.

## Configuring the API key

Open **Plugins → Firecrawl plugin details**:

1. Paste `fc-...` into the **API Key** field and save. The eye button beside the field toggles plain-text visibility for the current draft.
2. The key is written to the profile's `cordis.patch.yml` with `role('secret')`: the saved literal never rides a response; the page only shows whether a key is configured.
3. **Saving with the field blank keeps the current key**; use **Clear** to remove the user override and restore the composition value. A key supplied by the composition or environment remains available.
4. Changes apply **immediately** — the Loader updates `Volatile` references and the registered provider uses the new values on the next search, no restart required.

If the settings-page key is blank, the provider still falls back to `$FIRECRAWL_API_KEY`:

```sh
export FIRECRAWL_API_KEY=fc-...
dsh --profile web
```

## Config

| Key | Default | Meaning |
|---|---|---|
| `useFirecrawl` | `true` | Whether to use Firecrawl; `false` switches back to the original DeepSeek web search. |
| `apiKey` | (blank) → `$FIRECRAWL_API_KEY` | Firecrawl API key. Written as a secret by the settings page and never echoed back. Blank falls back to the env var; with neither present the provider is unavailable. |
| `baseURL` | `https://api.firecrawl.dev` | Endpoint base; `/v2/search` is appended. An unparseable value makes the provider unavailable. |
| `limit` | (unset) | Default result count when a request carries no `maxResults`. Unset sends no default. Must be a positive integer. |
| `maxSnippetChars` | `600` | Upper bound on characters kept from one `description` when mapping `snippet`. Must be a positive integer. |

Every field is edited through Harness's standard authenticated settings Remote API; the plugin no longer mounts a separate `/firecrawl/api` HTTP endpoint. The `Config` schema is projected automatically, and every field uses `.volatile()` so saves do not remount the provider. Bundle config is inherited beneath the profile's `cordis.patch.yml` overrides:

```yaml
# profile cordis.patch.yml (optional; usually not needed)
- id: web-search-firecrawl
  name: '@elves-ai/dsh-web-search-firecrawl'
  config:
    limit: 10
```

## Mapping

Firecrawl returns web results in `data.web[]` and no generated answer, so `content` is omitted. Each entry maps to a `WebSearchSource`: `url` ← `url`, `title` ← `title`, `snippet` ← `description` trimmed and bounded to `maxSnippetChars` (an entry without a non-blank description keeps its citeable URL-only source). A request's `maxResults` wins over the configured `limit` default and is sent as Firecrawl's `limit` for a cost/latency optimization; the final bound is enforced by the seam. Provider failures (HTTP errors, network failure, unparseable or wrong-shape bodies, a `success: false` envelope) surface as `WebError` `WEB_PROVIDER_ERROR`; an aborted request surfaces as `WEB_ABORTED`. HTTP redirects are rejected before the `Location` target is contacted.

## Model Experience

Indirect, through `@deepseek-ai/dsh-tool-web`: the model sees the `maxResults`-bounded URLs, titles, and bounded descriptions, plus the consumer's error wrapper around `Firecrawl search aborted`, `Firecrawl search request failed: <error>`, and `Firecrawl returned an unprocessable response body: <error>`. Generated answers and provider-private fields stay out of context.

## Known Limitations

- **A snippet is Firecrawl's `description` excerpt, not a search-engine summary** — it can be long page markdown, so the provider bounds it to `maxSnippetChars`; entries without a description carry no snippet at all (URL-only).
- **Only `limit`/`maxSnippetChars` are exposed** — Firecrawl's other controls (language, country, recency, location, targeting, scrape options) wait on provider-neutral Service Definition fields in `@deepseek-ai/dsh-web`.
- **Abort classification is error-shape-based** — only a `DOMException` named `AbortError` maps to `WEB_ABORTED`; an abort carrying a custom reason surfaces as `WEB_PROVIDER_ERROR`.

## Development

```sh
pnpm install
pnpm run typecheck
pnpm test                            # unit suite (no network)
FIRECRAWL_API_KEY=... pnpm run test:e2e  # live-API smoke, self-skips without the key
pnpm run build                       # emits lib/ (ESM host) + lib/client.js (browser) + lib/types/ (d.ts)
pnpm run test:built                  # smoke-test built Host entries and the browser module factory
```

## License

MIT
