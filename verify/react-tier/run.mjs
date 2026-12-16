import { register } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { JSDOM } from 'jsdom'

register('./resolve.mjs', import.meta.url)
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const sdk = await import('./sdk.mjs')

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://synthetic.invalid' })
Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })

function resolvePluginFile() {
  if (process.env.PLUGIN_FILE) return path.resolve(process.env.PLUGIN_FILE)
  if (process.env.PLUGIN_SRC) {
    const candidate = path.resolve(process.env.PLUGIN_SRC)
    return fs.existsSync(path.join(candidate, 'plugin.js')) ? path.join(candidate, 'plugin.js') : candidate
  }
  return fileURLToPath(new URL('../../desktop/plugin.js', import.meta.url))
}
const pluginFile = resolvePluginFile()

const SESSION_PAYLOAD = { model: 'synthetic-model', total_tokens: 100, dev_credits_spent_micros: 2500000 }
const MODELS_PAYLOAD = { ok: true, models: [] }
const STATS_PAYLOAD = {
  model: 'synthetic-model', input_tokens: 100000, prompt_tokens: 100000, total_tokens: 100000
}
const PRICE_PAYLOAD = { ok: true, model: 'synthetic-model', provider: 'synthetic-alpha', input: 1, output: 1, cache_read: 1, released: '2026-09-22' }
const META_PAYLOAD = {
  ok: true,
  name: 'usage-kit',
  version: '2.0.0',
  features: { deepseek_rate: true, opencode_usage: true, opencode_go_key_present: true, opencode_go_key_count: 1, session_usage: true }
}
const USAGE_PAYLOAD = {
  ok: true,
  windows: {
    rolling: {
      key: 'rolling',
      label: '5-hour',
      used_percent: 25,
      remaining_percent: 75,
      window_seconds: 18000,
      resets_at: '2030-01-01T00:00:00Z'
    }
  }
}

let passes = 0
let fails = 0
function check(name, cond, detail = '') {
  if (cond) passes++
  else {
    fails++
    console.log('FAIL  ' + name + (detail ? '  :: ' + detail : ''))
  }
}

// Capture every console.error / console.warn to guarantee ZERO React warnings (F6).
const reactWarnings = []
const origConsoleError = console.error
const origConsoleWarn = console.warn
// Only the failure paths these tests deliberately trigger are ignored; any new
// plugin error still reaches the zero-warnings gate.
const EXPECTED_PLUGIN_LOG_PREFIXES = [
  '[usage-kit:deepseek-rate] session model poll failed: ',
  '[usage-kit] session usage request failed: ',
  '[usage-kit] price request failed: ',
  '[usage-kit] models request failed: ',
  '[usage-kit] usage request failed: ',
  '[usage-kit] meta check failed: '
]
function inspectLog(kind, args) {
  const text = args.map(a => String(a)).join(' ')
  if (text.startsWith('[plugins] usage-kit loaded v')) return
  if (EXPECTED_PLUGIN_LOG_PREFIXES.some(prefix => text.startsWith(prefix))) return
  reactWarnings.push(kind + ': ' + text)
}
inspectLog('error', ['[usage-kit] unexpected failure'])
check('react-tier console filter keeps unknown plugin errors', reactWarnings.length === 1, reactWarnings.join(' | '))
reactWarnings.length = 0
console.error = (...args) => inspectLog('error', args)
console.warn = (...args) => inspectLog('warn', args)

const timers = new Map()
const originalInterval = globalThis.setInterval
const originalClear = globalThis.clearInterval
globalThis.setInterval = (fn, ms) => {
  const id = Symbol()
  timers.set(id, { fn, ms })
  return id
}
globalThis.clearInterval = id => timers.delete(id)

const settle = fn => act(async () => {
  await fn?.()
  for (let i = 0; i < 30; i++) await Promise.resolve()
})

let importEpoch = 0

