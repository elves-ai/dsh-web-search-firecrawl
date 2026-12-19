/** Delegate to the active DSH search plugins without copying their credential policy. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { WebError, type WebSearchProvider } from '@deepseek-ai/dsh-web'

/** The two official plugins expose synchronous registration-only apply functions. */
function isSearchPlugin(value: unknown, name: string): value is {
  apply(ctx: Context, config: object): void
} {
  return typeof value === 'object' && value !== null && 'name' in value && value.name === name
    && 'apply' in value && typeof value.apply === 'function'
}

/**
 * WebRuntime lists metadata, not provider objects, and calling ctx.web.search here
 * would recurse. Capture only the search registration on a child context, using
 * the loaded module and its live Config (not a second npm copy or a secret dump).
 * Keep the instance across requests for Search API pacing; a reload replaces the
 * Config and a disabled row is never used, even if its Config is still reachable.
 */
export function createDeepSeekSearchProvider(ctx: Context): WebSearchProvider {
  const providers = new WeakMap<object, WebSearchProvider>()
  function resolve(route: string | undefined): WebSearchProvider | undefined {
    const messages = route === 'deepseek-official' || route === 'deepseek-account'
    const name = messages ? 'web-search-deepseek' : 'web-deepseek-api'
    const id = messages ? 'deepseek-official' : 'deepseek-search-api'
    if (!ctx.web.listProviders().search.some(row => row.id === id)) return undefined
    for (const entry of ctx.get('loader')?.entries() ?? []) {
      if (entry.options.name !== `@deepseek-ai/dsh-${name}`) continue
      const { fiber, moduleNamespace } = entry
      if (!fiber || !isSearchPlugin(moduleNamespace, name)) return undefined
      const config = fiber.effectiveConfig
      if (typeof config !== 'object' || config === null) return undefined
      const cached = providers.get(config)
      if (cached) return cached
      let provider: WebSearchProvider | undefined
      const web = {
        registerSearchProvider(search) { provider = search; return () => {} },
        registerFetchProvider() { return () => {} },
      } satisfies Pick<Context['web'], 'registerSearchProvider' | 'registerFetchProvider'>
      moduleNamespace.apply(fiber.ctx.extend({ web }), config)
      if (provider) providers.set(config, provider)
      return provider
    }
    return undefined
  }
  return {
    id: 'deepseek-auto',
    // The route is only known at ready/search time.
    available: () => true,
    async ready(route) {
      const provider = resolve(route)
      if (!provider?.available()) return false
      return await provider.ready?.(route) ?? true
    },
    async search(request, signal) {
      const provider = resolve(request.llmProvider)
      if (!provider?.available()) {
        throw new WebError('The DeepSeek search provider for this route is unavailable', 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE')
      }
      return provider.search(request, signal)
    },
  }
}
