/**
 * `FirecrawlSearchProvider`: a `WebSearchProvider` backed by the Firecrawl search API
 * (`POST /v2/search`). It maps `title` to `title` and the `description` excerpt (bounded by
 * `maxSnippetChars`) to `snippet`, keeps citeable URL-only entries when no description is
 * present, and omits `content` because Firecrawl returns no generated answer.
 * @module @elves-ai/dsh-web-search-firecrawl/provider
 */

import { WebError } from '@deepseek-ai/dsh-web'
import type {
  WebSearchProvider,
  WebSearchRequest,
  WebSearchResult,
  WebSearchSource,
} from '@deepseek-ai/dsh-web'
import {
  FIRECRAWL_DEFAULT_BASE_URL,
  FIRECRAWL_DEFAULT_MAX_SNIPPET_CHARS,
  FIRECRAWL_SEARCH_PATH,
} from './settings-shared.ts'
import type { FirecrawlError, FirecrawlSearchDataItem, FirecrawlSearchResponse } from './types.ts'

export {
  FIRECRAWL_DEFAULT_BASE_URL,
  FIRECRAWL_DEFAULT_MAX_SNIPPET_CHARS,
} from './settings-shared.ts'

/** Stable id this provider registers under. */
export const FIRECRAWL_PROVIDER_ID = 'firecrawl'

/** Attribution header sent on every request. Bump with the package version. */
const USER_AGENT = 'dsh-web-search-firecrawl/1.2.1'

/** Resolved provider options (the plugin's `apply` supplies env-var and constant defaults). */
export interface FirecrawlSearchProviderOptions {
  /** Firecrawl API key. A blank key makes the provider not ready. */
  apiKey: string
  /** Endpoint base without the versioned search path. */
  baseURL: string
  /** Default result count when a request carries no `maxResults`. */
  limit?: number
  /** Upper bound on characters kept from one `description` when mapping `snippet`. */
  maxSnippetChars: number
  /** Route searches through Firecrawl; false delegates to {@link fallback}. */
  useFirecrawl?: boolean
  /** Original web-search provider used when `useFirecrawl` is false. */
  fallback?: WebSearchProvider
}

/**
 * Bound `text` to `max` characters. Firecrawl's `description` is frequently a long
 * page-markdown excerpt; the bound keeps one source's snippet from flooding model context
 * while preserving the excerpt's head.
 *
 * @param text - the excerpt to bound.
 * @param max - upper bound on the kept length.
 * @returns `text` unchanged when within the bound, else its first `max` characters.
 */
export function truncateTo(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max)
}

/**
 * Map one Firecrawl `data.web[]` entry to a normalized source. `description` is trimmed,
 * blank-checked, and bounded by `maxSnippetChars`; an entry without a non-blank description
 * still maps to a citeable URL-only source (the seam supports sources without snippets, as
 * Perplexity citations may be URL-only).
 *
 * @param item - one entry of Firecrawl's `data.web[]`.
 * @param maxSnippetChars - bound on the mapped snippet length.
 * @returns the normalized source.
 */
export function mapFirecrawlResult(item: FirecrawlSearchDataItem, maxSnippetChars: number): WebSearchSource {
  const description = item.description?.trim() ?? ''
  return {
    url: item.url,
    ...item.title != null && item.title.length > 0 ? { title: item.title } : {},
    ...description.length > 0 ? { snippet: truncateTo(description, maxSnippetChars) } : {},
  }
}

/**
 * Map a Firecrawl response envelope to a normalized search result.
 *
 * @param response - the parsed `POST /v2/search` response body.
 * @param maxSnippetChars - bound on one mapped snippet length.
 * @returns the normalized result.
 * @throws {@link WebError} `WEB_PROVIDER_ERROR` when the envelope reports failure.
 */
export function mapFirecrawlResponse(response: FirecrawlSearchResponse, maxSnippetChars: number): WebSearchResult {
  if (!response.success) {
    const detail = response.error
    throw new WebError(
      detail != null && detail.length > 0 ? detail : 'Firecrawl search failed',
      'WEB_PROVIDER_ERROR',
    )
  }
  // Web is the default v2 source. Don't mistake a legacy or malformed payload for zero hits.
  const web = response.data == null ? [] : response.data.web
  if (!Array.isArray(web)) {
    throw new WebError('Firecrawl search expected a data.web array', 'WEB_PROVIDER_ERROR')
  }
  const sources = web.map(item => mapFirecrawlResult(item, maxSnippetChars))
  // Firecrawl returns no generated answer, so `content` is omitted. The web service owns the
  // final `maxResults` truncation, so this provider reports `truncated: false`.
  return { sources, truncated: false }
}