async function mountAndTest(label, entryId, test, opts = {}) {
  const { canonicalStats = false, initialStorage = {}, metaOverride = null } = opts
  const entries = []
  const disposers = []
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const state = sdk.host.state
  state.focusedSessionId.set(null)
  state.activeSessionId.set(null)
  state.model.set('')
  state.focusedUsage.set(null)
  const baseline = [...sdk.atoms].reduce((n, a) => n + a.listenerCount, 0)
  const calls = []
  const restCalls = []
  let failRpc = false
  let failRest = false
  let sessionPayload = { ...SESSION_PAYLOAD }
  let statsPayload = { ...STATS_PAYLOAD }
  const pendingPrices = []
  if (canonicalStats === 'race') {
    state.focusedSessionId.set('synthetic-race')
    statsPayload.provider = 'synthetic-alpha'
  }
  sdk.setRpc(async (method, params) => {
    calls.push({ method, params })
    if (failRpc) throw new Error('synthetic offline')
    if (method === 'session.stats') {
      if (!canonicalStats) throw new Error('synthetic unknown method: session.stats')
      return { ...statsPayload }
    }
    if (method === 'session.usage') return { ...sessionPayload }
    return {}
  })

  const store = new Map(Object.entries(initialStorage))
  const rest = async (reqPath) => {
    restCalls.push(reqPath)
    if (failRest) throw new Error('synthetic rest offline')
    if (reqPath === '/meta') return metaOverride ? { ...META_PAYLOAD, ...metaOverride } : { ...META_PAYLOAD }
    if (reqPath.startsWith('/price')) {
      if (canonicalStats === 'race') {
        return new Promise(resolve => pendingPrices.push({ path: reqPath, resolve }))
      }
      if (!canonicalStats) {
        return { ok: false, error: 'no rates in legacy billing mode' }
      }
      const input = canonicalStats === 'providers'
        ? reqPath.includes('provider=synthetic-alpha') ? 2 : reqPath.includes('provider=synthetic-beta') ? 5 : 7
        : PRICE_PAYLOAD.input
      return { ...PRICE_PAYLOAD, input }
    }
    if (reqPath === '/opencode/models') return { ...MODELS_PAYLOAD }
    if (reqPath === '/opencode/usage') return { ...USAGE_PAYLOAD }
    return { ok: true }
  }

  try {
    importEpoch += 1
    const url = pathToFileURL(pluginFile)
    url.searchParams.set('epoch', String(importEpoch))
    const plugin = (await import(url)).default
    await settle(() => plugin.register({
      register: e => entries.push(e),
      registerMany: es => entries.push(...es),
      onDispose: fn => disposers.push(fn),
      rest,
      os: { openExternal: async () => true, writeClipboard: async () => true },
      i18n: { registerAppLocale: () => () => {} },
      storage: {
        get: (k, f) => (store.has(k) ? store.get(k) : f),
        set: (k, v) => { store.set(k, v) },
        remove: k => { store.delete(k) }
      }
    }))
    const entry = entries.find(e => e.id === entryId)
    check(label + ' registered entry ' + entryId, Boolean(entry))
    const beforeMountTimers = timers.size
    await settle(() => root.render(createElement(entry.render)))
    await test({
      container,
      state,
      calls,
      restCalls,
      pendingPrices,
      beforeMountTimers,
      failRpc: () => { failRpc = true },
      failRest: () => { failRest = true },
      setSessionPayload: next => { sessionPayload = next },
      setStatsPayload: next => { statsPayload = next }
    })
    await settle(() => root.unmount())
    check(label + ' unmount cleans React subscriptions/timers', timers.size === beforeMountTimers)
  } catch (error) {
    check(label + ' execution', false, error.stack)
    await settle(() => root.unmount())
  } finally {
    await teardown(label, disposers, baseline, container)
  }
}

async function teardown(name, disposers, baseline, container) {
  await settle(() => disposers.forEach(fn => fn()))
  const listeners = [...sdk.atoms].reduce((n, a) => n + a.listenerCount, 0)
  check(name + ' dispose cleans all timers/listeners', timers.size === 0 && listeners === baseline,
    `timers=${timers.size} listeners=${listeners} baseline=${baseline}`)
  timers.clear()
  container.remove()
}

