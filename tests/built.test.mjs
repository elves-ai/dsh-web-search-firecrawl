import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import { applyEntryPatches, parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import WebRuntime from '@deepseek-ai/dsh-web'

const require = createRequire(import.meta.url)

test('bundle patch selects Firecrawl and sends a bounded search over loopback', async t => {
  const patch = parseEntryYaml(await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
  const { data } = applyEntryPatches([
    { id: 'web', name: '@deepseek-ai/dsh-web', config: { fetchProvider: 'http' } },
  ], patch, message => assert.fail(message))
  const web = data.find(row => row.id === 'web')
  const row = data.find(row => row.id === 'web-search-firecrawl')
  assert.deepEqual(web.config, { searchProvider: 'firecrawl', fetchProvider: 'http' })
  const calls = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    calls.push([req.method, req.url, req.headers.authorization, req.headers['user-agent'], JSON.parse(body)])
    res.end(JSON.stringify({ success: true, data: { web: [
      { url: 'https://one.test', description: 'abcdef' }, { url: 'https://two.test' },
    ] } }))
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await ctx.plugin(Loader)
  await ctx.plugin(WebRuntime, web.config)
  const plugin = await import(row.name)
  ctx.loader.builtins.firecrawl = plugin
  const id = await ctx.loader.create({ name: 'cordis:firecrawl', config: {
    apiKey: 'local-test', baseURL: `http://127.0.0.1:${server.address().port}`, maxSnippetChars: 3,
  } })
  await ctx.loader.resolve(id).fiber.await()
  assert.equal(await ctx.web.searchReady('other'), true)
  assert.equal(ctx.web.listProviders().search[0].title, 'Firecrawl')
  const result = await ctx.web.search({ query: 'test', maxResults: 1, llmProvider: 'other' })
  assert.deepEqual(result, { sources: [{ url: 'https://one.test', snippet: 'abc' }], truncated: true })
  assert.deepEqual(calls, [['POST', '/v2/search', 'Bearer local-test',
    `dsh-web-search-firecrawl/${require('../package.json').version}`, { query: 'test', limit: 1 }]])
})

test('published Host entry registers and disposes on the current Harness', async () => {
  const plugin = await import('../lib/index.js')
  const ctx = new Context()
  try {
    await ctx.plugin(WebRuntime, { searchProvider: 'firecrawl' })
    const fiber = await ctx.plugin(plugin, { apiKey: 'smoke-key' })
    await fiber.dispose()
    await assert.rejects(ctx.web.search({ query: 'no network expected' }), { code: 'WEB_PROVIDER_CONFIGURED_MISSING' })
    const companion = await import('../lib/invariant.js')
    await ctx.plugin(companion)
  } finally {
    await ctx.fiber.dispose()
  }
})

test('browser factory loads only current platform modules and uses Remote settings', async () => {
  let registration
  runInNewContext(await readFile(new URL('../lib/client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: entry => { registration = entry } } },
  })
  assert.equal(registration.id, '@elves-ai/dsh-web-search-firecrawl')
  const styles = registration.meta().stylesheets
  assert.deepEqual(Object.keys(styles), ['src/client/FirecrawlSettingsSection.module.css'])
  assert.match(Object.values(styles)[0].text({}), /firecrawl_\w+_toggleRow/)
  const primitives = '@deepseek-ai/dsh-client-ui-primitives/client'
  const allowed = new Set(['react', 'react/jsx-runtime', primitives])
  const client = registration.factory(specifier => {
    assert.ok(allowed.has(specifier), `unshared browser import: ${specifier}`)
    return specifier === primitives ? { Button: 'button', Input: 'input', Switch: 'button' } : require(specifier)
  })
  assert.deepEqual([...client.inject], ['slots', 'remote', 'remote.settings'])
  let section
  let reads = 0
  const namespace = {
    ns: 'web-search-firecrawl', value: { useFirecrawl: true }, revision: 0,
    autoGenerate: false, schema: {}, applies: 'live', secrets: [],
  }
  client.apply({
    remote: { settings: { describe: async () => {
      reads += 1
      return { ok: true, value: { namespaces: [namespace], writable: true } }
    } } },
    slots: {
      inject: (name, mount) => { assert.equal(name, 'plugins.bundle.config'); mount() },
      register: (options, component) => { section = { options, component }; return () => {} },
    },
  })
  assert.equal(section.options.key, '@elves-ai/dsh-web-search-firecrawl')
  assert.equal(section.options.name, 'plugins.bundle.config')
  assert.equal(section.options.id, undefined)
  assert.equal(typeof section.component, 'function')
  const { renderToStaticMarkup } = require('react-dom/server')
  const summary = renderToStaticMarkup(require('react').createElement(section.component, {
    view: 'summary', ...section.options.inject(),
  }))
  assert.match(summary, /Firecrawl/)
  assert.equal(reads, 0, 'summary must not load or edit settings')
  const view = await section.options.inject().settingsApi.get()
  assert.equal(view.writable, true)
  assert.equal(reads, 1)
})