/** The Firecrawl-backed search provider; HTTP redirects fail as `WEB_PROVIDER_ERROR`. */
export class FirecrawlSearchProvider implements WebSearchProvider {
  readonly id = FIRECRAWL_PROVIDER_ID
  readonly title = 'Firecrawl'
  readonly description = {
    en: 'Uses Firecrawl credits. When switched off, uses the DeepSeek search route for the model.',
    zh: '使用 Firecrawl 额度。关闭后按模型路由使用 DeepSeek 搜索。',
  }

  /** @param options - Fixed options or a resolver read once at each operation's entry. */
  constructor(private options: FirecrawlSearchProviderOptions | (() => FirecrawlSearchProviderOptions)) {}

  private currentOptions(): FirecrawlSearchProviderOptions {
    return typeof this.options === 'function' ? this.options() : this.options
  }

  /**
   * Replace the options used by the next `available()` / `search()` call.
   * The plugin host calls this when a settings-page commit resolves, so a
   * key or endpoint change reaches the already-registered provider without a
   * re-registration or a restart.
   */
  setOptions(options: FirecrawlSearchProviderOptions): void {
    this.options = options
  }

  available(): boolean {
    const options = this.currentOptions()
    if (options.useFirecrawl === false) {
      return options.fallback?.available() ?? false
    }
    return isValidBaseUrl(options.baseURL)
      && isPositiveInteger(options.maxSnippetChars)
      && (options.limit === undefined || isPositiveInteger(options.limit))
  }

  /** DSH treats selection failures as ready, so credential checks belong here. */
  async ready(llmProvider?: string): Promise<boolean> {
    const options = this.currentOptions()
    if (options.useFirecrawl !== false) return options.apiKey.trim().length > 0
    const fallback = options.fallback
    if (!fallback?.available()) return false
    return await fallback.ready?.(llmProvider) ?? true
  }

  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const options = this.currentOptions()
    if (options.useFirecrawl === false) {
      const fallback = options.fallback
      if (fallback === undefined) {
        throw new WebError('Firecrawl search is disabled and no fallback web-search provider is configured', 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE')
      }
      return fallback.search(request, signal)
    }
    if (!options.apiKey.trim()) {
      throw new WebError('Configure a Firecrawl API key or FIRECRAWL_API_KEY', 'WEB_PROVIDER_CREDENTIAL_MISSING')
    }
    // A per-request bound wins over the configured default; either may be absent.
    const limit = request.maxResults ?? options.limit
    let response: Response
    try {
      const baseURL = options.baseURL.replace(/\/+$/, '')
      response = await fetch(`${baseURL}${FIRECRAWL_SEARCH_PATH}`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'authorization': `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
          'accept': 'application/json',
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify({
          query: request.query,
          ...limit !== undefined ? { limit } : {},
        }),
        ...signal !== undefined ? { signal } : {},
      })
    } catch (error: unknown) {
      if (isAbortError(error)) throw new WebError('Firecrawl search aborted', 'WEB_ABORTED', { cause: error })
      throw new WebError(`Firecrawl search request failed: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }

    if (!response.ok) {
      const status = response.status
      let message = `Firecrawl API error (HTTP ${status})`
      try {
        const parsed = await response.json() as FirecrawlError
        const detail = parsed.error ?? parsed.message
        if (detail !== undefined && detail.length > 0) message = detail
      } catch (error: unknown) {
        // An abort fired mid-body must surface as WEB_ABORTED, not be swallowed
        // into a generic HTTP-error message — cancellation is not a provider
        // error (the seam's cancellation contract).
        if (isAbortError(error)) throw new WebError('Firecrawl search aborted', 'WEB_ABORTED', { cause: error })
        // Otherwise: the HTTP status is already captured in `message` above; a
        // malformed/non-JSON error body (normal for gateway 5xx/429s) can only
        // cost a richer provider message, never the real error.
      }
      throw new WebError(message, 'WEB_PROVIDER_ERROR')
    }

    try {
      const payload = await response.json() as FirecrawlSearchResponse
      return mapFirecrawlResponse(payload, options.maxSnippetChars)
    } catch (error: unknown) {
      if (isAbortError(error)) throw new WebError('Firecrawl search aborted', 'WEB_ABORTED', { cause: error })
      if (error instanceof WebError) throw error
      throw new WebError(`Firecrawl returned an unprocessable response body: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
  }
}

/* jscpd:ignore-start */
/** True when `baseURL` parses as an absolute URL (a cheap local config check). */
function isValidBaseUrl(baseURL: string): boolean {
  return URL.canParse(baseURL)
}

/** True for a request limit that can be sent to Firecrawl (a positive whole number). */
function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0
}

/** True for a fetch/`AbortSignal` abort, surfaced as `WEB_ABORTED`. */
function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
/* jscpd:ignore-end */