async function testDeepseekRate({ container, state, calls, failRpc }) {
  const badge = () => container.querySelector('[data-prim="Badge"]')
  check('deepseek-rate default off shows neutral chip outside DeepSeek sessions',
    badge() !== null && badge().dataset.variant === 'muted')
  await settle(() => state.model.set('gpt-4o'))
  check('deepseek-rate non-DeepSeek model stays neutral',
    badge() !== null && badge().dataset.variant === 'muted')
  await settle(() => state.model.set('deepseek/deepseek-v4-pro'))
  check('deepseek-rate DeepSeek model shows coloured chip', badge() !== null &&
    (badge().dataset.variant === 'success' || badge().dataset.variant === 'warn'))
  await settle(() => state.model.set(''))
  check('deepseek-rate empty model falls back to neutral chip',
    badge() !== null && badge().dataset.variant === 'muted')
  await settle(() => state.model.set('deepseek/deepseek-v4-pro'))
  await settle(() => state.activeSessionId.set('synthetic-active'))
  check('deepseek-rate active-session change polls immediately', calls.some(c => (
    c.method === 'session.usage' && c.params.session_id === 'synthetic-active'
  )))
  await settle(() => state.activeSessionId.set(null))
  failRpc()
  await settle(() => state.focusedSessionId.set('synthetic-failure'))
  check('deepseek-rate failed poll stays neutral when model is unknown',
    badge() !== null && badge().dataset.variant === 'muted')
}

async function testSessionUsage({ container, state, calls, failRpc, setSessionPayload }) {
  check('session-usage empty chip', container.querySelector('button').textContent === '—')
  await settle(() => state.activeSessionId.set('synthetic-active'))
  check('session-usage active-session change fetches without focus', calls.some(c => (
    c.method === 'session.usage' && c.params.session_id === 'synthetic-active'
  )))
  check('session-usage active-session fetch repaints chip', container.querySelector('button').textContent === '$2.50')
  await settle(() => state.activeSessionId.set(null))
  await settle(() => state.focusedSessionId.set('synthetic-session'))
  check('session-usage focus effect fetches new session', calls.some(c => (
    c.method === 'session.usage' && c.params.session_id === 'synthetic-session'
  )))
  check('session-usage fetched cost repaints chip', container.querySelector('button').textContent === '$2.50')
  await settle(() => container.querySelector('button').dispatchEvent(
    new dom.window.FocusEvent('focusin', { bubbles: true })
  ))
  check('session-usage focus state opens panel', !!container.querySelector('[data-prim="PopoverContent"]'))
  await settle(() => container.querySelector('button').dispatchEvent(
    new dom.window.FocusEvent('focusout', { bubbles: true })
  ))
  check('session-usage blur state closes panel', !container.querySelector('[data-prim="PopoverContent"]'))
  const poll = [...timers.values()].find(t => t.ms === 120000)
  const beforePoll = calls.filter(c => c.method === 'session.usage').length
  setSessionPayload({ ...SESSION_PAYLOAD, dev_credits_spent_micros: 3500000 })
  await settle(() => poll.fn())
  check('session-usage legacy poll fetches again', (
    calls.filter(c => c.method === 'session.usage').length === beforePoll + 1
  ))
  check('session-usage legacy poll repaints chip', container.querySelector('button').textContent === '$3.50')
  check('session-usage legacy poll stays armed', [...timers.values()].includes(poll))
  failRpc()
  await settle(() => state.focusedSessionId.set('synthetic-failure'))
  check('session-usage failed fetch leaves chip mounted', container.querySelector('button').textContent === '—')
  await settle(() => container.querySelector('button').dispatchEvent(
    new dom.window.FocusEvent('focusin', { bubbles: true })
  ))
  check('session-usage F7 failed poll shows plain message in panel', container.textContent.includes('Session usage could not load.'), container.textContent)
}

