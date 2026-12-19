import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import DeepSeekAuth from '@deepseek-ai/dsh-deepseek-auth'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as firecrawl from '../src/index.ts'

const messages = 'deepseek-official'
const account = 'deepseek-account'

/** Real DSH registrations, volatile settings, routing and auth; only the network is stubbed. */
async function context(config = {}, apiConfig = {}) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(WebRuntime, { searchProvider: 'firecrawl' })
  await ctx.plugin(DeepSeekAuth)
  await ctx.plugin(Loader)
  async function mount(name: string, config: object) {
    const id = await ctx.loader.create({ name: `@deepseek-ai/dsh-${name}`, config })
    const entry = ctx.loader.resolve(id)
    await entry.fiber!.await()
    return entry
  }
  const official = await mount('web-search-deepseek', config)
  const api = await mount('web-deepseek-api', apiConfig)
  await ctx.plugin(firecrawl, { useFirecrawl: false, apiKey: 'firecrawl-only' })
  const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    if (String(url).endsWith('/messages')) return Response.json({ content: [{
      type: 'web_search_tool_result',
      content: [{ type: 'web_search_result', url: 'https://result.test', title: 'Result' }],
    }] })
    return Response.json({ results: [{ url: 'https://api.test', title: 'API', snippet: 'snippet', date: null }] })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { ctx, official, api, fetchMock }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('DSH 0.3 default search when Firecrawl is off', () => {
  it('uses the live Messages settings and does not register duplicate providers', async () => {
    const config = { apiKey: 'first-key', baseURL: 'https://first.test/v1', model: 'first', maxTokens: 32, maxUses: 2 }
    const { ctx, official, fetchMock } = await context(config)
    const initial = ctx.web.listProviders()
    expect(await ctx.web.searchReady(messages)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    await ctx.web.search({ query: 'before', llmProvider: messages })
    await official.update({ config: { ...config, apiKey: 'next-key', baseURL: 'https://next.test/v1', model: 'next' } })
    await ctx.web.search({ query: 'after', llmProvider: messages })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['https://first.test/v1/messages', 'https://next.test/v1/messages'])
    const init = fetchMock.mock.calls[1][1]!
    expect(init.headers).toMatchObject({ 'x-api-key': 'next-key' })
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'next', max_tokens: 32, tools: [{ max_uses: 2 }] })
    expect(ctx.web.listProviders()).toEqual(initial)
  })

  it('uses account authentication only for the account route and logs before dispatch', async () => {
    const { ctx, fetchMock } = await context({ apiKey: 'literal-key' })
    let provider = account
    const append = vi.fn()
    ctx.provide('agents', { currentInitiator: () => ({ session: { requestContext: () => ({ provider }), append } }) })
    ctx.deepseekAuth.connect('account', account, () => ({ baseURL: 'https://api.deepseek.com' }))
    const resolveRequestCredential = vi.fn(async () => ({
      headers: { 'x-dsh-auth-token': 'account-token' }, credentialHeaders: ['x-dsh-auth-token'],
      revoked: new AbortController().signal, reject: vi.fn(),
    }))
    ctx.provide('deepseekAccount', { resolveRequestCredential })
    await ctx.web.search({ query: 'account query', llmProvider: account })
    expect(resolveRequestCredential).toHaveBeenCalledWith('https://api.deepseek.com/anthropic/v1/messages')
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ 'x-dsh-auth-token': 'account-token' })
    expect(fetchMock.mock.calls[0][1]?.headers).not.toHaveProperty('x-api-key')
    expect(append).toHaveBeenCalledBefore(fetchMock)
    const [event, request] = append.mock.calls[0]
    expect(event).toBe('web/deepseek-search-llm-request')
    expect(request).toEqual({
      endpoint: 'https://api.deepseek.com/anthropic/v1/messages',
      apiVersion: '2023-06-01', body: JSON.parse(String(fetchMock.mock.calls[0][1]?.body)),
    })
    expect(JSON.stringify(request)).not.toContain('account-token')
    provider = messages
    await ctx.web.search({ query: 'api key query', llmProvider: messages })
    expect(resolveRequestCredential).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({ 'x-api-key': 'literal-key' })
  })

  it.each(['third-party', undefined])('uses the Search API for route %s and respects its own credential', async (llmProvider) => {
    vi.stubEnv('TEST_SEARCH_KEY', 'search-only')
    const { ctx, fetchMock, api } = await context({ apiKey: 'messages-only' }, {
      searchBaseURL: 'https://gateway.test/tools', searchApiKeyEnv: 'TEST_SEARCH_KEY', count: 8,
    })
    const initial = ctx.web.listProviders()
    expect(await ctx.web.searchReady(llmProvider)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    const result = await ctx.web.search({ query: 'question', maxResults: 2, llmProvider })
    expect(result.sources[0]?.url).toBe('https://api.test')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://gateway.test/tools/search')
    expect(init?.headers).toMatchObject({ authorization: 'Bearer search-only' })
    expect(JSON.parse(String(init?.body))).toMatchObject({ query: 'question', count: 2 })
    expect(ctx.web.listProviders()).toEqual(initial)
    await api.fiber!.dispose()
    expect(await ctx.web.searchReady(llmProvider)).toBe(false)
    await expect(ctx.web.search({ query: 'disabled', llmProvider })).rejects.toMatchObject({ code: 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE' })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('does not bypass an authoritative credentials provider with an ambient key', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'ambient-key')
    const { ctx, fetchMock } = await context()
    ctx.provide('credentials', { resolve: async () => undefined, configured: async () => false })
    expect(await ctx.web.searchReady(messages)).toBe(false)
    await expect(ctx.web.search({ query: 'q', llmProvider: messages })).rejects.toMatchObject({ code: 'WEB_PROVIDER_CREDENTIAL_MISSING' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('prevents dispatch when the Session request log cannot be written', async () => {
    const { ctx, fetchMock } = await context({ apiKey: 'key' })
    ctx.provide('agents', { currentInitiator: () => ({ session: {
      requestContext: () => undefined,
      append: () => { throw new Error('log unavailable') },
    } }) })
    await expect(ctx.web.search({ query: 'q', llmProvider: messages })).rejects.toThrow('log unavailable')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