async function testSessionStatsPolling({ container, state, calls, setStatsPayload, failRpc }) {
  await settle(() => state.focusedSessionId.set('synthetic-stats'))
  const chip = () => container.querySelector('button').textContent
  check('session-usage canonical stats initializes chip', chip() === '~$0.100', chip())
  const poll = [...timers.values()].find(t => t.ms === 120000)
  const beforePoll = calls.filter(c => c.method === 'session.stats').length
  setStatsPayload({ ...STATS_PAYLOAD, input_tokens: 200000, prompt_tokens: 200000, total_tokens: 200000 })
  await settle(() => poll.fn())
  check('session-usage canonical poll fetches again', (
    calls.filter(c => c.method === 'session.stats').length === beforePoll + 1
  ))
  check('session-usage canonical poll avoids legacy RPC', !calls.some(c => c.method === 'session.usage'))
  check('session-usage canonical poll repaints chip', chip() === '~$0.200', chip())
  check('session-usage canonical poll stays armed', [...timers.values()].includes(poll))
  setStatsPayload({ ...STATS_PAYLOAD, input_tokens: 0, prompt_tokens: 0, total_tokens: 0 })
  await settle(() => poll.fn())
  check('session-usage empty poll keeps accumulated cost', chip() === '~$0.200', chip())
  failRpc()
  await settle(() => poll.fn())
  check('session-usage failed poll keeps accumulated cost', chip() === '~$0.200', chip())
}

async function testSessionProviders({ container, state, setStatsPayload }) {
  const before = passes
  for (const [provider, cost] of [['synthetic-alpha', '~$0.200'], ['synthetic-beta', '~$0.500'], ['', '~$0.700']]) {
    setStatsPayload({ ...STATS_PAYLOAD, provider })
    await settle(() => state.focusedSessionId.set('synthetic-provider-' + (provider || 'default')))
    check('session provider focus uses correct rate: ' + (provider || 'configured'),
      container.querySelector('button').textContent === cost, container.textContent)
  }
  console.log('provider focus regression: ' + (passes - before) + '/3 passed')
}

async function testSessionRateRace({ container, calls, restCalls, pendingPrices }) {
  const before = passes
  const sessionReplies = pendingPrices.filter(p => p.path.includes('provider=synthetic-alpha'))
  check('rate race starts focused stats and configured lookup',
    calls.filter(c => c.method === 'session.stats').length >= 2 &&
    pendingPrices.some(p => p.path === '/price'))
  await settle(() => sessionReplies.forEach(p => p.resolve({ ...PRICE_PAYLOAD })))
  await settle(() => container.querySelector('button').dispatchEvent(
    new dom.window.FocusEvent('focusin', { bubbles: true })
  ))
  check('rate race session reply shows rate block', container.textContent.includes('Prices per 1 million tokens'))
  const estimate = container.querySelector('button').textContent
  await settle(() => pendingPrices.filter(p => !sessionReplies.includes(p)).forEach(p => p.resolve({
    ...PRICE_PAYLOAD, model: 'synthetic-configured', input: 7
  })))
  check('rate race late configured reply preserves active rate block', container.textContent.includes('Prices per 1 million tokens'))
  check('rate race late configured reply preserves saved estimate', container.querySelector('button').textContent === estimate)
  const count = restCalls.filter(p => p.startsWith('/price')).length
  const poll = [...timers.values()].find(t => t.ms === 120000)
  await settle(() => { void poll.fn() })
  check('rate race unchanged session does not refetch price', restCalls.filter(p => p.startsWith('/price')).length === count)
  check('rate race deduplicates pending session lookups', sessionReplies.length === 1)
  await settle(() => pendingPrices.forEach(p => p.resolve({ ...PRICE_PAYLOAD })))
  console.log('rate race regression: ' + (passes - before) + '/6 passed')
}

async function testOpencodeUsage({ container, restCalls, beforeMountTimers, failRest }) {
  check('opencode-usage mount effect fetches /opencode/models', restCalls.includes('/opencode/models'))
  check('opencode-usage mount effect owns recheck timer', timers.size === beforeMountTimers + 1)
  const details = [...container.querySelectorAll('button')].find(b => b.textContent.includes('Show details'))
  check('opencode-usage fixture renders quota', !!details)
  if (details) {
    await settle(() => details.click())
    check('opencode-usage state opens details', (
      details.textContent.includes('Hide details') && container.textContent.includes('Quota left')
    ))
    await settle(() => details.click())
    check('opencode-usage state closes details', (
      details.textContent.includes('Show details') && !container.textContent.includes('Quota left')
    ))
  }
  failRest()
  const refresh = [...container.querySelectorAll('button')].find(b => b.textContent.includes('Refresh'))
  await settle(() => refresh.click())
  check('opencode-usage REST error reaches DOM', container.textContent.includes('Could not load OpenCode Go usage.'))
}

async function testRestoredModels(label, fetchedAt, shouldRefresh, failRefresh = false) {
  const entries = []
  const disposers = []
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const baseline = [...sdk.atoms].reduce((n, a) => n + a.listenerCount, 0)
  const cached = {
    ok: true,
    models: [{ id: 'synthetic-cached', name: 'Synthetic cached model', input: 1 }],
    ...(fetchedAt === undefined ? {} : { fetched_at: fetchedAt })
  }
  let modelCalls = 0
  let finishRefresh
  const rest = async (reqPath) => {
    if (reqPath === '/meta') return { ...META_PAYLOAD }
    if (reqPath === '/opencode/models') {
      modelCalls++
      return new Promise(resolve => { finishRefresh = resolve })
    }
    if (reqPath === '/opencode/usage') return { ...USAGE_PAYLOAD }
    return { ok: true }
  }
  try {
    importEpoch += 1
    const url = pathToFileURL(pluginFile)
    url.searchParams.set('restored', label + '-' + importEpoch)
    const plugin = (await import(url)).default
    await settle(() => plugin.register({
      register: e => entries.push(e),
      registerMany: es => entries.push(...es),
      onDispose: fn => disposers.push(fn),
      rest,
      os: { openExternal: async () => true, writeClipboard: async () => true },
      i18n: { registerAppLocale: () => () => {} },
      storage: { get: (key, fallback) => (key === 'models_v3' ? cached : fallback), set() {} }
    }))
    await settle(() => root.render(createElement(entries.find(e => e.id === 'page').render)))
    check('restored models ' + label + ' refresh decision', modelCalls === (shouldRefresh ? 1 : 0), 'model calls=' + modelCalls)
    check('restored models ' + label + ' keeps cached list visible', container.textContent.includes('Synthetic cached model'))
    if (finishRefresh) {
      await settle(() => finishRefresh(failRefresh
        ? { ok: false, error: 'synthetic models failure' }
        : { ...cached, fetched_at: new Date().toISOString() }))
      check('restored models ' + label + ' keeps list after refresh', container.textContent.includes('Synthetic cached model'))
      if (failRefresh) {
        check('restored models failure reaches DOM', container.textContent.includes('The model list could not load.'))
      } else {
        await settle(() => [...timers.values()].filter(t => t.ms === 60000).forEach(t => t.fn()))
        check('restored models ' + label + ' refreshes exactly once', modelCalls === 1)
      }
    }
  } finally {
    await settle(() => root.unmount())
    await teardown('restored models ' + label, disposers, baseline, container)
  }
}

await testRestoredModels('expired', new Date(Date.now() - 7 * 3600000).toISOString(), true)
await testRestoredModels('fresh', new Date(Date.now() - 3600000).toISOString(), false)
await testRestoredModels('missing timestamp', undefined, true)
await testRestoredModels('invalid timestamp', 'not-a-date', true)
await testRestoredModels('failed refresh', new Date(Date.now() - 7 * 3600000).toISOString(), true, true)
await mountAndTest('deepseek-rate', 'deepseek-chip', testDeepseekRate)
await mountAndTest('session-usage', 'session-chip', testSessionUsage)
await mountAndTest('session-usage-stats', 'session-chip', testSessionStatsPolling, { canonicalStats: true })
await mountAndTest('session-usage-providers', 'session-chip', testSessionProviders, { canonicalStats: 'providers' })
await mountAndTest('session-usage-race', 'session-chip', testSessionRateRace, { canonicalStats: 'race' })
await mountAndTest('opencode-usage', 'page', testOpencodeUsage)

// F6 zero-warning gate
check('react-tier emits zero React warnings (F6)', reactWarnings.length === 0, reactWarnings.slice(0, 3).join(' | '))

console.error = origConsoleError
console.warn = origConsoleWarn
globalThis.setInterval = originalInterval
globalThis.clearInterval = originalClear
dom.window.close()
console.log(`react-tier: ${passes} passed, ${fails} failed (warnings=${reactWarnings.length})`)
process.exitCode = fails ? 1 : 0
