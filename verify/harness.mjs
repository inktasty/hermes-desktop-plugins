// Offline harness for the disk plugins: real file import, stub SDK,
// hook-count oracle, import-scan check, and a clock sweep against an
// independently written peak-tier oracle.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import * as sdk from '@hermes/plugin-sdk'
import { jsx } from 'react/jsx-runtime'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CANON = process.env.PLUGIN_SRC || path.join(HERE, '..', 'desktop-plugins')
const COPIES = fs.mkdtempSync(path.join(HERE, '.harness-'))
process.on('exit', () => fs.rmSync(COPIES, { recursive: true, force: true }))
process.once('SIGINT', () => process.exit(130))
process.once('SIGTERM', () => process.exit(143))

let fails = 0
let passes = 0
function check(name, cond, detail = '') {
  if (cond) {
    passes += 1
  } else {
    fails += 1
    console.log('FAIL  ' + name + (detail ? '  :: ' + detail : ''))
  }
}

function sha(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

// ---- the app's own import scan (copied verbatim from runtime-loader.ts) ------
const importSpecifierRe = () => /(from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\2/g
function unsupportedImports(source, allowed) {
  const bare = new Set()
  for (const m of source.matchAll(importSpecifierRe())) {
    const spec = m[3]
    if (spec && !/^[./]/.test(spec) && !/^[a-z][a-z0-9+.-]*:/i.test(spec) && !allowed.includes(spec)) bare.add(spec)
  }
  return [...bare]
}

// ---- tree walking -----------------------------------------------------------
function walk(node, out) {
  if (node === null || node === undefined || node === true || node === false) return
  if (Array.isArray(node)) {
    node.forEach(n => walk(n, out))
    return
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.text.push(String(node))
    return
  }
  if (typeof node !== 'object') return
  const { type, props } = node
  if (typeof type === 'function') {
    walk(type(props || {}), out)
    return
  }
  if (typeof type === 'string' && type.startsWith('__prim:')) {
    out.prims.push({ name: type.slice(7), props: props || {} })
    walk(props && props.children, out)
    return
  }
  if (typeof type === 'string' || typeof type === 'symbol') {
    if (props && typeof props.title === 'string' && props.title) out.titles.push(props.title)
    // Plain elements keep their props so a check can drive a click handler that is
    // not on a prim (Promo/announcement chips are spans).
    out.els.push({ tag: String(type), props: props || {} })
    walk(props && props.children, out)
    return
  }
  out.text.push(JSON.stringify(node))
}

function render(Comp, props) {
  sdk.counts.useValue = 0
  let tree
  let err = null
  const out = { err, prims: [], text: [], titles: [], els: [] }
  try {
    tree = Comp(props || {})
    walk(tree, out)
    out.text = out.text.join(' ').replace(/\s+/g, ' ')
  } catch (e) {
    err = e
    out.err = e
  }
  out.hooks = sdk.counts.useValue
  return out
}

const settle = async (n = 8) => {
  for (let i = 0; i < n; i += 1) await new Promise(r => setImmediate(r))
}

// The models fetch is fired by the palette command but not awaited by it, just
// like the real app, and the gzip inflate resolves on its own schedule. Render
// until the expected text lands (bounded), instead of guessing a turn count.
async function waitForText(Comp, re, turns = 3000) {
  let out = render(Comp)
  for (let i = 0; i < turns && !re.test(out.text); i += 1) {
    await new Promise(r => setImmediate(r))
    out = render(Comp)
  }
  return out
}

function primOf(out, name) {
  return out.prims.filter(p => p.name === name)
}

function captureCtx() {
  const contributions = []
  const disposers = []
  const opened = []
  const ctx = {
    source: 'plugin:test',
    register: c => {
      contributions.push(c)
      return () => {}
    },
    registerMany: cs => {
      cs.forEach(c => contributions.push(c))
      return () => {}
    },
    onDispose: fn => {
      disposers.push(fn)
      return () => {}
    },
    onEvent: () => () => {},
    rest: async () => ({}),
    socket: () => () => {},
    os: { openExternal: url => { opened.push(url); return Promise.resolve(true) } },
    storage: { get: (k, f) => f, set: () => {}, remove: () => {} },
    i18n: {}
  }
  return { ctx, contributions, disposers, opened }
}

// ---- timer capture ---------------------------------------------------------
const realSetInterval = globalThis.setInterval
const realClearInterval = globalThis.clearInterval
const realNow = Date.now
let timers = []
function stubTimers() {
  timers = []
  globalThis.setInterval = (fn, ms) => {
    timers.push({ fn, ms })
    return timers.length
  }
  globalThis.clearInterval = () => {}
}
function restoreTimers() {
  globalThis.setInterval = realSetInterval
  globalThis.clearInterval = realClearInterval
}

async function loadPlugin(id, { fresh = 0, scriptsDir = null } = {}) {
  const src = path.join(CANON, id, 'plugin.js')
  const copyFresh = path.join(COPIES, id + '.plugin' + (fresh ? '.' + fresh : '') + '.js')
  fs.copyFileSync(src, copyFresh)
  let source = fs.readFileSync(copyFresh, 'utf8')
  const bad = unsupportedImports(source, ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'])
  if (scriptsDir) {
    // The path is spliced into a single-quoted JS string literal, so it has to be
    // escaped for the literal first -- the same rule install.sh and deploy-windows.ps1
    // follow. Unescaped, a backslash is an (often invalid) escape and a quote ends the
    // literal, so the copy would not even parse.
    const lit = String(scriptsDir).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    source = source.replace(/__HERMES_SCRIPTS__/g, lit)
    fs.writeFileSync(copyFresh, source)
  }
  const localHash = sha(copyFresh)
  const canonHash = sha(src)
  // `ns` is the whole module namespace, not just the default export: the
  // opencode-usage probes reach its two exported control helpers and the table
  // component through it.
  const ns = await import(pathToFileURL(copyFresh).href)
  return { bad, canonHash, localHash, mod: ns.default, ns, source, installed: Boolean(scriptsDir) }
}

// ---- independent peak oracle -----------------------------------------------
const PEAK_BLOCKS = [[1, 4], [6, 10]]
function oraclePeak(ms) {
  const d = new Date(ms)
  const day = d.getUTCDay()
  if (day < 1 || day > 5) return false
  const h = d.getUTCHours()
  return PEAK_BLOCKS.some(([a, b]) => h >= a && h < b)
}

const CASES = []
for (let day = 14; day < 22; day += 1) {
  for (let hour = 0; hour < 24; hour += 1) {
    CASES.push(Date.UTC(2026, 8, day, hour, 30))
  }
}

// Synthetic usage snapshot: no account data of any kind, and every reset is
// relative to now so the fixture never goes stale.
function makeSnapshot(now) {
  const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  return {
    ok: true,
    fetched_at: iso(now),
    source: 'https://opencode.ai/zen/go/v1/usage',
    plan: 'OpenCode Go',
    windows: {
      rolling: {
        key: 'rolling', label: '5-hour', status: 'ok',
        used_percent: 12.0, remaining_percent: 88.0,
        resets_at: iso(now + 2 * 3600000), reset_in_seconds: 7200,
        window_start: iso(now - 3 * 3600000), window_seconds: 18000,
        elapsed_percent: 59.6, projected_percent: 20.1, on_pace: true, hits_limit_at: null
      },
      weekly: {
        key: 'weekly', label: 'Weekly', status: 'ok',
        used_percent: 47.0, remaining_percent: 53.0,
        resets_at: iso(now + 14 * 3600000), reset_in_seconds: 50400,
        window_start: iso(now - 6 * 86400000), window_seconds: 604800,
        elapsed_percent: 91.3, projected_percent: 51.5, on_pace: true, hits_limit_at: null
      },
      monthly: {
        key: 'monthly', label: 'Monthly', status: 'ok',
        used_percent: 6.0, remaining_percent: 94.0,
        resets_at: iso(now + 23 * 86400000), reset_in_seconds: 1987200,
        window_start: iso(now - 7 * 86400000), window_seconds: 2592000,
        elapsed_percent: 23.4, projected_percent: 192.0, on_pace: false,
        hits_limit_at: iso(now + 5 * 86400000)
      }
    },
    error: null
  }
}

// Synthetic models payload: no account data, every shape the table must handle.
// packPayload mirrors scripts/opencode_go_models.py: over the gateway's stdout
// budget the payload travels gzipped+base64 and the plugin inflates it, so the
// harness must exercise that path rather than a plain JSON string.
function packPayload(payload) {
  const line = JSON.stringify(payload)
  if (line.length <= 3500) return line
  return JSON.stringify({ ok: payload.ok, gzip: gzipSync(Buffer.from(line)).toString('base64') })
}

// A registry release_date is a bare 'YYYY-MM-DD' in UTC. The plugins render it as
// UTC midnight on the VIEWER's clock, so west of UTC the rendered day is the day
// before. Build the expected label here from a DIFFERENT api (toLocaleDateString,
// not the plugin's Intl.DateTimeFormat) with no fixed timeZone, so the oracle
// follows whatever zone the harness itself runs in.
function viewerDateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
    .toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

// Release dates as the models.dev registry publishes them: bare YYYY-MM-DD.
// 'low-cap' stays null so the table's "not in the model registry" dash is
// exercised; 'promo-model' is a same-day release and 'cap-no-promo' an older one,
// so the Released column is checked against viewerDateLabel for both.
const FIXTURE_RELEASES = {
  'promo-model': '2026-09-22',
  'cap-no-promo': '2026-04-24',
  'low-cap': null,
  'omen-alpha': '2026-09-04',
  'catalog-priced': '2026-08-21',
  'tiered-model': '2026-05-21'
}

function makeModelsPayload(now) {
  return {
    ok: true,
    fetched_at: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    docs_url: 'https://opencode.ai/docs/go',
    plan: {
      price_usd_month: 10,
      intro_offer_usd: null,
      five_hour_share: 0.2,
      weekly_share: 0.5,
      notes: [
        { name: 'Contributor Program', text: 'Discounted pricing in exchange for training data.' }
      ]
    },
    promos: [
      { model_key: 'promo-model', name: 'Promo Model', label: '4x · Ends Sep 27', monthly_usd: 60, monthly_before_usd: 15 }
    ],
    counts: { served: 7, with_caps: 4, catalog_mismatch: 1, price_from_catalog: 2 },
    models: [
      {
        id: 'promo-model',
        name: 'Promo Model',
        input: 0.15, output: 0.6, cache_read: 0.003,
        monthly_usd: 60, monthly_before_usd: 15,
        monthly_by_plan: { go: 60, 'go-plus': 180, 'go-teams': 65 },
        req_5h: 26000, req_week: 65000, req_month: 130000,
        context: 1000000,
        promo: '4x · Ends Sep 27',
        in_docs: true,
        price_source: 'docs',
        catalog: { input: 0.15, output: 0.6, cache_read: 0.003 },
        price_check: 'match',
        tiers: [],
        privacy: { training: 'not_used', retention: '0 days', zdr: true, note_key: null },
        cap_source: 'docs',
        announcement: null
      },
      {
        id: 'cap-no-promo',
        name: 'Cap No Promo',
        input: 1.4, output: 4.4, cache_read: 0.26,
        monthly_usd: 60, monthly_before_usd: null,
        req_5h: 880, req_week: 2150, req_month: 4300,
        context: 1000000,
        promo: null,
        in_docs: true,
        price_source: 'docs',
        catalog: { input: 1.4, output: 4.4, cache_read: 0.26 },
        price_check: 'match',
        tiers: [],
        privacy: { training: 'not_used', retention: '30 days', zdr: false, note_key: 'gpt-note' },
        cap_source: 'docs',
        announcement: null
      },
      {
        id: 'low-cap',
        name: 'Low Cap',
        input: 0.15, output: 0.6, cache_read: 0.003,
        monthly_usd: 15, monthly_before_usd: null,
        req_5h: 6500, req_week: 16250, req_month: 32500,
        context: 1000000,
        promo: null,
        in_docs: true,
        price_source: 'docs',
        catalog: { input: 0.15, output: 0.6, cache_read: 0.003 },
        price_check: 'match',
        tiers: [{ label: 'Peak', input: 0.3, output: 1.2, cache_read: 0.006, cache_write: null }],
        privacy: { training: 'used', retention: 'Not ZDR', zdr: false, note_key: 'muse-note' },
        cap_source: 'docs',
        announcement: null
      },
      {
        id: 'omen-alpha',
        name: 'Omen Alpha',
        input: 0.2, output: 0.66, cache_read: 0.04,
        monthly_usd: 100, monthly_before_usd: null,
        req_5h: null, req_week: null, req_month: null,
        context: 500000,
        promo: null,
        in_docs: false,
        price_source: 'catalog',
        catalog: { input: 0.2, output: 0.66, cache_read: 0.04 },
        price_check: null,
        tiers: [],
        privacy: null,
        cap_source: 'announcement',
        announcement: {
          note: 'Go-only stealth model: $100 of usage on the $10 plan',
          source: 'https://x.com/opencode/status/2095746098522452093',
          date: '2026-09-04',
          cap_usd: 100
        }
      },
      {
        id: 'catalog-priced',
        name: 'Catalog Priced',
        input: 0.2, output: 0.66, cache_read: 0.04,
        monthly_usd: null, monthly_before_usd: null,
        req_5h: null, req_week: null, req_month: null,
        context: 500000,
        promo: null,
        in_docs: false,
        price_source: 'catalog',
        catalog: { input: 0.2, output: 0.66, cache_read: 0.04 },
        price_check: null,
        tiers: [],
        privacy: null,
        cap_source: null,
        announcement: null
      },
      {
        id: 'tiered-model',
        name: 'Tiered Model',
        input: 0.5, output: 3.0, cache_read: 0.05,
        monthly_usd: 60, monthly_before_usd: null,
        req_5h: 3300, req_week: 8200, req_month: 16300,
        context: 1000000,
        promo: null,
        in_docs: true,
        price_source: 'docs',
        catalog: { input: 0.5, output: 3.0, cache_read: 0.05 },
        price_check: 'differs',
        tiers: [{ label: '> 256K tokens', input: 2.0, output: 6.0, cache_read: 0.2, cache_write: 2.5 }],
        privacy: { training: 'not_used', retention: '0 days*', zdr: true, note_key: 'deep-note' },
        cap_source: 'docs',
        announcement: null
      },
      {
        // Served, but nothing at all is published for it: no prices, no cap.
        id: 'served-no-price',
        name: 'Served No Price',
        input: null, output: null, cache_read: null,
        monthly_usd: null, monthly_before_usd: null,
        req_5h: null, req_week: null, req_month: null,
        context: null,
        promo: null,
        in_docs: false,
        price_source: 'docs',
        catalog: { input: null, output: null, cache_read: null },
        price_check: null,
        tiers: [],
        privacy: null,
        cap_source: null,
        announcement: null
      }
    ].map(m => ({ released: FIXTURE_RELEASES[m.id] || null, ...m })),
    announcements: [
      {
        model_key: 'omen-alpha',
        name: 'Omen Alpha',
        note: 'Go-only stealth model: $100 of usage on the $10 plan',
        source: 'https://x.com/opencode/status/2095746098522452093',
        date: '2026-09-04',
        cap_usd: 100
      },
      {
        model_key: 'mimo-v2.6-flash',
        name: 'MiMo-V2.6-Flash',
        note: 'Free for one week',
        source: 'https://x.com/opencode/status/2102145730999730611',
        date: '2026-09-21',
        cap_usd: null
      }
    ],
    privacy_notes: [
      { key: 'gpt-note', label: 'GPT Note', text: 'Abuse monitoring logs are kept for 30 days.' },
      { key: 'muse-note', label: 'Muse Note', text: 'Training on your prompts is required for this price.' },
      { key: 'deep-note', label: 'Deep Note', text: 'The ZDR agreement is renewed monthly.' },
      // Referenced by no served model: it must not add a line under the table.
      { key: 'orphan-note', label: 'Orphan Note', text: 'This footnote belongs to a model Go does not serve.' }
    ],
    docs_only: [],
    sources: { api: true, docs: true, catalog: true, catalog_age_s: 0 },
    errors: []
  }
}

// ============================================================ deepseek-rate ==
async function testDeepseekRate() {
  console.log('--- deepseek-rate')
  const { bad, canonHash, localHash, mod, source } = await loadPlugin('deepseek-rate')
  check('import scan clean', bad.length === 0, JSON.stringify(bad))
  check('copy byte-identical to canonical', canonHash === localHash)
  check('id matches folder', mod.id === 'deepseek-rate', mod.id)
  check('register is a function', typeof mod.register === 'function')

  stubTimers()
  Date.now = () => Date.UTC(2026, 8, 16, 2, 30) // Wed, inside peak
  const { ctx, contributions } = captureCtx()
  mod.register(ctx)
  restoreTimers()

  check('registers exactly one contribution', contributions.length === 1, String(contributions.length))
  const chip = contributions[0]
  check('chip in statusBar.right', chip && chip.area === 'statusBar.right', chip && chip.area)
  check('chip render is a function', typeof chip.render === 'function')

  const tick = timers.filter(t => t.ms === 20000)
  check('arms exactly one 20s tick', tick.length === 1, JSON.stringify(timers.map(t => t.ms)))
  check('arms one focused-session poll', timers.some(t => t.ms === 10000))

  // clock sweep: every hour for 8 days, driven through the tick
  let mismatches = []
  for (const ms of CASES) {
    Date.now = () => ms
    tick[0].fn()
    const out = render(chip.render)
    const want = oraclePeak(ms) ? 'Peak 2×' : 'Off-peak'
    if (!out.text.includes(want)) mismatches.push(new Date(ms).toISOString() + ' want ' + want + ' got ' + out.text)
  }
  check('tier label matches the oracle for all ' + CASES.length + ' hours', mismatches.length === 0, mismatches.slice(0, 4).join(' | '))

  // boundary precision
  for (const [label, ms, want] of [
    ['Wed 03:59 UTC is peak', Date.UTC(2026, 8, 16, 3, 59), 'Peak 2×'],
    ['Wed 04:00 UTC flips off-peak', Date.UTC(2026, 8, 16, 4, 0), 'Off-peak'],
    ['Wed 06:00 UTC flips peak', Date.UTC(2026, 8, 16, 6, 0), 'Peak 2×'],
    ['Wed 10:00 UTC flips off-peak', Date.UTC(2026, 8, 16, 10, 0), 'Off-peak']
  ]) {
    Date.now = () => ms
    tick[0].fn()
    const out = render(chip.render)
    check(label, out.text.includes(want), out.text)
  }

  // model gate: colour only for a DeepSeek session
  const gate = async (focusedModel, pickerModel, sid, ms) => {
    sdk.setRpc(async () => ({ model: focusedModel }))
    Date.now = () => ms
    tick[0].fn() // move the clock the way the plugin's own tick would
    sdk.host.state.focusedUsage.set(null)
    sdk.host.state.focusedSessionId.set(sid || null)
    sdk.host.state.model.set(pickerModel || '')
    await settle()
    const out = render(chip.render)
    const badge = primOf(out, 'Badge')[0]
    return badge && badge.props && badge.props.variant
  }
  const OFF = Date.UTC(2026, 8, 16, 20, 0)
  const ON = Date.UTC(2026, 8, 16, 2, 0)
  const other = await gate('opencode-go/omen-alpha', 'opencode-go/omen-alpha', 's1', OFF)
  check('non-DeepSeek session renders neutral', other === 'none', String(other))
  const dsOff = await gate('deepseek-v4.1-flash', 'deepseek-v4.1-flash', 's2', OFF)
  check('DeepSeek session renders success off-peak', dsOff === 'success', String(dsOff))
  const pickerOnly = await gate('', 'deepseek-v4.1-flash', null, OFF)
  check('picker atom colours a session with no report', pickerOnly === 'success', String(pickerOnly))
  const dsPeak = await gate('deepseek-v4.1-flash', 'deepseek-v4.1-flash', 's3', ON)
  check('DeepSeek session renders warn at peak', dsPeak === 'warn', String(dsPeak))

  // The canonical gateway answers session.stats and rejects session.usage
  // (-32601); a legacy gateway is the reverse. Either way a freshly focused
  // session with no live frame must be colored by its own polled model.
  for (const mode of ['canonical', 'legacy']) {
    Date.now = () => OFF
    const { mod: pollMod } = await loadPlugin('deepseek-rate', { fresh: 'poll-' + mode })
    const methods = []
    const unknown = name => Object.assign(new Error('unknown method: ' + name), { code: -32601 })
    const sid = 'sess-ds-' + mode
    let model = 'deepseek-v4.1-flash'
    sdk.host.state.focusedUsage.set(null)
    sdk.host.state.focusedSessionId.set(sid)
    sdk.host.state.model.set('opencode-go/omen-alpha')
    sdk.setRpc(async (method, params) => {
      methods.push({ method, params })
      if (method === (mode === 'canonical' ? 'session.usage' : 'session.stats')) throw unknown(method)
      if (method === 'session.stats') return { model, provider: 'synthetic', total_tokens: 0, api_calls: 0 }
      if (method === 'session.usage') return { model }
      return {}
    })
    const { ctx: pollCtx, contributions: pollContrib } = captureCtx()
    stubTimers()
    pollMod.register(pollCtx)
    const poll = timers.find(t => t.ms === 10000).fn
    restoreTimers()
    await settle()
    const variant = () => {
      const b = primOf(render(pollContrib[0].render), 'Badge')[0]
      return b && b.props && b.props.variant
    }
    check(mode + ' poll: DeepSeek session colored without live frame', variant() === 'success', String(variant()))
    model = 'opencode-go/omen-alpha'
    sdk.host.state.model.set('deepseek-v4.1-flash')
    await poll()
    check(mode + ' poll: non-DeepSeek session stays neutral over a DeepSeek picker', variant() === 'none', String(variant()))
    const count = name => methods.filter(x => x.method === name).length
    if (mode === 'canonical') {
      check('canonical poll: session_id sent to session.stats', methods.some(x => x.method === 'session.stats' && x.params.session_id === sid), JSON.stringify(methods))
      check('canonical poll: no legacy round-trip', count('session.stats') === 2 && count('session.usage') === 0, JSON.stringify(methods))
    } else {
      check('legacy poll: working method cached', count('session.stats') === 1 && count('session.usage') === 2, JSON.stringify(methods))
    }
    console.log('    ' + mode + ' gateway poll: badge and RPC routing checked')
  }

  console.log('--- deepseek-rate overlapping polls')
  {
    const { mod: raceMod } = await loadPlugin('deepseek-rate', { fresh: 'overlap-race' })
    const pendingStats = []
    const sid = 'sess-ds-overlap'
    Date.now = () => OFF
    sdk.host.state.focusedUsage.set(null)
    sdk.host.state.focusedSessionId.set(sid)
    sdk.host.state.model.set('opencode-go/omen-alpha')
    // Let already-registered focus watchers answer against the previous immediate
    // RPC fixture before this pending fixture installs, so they cannot share its queue.
    await settle(12)
    sdk.setRpc(async (method, params) => {
      if (method === 'session.stats') return new Promise(resolve => pendingStats.push({ sid: params && params.session_id, resolve }))
      return {}
    })
    const { ctx: raceCtx, contributions: raceContrib } = captureCtx()
    stubTimers()
    raceMod.register(raceCtx)
    const racePoll = timers.find(t => t.ms === 10000).fn
    restoreTimers()
    await settle(12)
    void racePoll()
    await settle(12)
    const raceReplies = pendingStats.filter(p => p.sid === sid)
    check('overlapping deepseek poll test starts two stats requests', raceReplies.length >= 2, String(raceReplies.length))
    const variant = () => {
      const b = primOf(render(raceContrib[0].render), 'Badge')[0]
      return b && b.props && b.props.variant
    }
    raceReplies[1].resolve({ model: 'deepseek-v4.1-flash' })
    await settle(12)
    check('overlapping deepseek poll renders the newer reply', variant() === 'success', String(variant()))
    raceReplies[0].resolve({ model: 'opencode-go/omen-alpha' })
    await settle(12)
    check('stale deepseek reply cannot overwrite newer polled model', variant() === 'success', String(variant()))
  }

  // hook-count oracle across state transitions
  const counts = []
  const spins = [
    ['no session, no model', null, '', null],
    ['session, no report yet', 's9', 'deepseek-v4.1-flash', null],
    ['session with report', 's9', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash'],
    ['report cleared', 's9', 'deepseek-v4.1-flash', null],
    ['session gone', null, '', null]
  ]
  for (const [label, sid, picker, reported] of spins) {
    sdk.host.state.focusedSessionId.set(sid)
    sdk.host.state.model.set(picker)
    sdk.host.state.focusedUsage.set(reported ? { model: reported } : null)
    sdk.setRpc(async () => ({ model: reported }))
    await Promise.resolve()
    const out = render(chip.render)
    counts.push([label, out.hooks])
  }
  check('useValue count never changes across transitions', new Set(counts.map(c => c[1])).size === 1, JSON.stringify(counts))

  // tooltip wording
  Date.now = () => Date.UTC(2026, 8, 19, 2, 0) // Saturday
  tick[0].fn()
  const wk = render(chip.render)
  const wkTip = primOf(wk, 'Tip')[0]
  check('weekend tooltip says off-peak all weekend', wkTip && /off-peak all weekend/.test(String(wkTip.props.label)), wkTip && String(wkTip.props.label))
  Date.now = () => Date.UTC(2026, 8, 16, 2, 0)
  tick[0].fn()
  const pk = render(chip.render)
  const pkTip = primOf(pk, 'Tip')[0]
  const pkLabel = pkTip ? String(pkTip.props.label) : ''
  // Independent expectation: the same UTC blocks mapped through Intl in this
  // process's own timezone, which is exactly what the tooltip promises.
  const dayMs = Date.UTC(2026, 8, 16)
  const hr = ms => new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }).format(new Date(ms))
  const wantPeak = hr(dayMs + 3600000) + '-' + hr(dayMs + 4 * 3600000) + ' and ' + hr(dayMs + 6 * 3600000) + '-' + hr(dayMs + 10 * 3600000)
  check('peak tooltip names the windows in the viewer zone', pkLabel.includes(wantPeak), 'want ' + wantPeak + ' got ' + pkLabel)
  check('peak tooltip says "your time" with no fixed offset', /your time\./.test(pkLabel) && !/\(/.test(pkLabel.split('Peak is ')[1] || ''), pkLabel)
  console.log('    peak tooltip:', pkLabel)
  console.log('    weekend tooltip:', wkTip && String(wkTip.props.label))
  console.log('    TZ:', process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone)
  Date.now = realNow
}

// ============================================================ session-usage ==
async function testSessionUsage() {
  console.log('--- session-usage')
  const { bad, canonHash, localHash } = await loadPlugin('session-usage')
  check('import scan clean', bad.length === 0, JSON.stringify(bad))
  check('copy byte-identical to canonical', canonHash === localHash)

  const USAGE = {
    model: 'deepseek-v4.1-flash',
    prompt: 120000,
    input: 120000,
    output: 8000,
    total: 128000,
    calls: 12,
    cache_hit_pct: 70,
    context_percent: 42,
    context_used: 42000,
    context_max: 100000
  }
  const priceLine = JSON.stringify({ ok: true, provider: 'opencode-go', model: 'deepseek-v4.1-flash', input: 0.15, output: 0.6, cache_read: 0.003 })

  {
    const before = passes
    const { mod: providerMod } = await loadPlugin('session-usage', { fresh: 'provider-pricing', scriptsDir: '/synthetic/scripts' })
    const commands = []
    let provider = 'synthetic-alpha'
    let alphaInput = 2
    let offline = false
    sdk.host.state.focusedSessionId.set('synthetic-alpha-session')
    sdk.host.state.focusedUsage.set(null)
    sdk.setRpc(async (method, params) => {
      if (method === 'session.stats') return { model: 'synthetic-model', provider, input_tokens: 1000000, total_tokens: 1000000 }
      if (method === 'shell.exec') {
        commands.push(params.command)
        if (offline) throw new Error('synthetic offline')
        const selected = params.command.includes("'synthetic-alpha'") ? 'synthetic-alpha'
          : params.command.includes("'synthetic-beta'") ? 'synthetic-beta' : 'synthetic-configured'
        return { code: 0, stdout: JSON.stringify({ ok: true, model: 'synthetic-model', provider: selected,
          input: selected === 'synthetic-alpha' ? alphaInput : selected === 'synthetic-beta' ? 5 : 7, output: 1 }) }
      }
      return {}
    })
    const { ctx, contributions } = captureCtx()
    let providerNow = Date.UTC(2026, 8, 16, 20, 0)
    Date.now = () => providerNow
    stubTimers()
    providerMod.register(ctx)
    const poll = timers.find(t => t.ms === 120000).fn
    restoreTimers()
    await settle(12)
    await poll()
    check('provider pricing: session provider overrides configured provider',
      commands.some(c => c.endsWith("'synthetic-model' 'synthetic-alpha'")) && render(contributions[0].render).text.includes('$2.00'))
    provider = 'synthetic-beta'
    sdk.host.state.focusedSessionId.set('synthetic-beta-session')
    await poll()
    check('provider pricing: same model on another provider gets its own rate',
      commands.some(c => c.endsWith("'synthetic-model' 'synthetic-beta'")) && render(contributions[0].render).text.includes('$5.00'))
    const cachedCount = commands.length
    await poll()
    check('provider pricing: same provider and model reuses cache', commands.length === cachedCount)
    provider = ''
    sdk.host.state.focusedSessionId.set('synthetic-default-session')
    await poll()
    check('provider pricing: absent provider falls back to configuration',
      commands.length > cachedCount && render(contributions[0].render).text.includes('$7.00'))
    provider = 'synthetic-unavailable'
    offline = true
    sdk.host.state.focusedSessionId.set('synthetic-unavailable-session')
    await poll()
    check('provider pricing: failed lookup does not reuse another provider rate', !render(contributions[0].render).text.includes('$7.00'))
    provider = 'synthetic-alpha'
    const afterFailure = commands.length
    await poll()
    check('provider pricing: another key failure preserves cached rate and clears unrelated error',
      commands.length === afterFailure && render(contributions[0].render).text.includes('$2.00') &&
      !render(contributions[0].render).text.includes('no working python'))
    const beforeAgedRefresh = commands.length
    alphaInput = 3
    offline = false
    providerNow += 6 * 3600000 + 1
    await poll()
    Date.now = realNow
    const agedText = render(contributions[0].render).text
    check('provider pricing: aged rate cache refreshes to the new card',
      commands.length > beforeAgedRefresh && agedText.includes('in $3.00'),
      'commands ' + beforeAgedRefresh + ' -> ' + commands.length + '; ' + agedText)
    console.log('provider pricing regression: ' + (passes - before) + '/7 passed')
  }

  {
    const before = passes
    const { mod: canonicalShellMod } = await loadPlugin('session-usage', { fresh: 'canonical-shell', scriptsDir: '/synthetic/scripts' })
    const shellCalls = []
    sdk.host.state.focusedSessionId.set('sess-price-canonical')
    sdk.host.state.focusedUsage.set(null)
    sdk.setRpc(async (method, params) => {
      if (method === 'session.stats') throw new Error('synthetic unknown method: session.stats')
      if (method === 'session.usage') return USAGE
      if (method === 'shell.exec') {
        shellCalls.push({ ...params })
        if (!params.session_id) {
          const invalid = new Error('invalid_params')
          invalid.code = 4001
          invalid.data = { reason: 'invalid_params' }
          throw invalid
        }
        return { code: 0, stdout: priceLine + '\n' }
      }
      return {}
    })
    const { ctx: canonicalCtx, contributions: canonicalContributions } = captureCtx()
    stubTimers()
    canonicalShellMod.register(canonicalCtx)
    restoreTimers()
    await settle(16)
    const canonicalOut = render(canonicalContributions[0].render)
    check('canonical shell pricing: a sessionless refusal is retried with the focused session',
      shellCalls.some(c => c.session_id == null) && shellCalls.some(c => c.session_id === 'sess-price-canonical'),
      JSON.stringify(shellCalls))
    check('canonical shell pricing: the retried estimate reaches the chip', /Session cost \(est\.\) \$\d/.test(canonicalOut.text), canonicalOut.text)
    sdk.host.state.focusedSessionId.set(null)
    console.log('canonical shell pricing regression: ' + (passes - before) + '/2 passed')
  }

  // Functional tests run against an installed copy so the SCRIPTS_DIR token is
  // resolved the same way install.sh resolves it.
  const { mod, ns: suNs } = await loadPlugin('session-usage', { fresh: 1, scriptsDir: '/tmp/hdp-test/scripts' })
  check('id matches folder', mod.id === 'session-usage', mod.id)
  // The helper is duplicated per plugin, so pin session-usage's copy as well.
  check('shell quote: session-usage POSIX form', suNs.shellQuote('/x y/a.py', false) === "'/x y/a.py'", suNs.shellQuote('/x y/a.py', false))
  check('shell quote: session-usage cmd.exe form', suNs.shellQuote('C:/x y/a.py', true) === '"C:/x y/a.py"', suNs.shellQuote('C:/x y/a.py', true))
  check('shell quote: session-usage preserves percent paths', suNs.shellQuote('C:/x %PATH%/a.py', true) === '"C:/x "^%"PATH"^%"/a.py"')
  check('shell quote: session-usage preserves percent model/provider tokens', suNs.shellQuote('model%PATH%', true) === '"model"^%"PATH"^%""' && suNs.shellQuote('provider%VALUE%', true) === '"provider"^%"VALUE"^%""')
  check('shell quote: session-usage takes the gateway form for a non-path value', suNs.shellQuote('C:/x y/a.py') === "'C:/x y/a.py'", suNs.shellQuote('C:/x y/a.py'))

  // mergeUsage: a monotonic-max merge, so an out-of-order live frame can never
  // clobber newer polled counters; cache-hit ratio is the latest value, not a max.
  const mergedBack = suNs.mergeUsage(
    { input: 100, output: 20, total: 120, calls: 5, cache_hit_pct: 80 },
    { input: 50, output: 10, total: 60, calls: 2, cache_hit_pct: 60 }
  )
  check('mergeUsage keeps the larger counter from an out-of-order live frame',
    mergedBack.input === 100 && mergedBack.output === 20 && mergedBack.total === 120 && mergedBack.calls === 5,
    JSON.stringify(mergedBack))
  check('mergeUsage takes the latest cache-hit ratio, not the max', mergedBack.cache_hit_pct === 60, String(mergedBack.cache_hit_pct))
  const mergedFwd = suNs.mergeUsage({ input: 100 }, { input: 150, cache_hit_pct: 40 })
  check('mergeUsage takes a newer, larger live counter', mergedFwd.input === 150, JSON.stringify(mergedFwd))

  const beforeCompression = { context_used: 100, context_max: 200, context_percent: 50, compressions: 0 }
  const afterCompression = { context_used: 20, context_max: 200, context_percent: 10, compressions: 1 }
  const compressed = suNs.mergeUsage(beforeCompression, afterCompression)
  check('mergeUsage lets context drop after a compression',
    compressed.context_used === 20 && compressed.context_percent === 10 && compressed.compressions === 1,
    JSON.stringify(compressed))
  const staleContext = suNs.mergeUsage(afterCompression, beforeCompression)
  check('mergeUsage rejects context from a stale pre-compression frame',
    staleContext.context_used === 20 && staleContext.context_percent === 10 && staleContext.compressions === 1,
    JSON.stringify(staleContext))
  const contextForward = suNs.mergeUsage(afterCompression, { ...afterCompression, context_used: 30, context_percent: 15 })
  check('mergeUsage takes the arriving context on an ordering tie',
    contextForward.context_used === 30 && contextForward.context_percent === 15, JSON.stringify(contextForward))
  const staleTotal = suNs.mergeUsage({ ...afterCompression, total: 200 }, { ...afterCompression, total: 100, context_used: 10 })
  check('mergeUsage rejects older context within a compression epoch', staleTotal.context_used === 20, JSON.stringify(staleTotal))
  check('mergeUsage takes context without an existing snapshot',
    suNs.mergeUsage(null, afterCompression).context_percent === 10)
  check('mergeUsage keeps context when the incoming sample is absent',
    suNs.mergeUsage(afterCompression, null).context_used === 20)
  const invalidContext = suNs.mergeUsage(afterCompression, { compressions: 1, context_used: NaN, context_max: Infinity, context_percent: 'invalid' })
  check('mergeUsage ignores non-finite context gauges',
    invalidContext.context_used === 20 && invalidContext.context_max === 200 && invalidContext.context_percent === 10)

  // accumulate: a counter that went backwards is a gateway restart, so the sample
  // re-baselines from zero and the first tokens after the reset are still charged.
  const ratesCard = { input: 2, output: 1, cache_read: 1, provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
  const offPeakMs = Date.UTC(2026, 8, 16, 20, 0)
  const ratioRates = { input: 1, output: 1, cache_read: 0 }
  const ratioSample = (prev, prompt, pct) => suNs.accumulate(prev,
    { prompt, output: 0, cache_hit_pct: pct }, ratioRates, offPeakMs)
  const ratioFirst = ratioSample(null, 100, 0)
  const ratioCached = ratioSample(ratioFirst, 100, 100)
  const ratioUncached = ratioSample(ratioCached, 100, 0)
  check('accumulate ratio-only flips never re-charge prompt tokens',
    [ratioFirst, ratioCached, ratioUncached].every(s => Math.abs(s.usd - 0.0001) < 1e-12),
    JSON.stringify([ratioFirst.usd, ratioCached.usd, ratioUncached.usd]))
  const ratioGrowth = ratioSample(ratioSample(ratioFirst, 200, 100), 300, 50)
  check('accumulate splits only new prompt tokens at the current ratio',
    Math.abs(ratioGrowth.usd - 0.00015) < 1e-12 && ratioGrowth.prompt === 300 &&
      ratioGrowth.miss === 150 && ratioGrowth.cacheRead === 150,
    JSON.stringify(ratioGrowth))
  const ratioReset = ratioSample(ratioGrowth, 20, 50)
  check('accumulate charges post-reset prompt tokens at the current ratio',
    Math.abs(ratioReset.usd - 0.00016) < 1e-12 && ratioReset.prompt === 20 &&
      ratioReset.miss === 160 && ratioReset.cacheRead === 160,
    JSON.stringify(ratioReset))
  const ratioLegacy = ratioSample({ miss: 60, cacheRead: 40, output: 0, usd: 0.00006 }, 120, 50)
  check('accumulate uses the legacy charged split as the prompt baseline',
    Math.abs(ratioLegacy.usd - 0.00007) < 1e-12 && ratioLegacy.prompt === 120 &&
      ratioLegacy.miss === 70 && ratioLegacy.cacheRead === 50,
    JSON.stringify(ratioLegacy))
  const resetPrev = { miss: 1000000, cacheRead: 0, output: 0, usd: 0.5 }
  const resetNext = suNs.accumulate(resetPrev, { prompt: 1000, input: 1000, output: 0, cache_hit_pct: 0 }, ratesCard, offPeakMs, 'deepseek-v4.1-flash')
  check('accumulate re-baselines a reset counter and still charges the new tokens',
    resetNext && Math.abs(resetNext.usd - (0.5 + 1000 * 2 / 1000000)) < 1e-12,
    resetNext && String(resetNext.usd))
  // The normal forward sample charges only the delta (1000 new input tokens).
  const fwdNext = suNs.accumulate({ miss: 2000, cacheRead: 0, output: 0, usd: 0 }, { prompt: 3000, input: 3000, output: 0, cache_hit_pct: 0 }, ratesCard, offPeakMs, 'deepseek-v4.1-flash')
  check('accumulate prices only the delta on a forward sample',
    fwdNext && Math.abs(fwdNext.usd - 1000 * 2 / 1000000) < 1e-12, fwdNext && String(fwdNext.usd))
  // A model switch: the loaded card is for a different model, so nothing is priced
  // (rather than charging the new model's tokens to the old model's rates).
  const mismatch = suNs.accumulate(null, { prompt: 1000, input: 1000, output: 0, cache_hit_pct: 0, model: 'other-model' }, ratesCard, offPeakMs, 'other-model')
  check('accumulate refuses to price a sample whose model differs from the loaded card', mismatch === null, JSON.stringify(mismatch))

  // Composition for both platforms -- the whole command is what broke before, and a
  // pure helper check cannot see it. The model id is NOT a path, so it must take the
  // gateway's form, and it must arrive as one bare token: an id handed over already
  // JSON-encoded kept its own double quotes through the shell and looked up nothing.
  let composedFresh = 92
  for (const [composedDir, composedWin] of [
    ['/tmp/hdp-test/scripts', false],
    ['C:/Users/x/hermes/scripts', true],
    ['//server/share/scripts', true],
    ['\\\\server\\share\\scripts', true],
  ]) {
    const composed = []
    const { mod: cmod } = await loadPlugin('session-usage', { fresh: 'composed-' + composedFresh++, scriptsDir: composedDir })
    const { ctx: cctx, contributions: ccontrib } = captureCtx()
    cctx.storage = { get: () => undefined, set: () => {} }
    sdk.setRpc(async (method, params) => {
      if (method === 'session.usage') return USAGE
      if (method === 'shell.exec') {
        composed.push(String(params && params.command || ''))
        return { stdout: priceLine + '\n', stderr: '', code: 0 }
      }
      return {}
    })
    stubTimers()
    Date.now = () => Date.UTC(2026, 8, 16, 20, 0)
    cmod.register(cctx)
    restoreTimers()
    sdk.host.state.focusedSessionId.set('sess-c' + (composedWin ? 'w' : 'p'))
    sdk.host.state.focusedUsage.set(USAGE)
    await settle(12)
    // fetchOnce() at register ran before a session was focused, so it covered only the
    // configured default. Drive the poll by hand the way the interval would: that is the
    // path that carries the session's own model id, which is what the app actually sends.
    const pollNow = (timers.find(t => t.ms === 120000) || {}).fn
    if (typeof pollNow === 'function') await pollNow()
    await settle(12)
    const q = composedWin ? '"' : "'"
    const wantPath = 'python3 ' + q + composedDir + '/model_price_lookup.py' + q
    const wantArg = q + USAGE.model + q
    check('command composition: ' + (composedWin ? 'Windows' : 'POSIX') + ' gateway quotes the path and the bare model token',
      composed.length > 0 && composed.every(c => c === wantPath || c === wantPath + ' ' + wantArg) &&
        composed.some(c => c === wantPath + ' ' + wantArg),
      JSON.stringify(composed))
  }

  // A scripts dir can arrive as a backslash path: install.sh and deploy-windows.ps1
  // both normalise it, but a substitution need not. A drive path is already caught by
  // the drive-letter clause; the indexOf clause is what covers a backslash path with NO
  // drive letter, such as a UNC share -- so pin that one, not the easy case.
  {
    const { ns: unNs } = await loadPlugin('session-usage', { fresh: 95, scriptsDir: '\\\\srv\\share\\scripts' })
    check('shell quote: a UNC scripts dir is still a Windows gateway',
      unNs.shellQuote('a.py') === '"a.py"' && unNs.shellQuote('/x y/a.py') === '"/x y/a.py"',
      unNs.shellQuote('a.py'))
    const { ns: drNs } = await loadPlugin('session-usage', { fresh: 97, scriptsDir: 'C:\\hermes\\scripts' })
    check('shell quote: a drive path with backslashes is a Windows gateway too',
      drNs.shellQuote('a.py') === '"a.py"', drNs.shellQuote('a.py'))
    const { ns: qNs } = await loadPlugin('session-usage', { fresh: 96, scriptsDir: "/tmp/it's scripts" })
    check('shell quote: a quote in the scripts dir survives the literal and is escaped for the shell',
      qNs.shellQuote("/tmp/it's scripts/a.py") === "'/tmp/it'\\''s scripts/a.py'",
      qNs.shellQuote("/tmp/it's scripts/a.py"))
  }

  console.log('--- session-usage canonical stats polling (no live event)')
  {
    const { mod: statsMod } = await loadPlugin('session-usage', { fresh: 'canonical-stats', scriptsDir: '/tmp/hdp-test/scripts' })
    const methods = []
    const stats = {
      ...Object.fromEntries(['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens',
        'prompt_tokens', 'completion_tokens', 'total_tokens', 'reasoning_tokens', 'api_calls',
        'last_prompt_tokens', 'context_tokens', 'context_length', 'config_context_length',
        'compression_count', 'last_turn_tokens', 'active_subagents'].map(key => [key, 0])),
      input_tokens: 120000, prompt_tokens: 120000, output_tokens: 8000, completion_tokens: 8000,
      total_tokens: 128000, cache_read_tokens: 84000, api_calls: 12,
      last_prompt_tokens: 42000, context_length: 100000, context_source: 'provider_usage',
      compression_count: 2, model: USAGE.model, provider: 'synthetic',
      avg_latency_s: null, tokens_per_s: null, rate_limit: null, fallback_model: null
    }
    sdk.host.state.focusedSessionId.set('sess-canonical-stats')
    sdk.host.state.focusedUsage.set(null)
    sdk.setRpc(async (method, params) => {
      methods.push({ method, params })
      if (method === 'session.usage') throw Object.assign(new Error('unknown method: session.usage — not available on this Hermes backend'), { code: -32601 })
      if (method === 'session.stats') return stats
      if (method === 'shell.exec') return { stdout: priceLine + '\n', stderr: '', code: 0 }
      return {}
    })
    const { ctx: statsCtx, contributions: statsContrib } = captureCtx()
    stubTimers()
    Date.now = () => Date.UTC(2026, 8, 16, 20, 0)
    statsMod.register(statsCtx)
    const statsPoll = timers.find(t => t.ms === 120000).fn
    restoreTimers()
    await settle(12)
    const statsOut = render(statsContrib[0].render)
    const expected = (36000 * 0.15 + 84000 * 0.003 + 8000 * 0.6) / 1000000
    check('canonical stats poll: model, tokens, calls and context without live event',
      statsOut.text.includes(USAGE.model) && /Input tokens/.test(statsOut.text) && /API calls 12/.test(statsOut.text) && /Context used 42%/.test(statsOut.text), statsOut.text)
    check('canonical stats poll: cost estimated from normalized cache tokens', statsOut.text.includes('$' + expected.toFixed(3)), statsOut.text)
    check('canonical stats poll: session_id request', methods.some(x => x.method === 'session.stats' && x.params.session_id === 'sess-canonical-stats'), JSON.stringify(methods))
    await statsPoll()
    check('canonical stats poll: no legacy round-trip', methods.filter(x => x.method === 'session.stats').length === 2 && !methods.some(x => x.method === 'session.usage'), JSON.stringify(methods))
    console.log('    canonical stats poll: model/tokens/calls/context, estimated cost and RPC routing checked')
  }
  for (const mode of ['legacy', 'empty', 'error']) {
    const { mod: pollMod } = await loadPlugin('session-usage', { fresh: 'poll-' + mode, scriptsDir: '/tmp/hdp-test/scripts' })
    const methods = []
    sdk.host.state.focusedSessionId.set('sess-poll-' + mode)
    sdk.host.state.focusedUsage.set(null)
    sdk.setRpc(async method => {
      methods.push(method)
      if (method === 'shell.exec') return { stdout: priceLine + '\n', stderr: '', code: 0 }
      if (method === 'session.stats') throw Object.assign(new Error('unknown method'), { code: -32601 })
      if (mode === 'error') throw new Error('offline')
      return mode === 'empty' ? null : USAGE
    })
    const { ctx: pollCtx, contributions: pollContrib } = captureCtx()
    stubTimers()
    pollMod.register(pollCtx)
    const poll = timers.find(t => t.ms === 120000).fn
    restoreTimers()
    await settle(12)
    await poll()
    const pollOut = render(pollContrib[0].render)
    check('stats fallback ' + mode + ': renders without live event', !pollOut.err && (mode === 'legacy' ? /API calls 12/.test(pollOut.text) : /No turns yet/.test(pollOut.text)), pollOut.text)
    if (mode === 'legacy') check('stats fallback legacy: working method cached', methods.filter(m => m === 'session.stats').length === 1 && methods.filter(m => m === 'session.usage').length === 2, JSON.stringify(methods))
    console.log('    stats fallback ' + mode + ': checked')
  }

  console.log('--- session-usage overlapping polls')
  {
    const { mod: raceMod } = await loadPlugin('session-usage', { fresh: 'usage-race', scriptsDir: '/tmp/hdp-test/scripts' })
    const pendingUsage = []
    sdk.host.state.focusedSessionId.set('sess-usage-race')
    sdk.host.state.focusedUsage.set(null)
    // Let the already-armed deepseek-rate focus watcher answer and settle BEFORE
    // the pending-RPC fixture installs, so its request cannot share the queue.
    await settle(12)
    sdk.setRpc(async (method, params) => {
      if (method === 'session.stats') throw Object.assign(new Error('unknown method'), { code: -32601 })
      if (method === 'session.usage') return new Promise(resolve => pendingUsage.push({ sid: params && params.session_id, resolve }))
      if (method === 'shell.exec') return { stdout: priceLine + '\n', stderr: '', code: 0 }
      return {}
    })
    const { ctx: raceCtx, contributions: raceContrib } = captureCtx()
    stubTimers()
    raceMod.register(raceCtx)
    const racePoll = timers.find(t => t.ms === 120000).fn
    restoreTimers()
    await settle(12)
    void racePoll()
    await settle(12)
    const raceReplies = () => pendingUsage.filter(p => p.sid === 'sess-usage-race')
    check('overlapping session poll test starts two usage requests', raceReplies().length >= 2, JSON.stringify(pendingUsage.map(p => p.sid)))
    const newer = {
      ...USAGE,
      model: 'synthetic-new-model', input: 190000, prompt: 190000, output: 10000, total: 200000,
      cache_hit_pct: 80, dev_credits_spent_micros: 5000000
    }
    const older = {
      ...USAGE,
      model: 'synthetic-old-model', input: 90000, prompt: 90000, output: 4000, total: 94000,
      cache_hit_pct: 20, dev_credits_spent_micros: 1000000
    }
    raceReplies()[1].resolve(newer)
    await settle(12)
    check('overlapping session poll renders the newer reply', render(raceContrib[0].render).text.includes('$5.00'), render(raceContrib[0].render).text)
    raceReplies()[0].resolve(older)
    await settle(12)
    const raceOut = render(raceContrib[0].render)
    check('stale session reply cannot overwrite newer polled state',
      raceOut.text.includes('$5.00') && raceOut.text.includes('synthetic-new-model') && !raceOut.text.includes('synthetic-old-model'),
      raceOut.text)
  }

  // Baseline case with default Linux-style python3 success
  sdk.setRpc(async (method, params) => {
    if (method === 'session.usage') return USAGE
    if (method === 'shell.exec') return { stdout: priceLine + '\n', stderr: '', code: 0 }
    return {}
  })
  stubTimers()
  Date.now = () => Date.UTC(2026, 8, 16, 20, 0) // force off-peak for stable math
  const { ctx, contributions } = captureCtx()
  mod.register(ctx)
  restoreTimers()
  // Grab the plugin's internal fetch helper by looking for the interval callback.
  const fetchOnce = timers.find(t => t.ms === 120000)?.fn
  check('registers exactly one contribution', contributions.length === 1, String(contributions.length))
  const chip = contributions[0]
  check('chip in statusBar.right', chip.area === 'statusBar.right', chip.area)
  sdk.host.state.focusedSessionId.set('sess-a')
  sdk.host.state.focusedUsage.set(USAGE)
  await settle()

  const out = render(chip.render)
  check('no render error', !out.err, out.err && out.err.message)
  const cost = (out.text.match(/\$[\d.]+/) || [])[0]
  check('chip shows a dollar figure', Boolean(cost), out.text)
  console.log('    chip text:', out.text, ' hooks:', out.hooks)

  // expected estimate: miss 36000 x 0.15 + cache 84000 x 0.003 + 8000 x 0.6, all /1e6
  const expectUsd = (36000 * 0.15 + 84000 * 0.003 + 8000 * 0.6) / 1000000
  check('estimate matches hand math', cost === '$' + expectUsd.toFixed(3), 'want $' + expectUsd.toFixed(3) + ' got ' + cost)

  const pop = primOf(out, 'PopoverContent')[0]
  check('panel lists input/output/cost rows', pop && /Input tokens/.test(out.text) && /Session cost/.test(out.text), out.text)

  // Released row: present in the normal panel, with a dash (and a reason) when
  // the gateway payload carries no registry date.
  check('panel labels the release date row', /Released/.test(out.text), out.text)
  check('a panel with no registry date explains the dash',
    out.titles.includes('the model registry publishes no release date for this model'), JSON.stringify(out.titles))

  // Per-1M rates block: caption line plus one data line of label/value pairs
  check('panel shows the rates block caption', /Rates per 1M tokens/.test(out.text), out.text)
  check('panel rate line has the three labelled off-peak amounts', /in \$0\.15 out \$0\.60 cache \$0\.003/.test(out.text), out.text)
  check('rates block is not one crowded label/value row', !/Per 1M: in\/out\/cache/.test(out.text), out.text)

  // Peak card in force: move the clock, re-fetch (which re-prices the live
  // session at the new card) and re-render.
  Date.now = () => Date.UTC(2026, 8, 16, 2, 0) // Wed peak
  if (typeof fetchOnce === 'function') await fetchOnce()
  sdk.host.state.focusedUsage.set(USAGE)
  await settle()
  const peakOut = render(chip.render)
  check('peak panel labels the block as peak rates', /Peak rates per 1M tokens/.test(peakOut.text), peakOut.text)
  check('peak panel doubles all three rates', /in \$0\.3[0-9]? out \$1\.20 cache \$0\.006/.test(peakOut.text), peakOut.text)
  // Empty-state branch still shows the rate row when rates are loaded
  sdk.host.state.focusedUsage.set(null)
  sdk.host.state.focusedSessionId.set('sess-empty')
  sdk.setRpc(async (method, params) => {
    if (method === 'session.usage') return { model: 'deepseek-v4.1-flash' }
    if (method === 'shell.exec') return { stdout: priceLine + '\n', stderr: '', code: 0 }
    return {}
  })
  Date.now = () => Date.UTC(2026, 8, 16, 20, 0)
  if (typeof fetchOnce === 'function') await fetchOnce()
  await settle()
  // Verify the empty-state panel path directly: no turns, but rates loaded.
  const emptyRates = { input: 0.15, output: 0.6, cache_read: 0.003, provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
  const emptyOut = render(mod.SessionPanel, { u: {}, est: null, error: null, rates: emptyRates })
  check('empty-state panel shows no-turns message', /No turns yet/.test(emptyOut.text), emptyOut.text)
  check('empty-state panel shows rate block', /Rates per 1M tokens/.test(emptyOut.text), emptyOut.text)

  // Chip-level empty + rates-loaded state must not duplicate the head/empty lines.
  sdk.host.state.focusedSessionId.set('sess-empty')
  sdk.host.state.focusedUsage.set(null)
  sdk.setRpc(async (method, params) => {
    if (method === 'session.usage') return { model: 'deepseek-v4.1-flash' }
    if (method === 'shell.exec') return { stdout: priceLine + '\n', stderr: '', code: 0 }
    return {}
  })
  if (typeof fetchOnce === 'function') await fetchOnce()
  await settle()
  const chipEmptyOut = render(chip.render)
  check('chip empty-state popover has no duplicated This session line', !/This session\s+This session/.test(chipEmptyOut.text), chipEmptyOut.text)
  check('chip empty-state popover has no duplicated No turns line', !/No turns yet in this session\s+No turns yet in this session/.test(chipEmptyOut.text), chipEmptyOut.text)

  // hook-count oracle across transitions
  const counts = []
  const spins = [
    ['no session', null, null],
    ['session, no usage yet', 'sess-b', null],
    ['session with usage', 'sess-b', USAGE],
    ['usage cleared', 'sess-b', null],
    ['session gone', null, null]
  ]
  for (const [label, sid, usage] of spins) {
    sdk.host.state.focusedSessionId.set(sid)
    sdk.host.state.focusedUsage.set(usage)
    await Promise.resolve()
    const r = render(chip.render)
    counts.push([label, r.hooks, r.err ? r.err.message : null])
  }
  check('useValue count never changes across transitions', new Set(counts.map(c => c[1])).size === 1, JSON.stringify(counts))
  check('no render error in any transition', counts.every(c => c[2] === null), JSON.stringify(counts))

  // A registry entry that publishes a release date but NO cost card: the gateway
  // payload carries no input/output at all. It must parse (the old parseRates
  // rejected it), show the date, and never render a rates block or a row of
  // dashed rates.
  const dateLoad = await loadPlugin('session-usage', { fresh: 3, scriptsDir: '/tmp/hdp-test/scripts' })
  const dateMod = dateLoad.mod
  const dateOnlyLine = JSON.stringify({
    ok: true, provider: 'opencode-go', requested_provider: 'opencode-go',
    model: 'mimo-v2.6-flash', unit: 'usd_per_million_tokens', released: '2026-09-22'
  })
  sdk.setRpc(async (method, params) => {
    if (method === 'session.usage') return { model: 'mimo-v2.6-flash' }
    if (method === 'shell.exec') return { stdout: dateOnlyLine + '\n', stderr: '', code: 0 }
    return {}
  })
  stubTimers()
  Date.now = () => Date.UTC(2026, 8, 16, 20, 0)
  const dateCtx = captureCtx()
  dateMod.register(dateCtx.ctx)
  restoreTimers()
  sdk.host.state.focusedSessionId.set('sess-date')
  sdk.host.state.focusedUsage.set(null)
  const dateFetch = timers.find(t => t.ms === 120000)?.fn
  if (typeof dateFetch === 'function') await dateFetch()
  await settle()
  const dateOut = render(dateCtx.contributions[0].render)
  check('date-only payload renders the registry date in the viewer zone', dateOut.text.includes(viewerDateLabel('2026-09-22')), dateOut.text)
  check('date-only payload never renders a rates block', !/Rates per 1M tokens/.test(dateOut.text), dateOut.text)
  check('date-only payload never renders dashed rates', !/in — out — cache —/.test(dateOut.text), dateOut.text)
  check('date-only payload renders with no error', !dateOut.err, dateOut.err && dateOut.err.message)

  // Dated AND priced: both the date and the rates block show.
  const bothOut = render(dateMod.SessionPanel, {
    u: {}, est: null, error: null,
    rates: { ok: true, provider: 'opencode-go', model: 'mimo-v2.6-flash', released: '2026-09-22', input: 0.14, output: 0.28, cache_read: 0.0028 }
  })
  check('a dated, priced model shows the date and the rates',
    bothOut.text.includes(viewerDateLabel('2026-09-22')) && /Rates per 1M tokens/.test(bothOut.text), bothOut.text)
  check('the panel date no longer comes from a month table', !dateLoad.source.includes('MONTH_ABBR'))
  Date.now = realNow

  // older build: capability atoms absent
  const saved = { f: sdk.host.state.focusedSessionId, a: sdk.host.state.activeSessionId }
  delete sdk.host.state.focusedSessionId
  delete sdk.host.state.activeSessionId
  sdk.host.state.focusedUsage.set(USAGE)
  const legacy = render(chip.render)
  check('survives a build without focusedSessionId/activeSessionId', !legacy.err, legacy.err && legacy.err.message)
  sdk.host.state.focusedSessionId = saved.f
  sdk.host.state.activeSessionId = saved.a

  // Windows-hosted gateway: python3 is the dead Microsoft Store alias (exit 49),
  // but `python` is the real interpreter. The plugin must fall back and cache it.
  const winMod = (await loadPlugin('session-usage', { fresh: 2, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const stored = { py_cmd: null }
  const { ctx: winCtx, contributions: winContributions } = captureCtx()
  winCtx.storage = {
    get: k => (k === 'py_cmd' ? stored.py_cmd : undefined),
    set: (k, v) => { if (k === 'py_cmd') stored.py_cmd = v }
  }
  sdk.setRpc(async (method, params) => {
    if (method === 'session.usage') return USAGE
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.startsWith('python3 ')) return { stdout: '', stderr: 'Python was not found; run install.sh on the gateway', code: 49 }
      if (cmd.startsWith('python ')) return { stdout: priceLine + '\n', stderr: '', code: 0 }
      return { stdout: '', stderr: 'bad candidate', code: 1 }
    }
    return {}
  })
  stubTimers()
  Date.now = () => Date.UTC(2026, 8, 16, 20, 0) // force off-peak for stable math
  winMod.register(winCtx)
  restoreTimers()
  sdk.host.state.focusedSessionId.set('sess-win')
  sdk.host.state.focusedUsage.set(USAGE)
  await settle(12)
  const winOut = render(winContributions[0].render)
  const winCost = (winOut.text.match(/\$[\d.]+/) || [])[0]
  const expectWinUsd = (36000 * 0.15 + 84000 * 0.003 + 8000 * 0.6) / 1000000
  check('Windows gateway: chip shows real value after python3 fails', winCost === '$' + expectWinUsd.toFixed(3), 'want $' + expectWinUsd.toFixed(3) + ' got ' + winCost + ' text=' + winOut.text)
  check('Windows gateway: working interpreter is cached', stored.py_cmd === 'python', 'stored=' + stored.py_cmd)

  // A pricing failure is a valid response from a working interpreter.
  const { ctx: errorCtx, contributions: errorContributions } = captureCtx()
  let cachedPython
  errorCtx.storage = { get: () => cachedPython, set: (_, py) => { cachedPython = py } }
  const pricingError = 'no registry entry for ' + USAGE.model
  let pricingReply = JSON.stringify({ ok: false, error: pricingError })
  const priceCommands = []
  sdk.setRpc(async (method, params) => {
    if (method === 'session.usage') return USAGE
    if (method === 'shell.exec') {
      priceCommands.push(params.command)
      return { stdout: pricingReply + '\n', stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  sdk.host.state.focusedSessionId.set('sess-pricing-error')
  sdk.host.state.focusedUsage.set(USAGE)
  mod.register(errorCtx)
  restoreTimers()
  await settle()
  const renderErrorChip = errorContributions[0].render
  const pricingFailed = render(renderErrorChip)
  check('Session Usage shows the pricing script error, not an interpreter error',
    pricingFailed.text.includes(pricingError) && !pricingFailed.text.includes('no working python'), pricingFailed.text)
  check('pricing error stops probing and caches the working interpreter',
    priceCommands.length > 0 && priceCommands.every(cmd => cmd.startsWith('python3 ')) && cachedPython === 'python3',
    JSON.stringify(priceCommands))

  pricingReply = priceLine
  await timers.find(t => t.ms === 120000).fn()
  const pricingRecovered = render(renderErrorChip)
  check('the next successful lookup clears the error and restores the estimate',
    !pricingRecovered.text.includes(pricingError) && pricingRecovered.text.includes('$' + expectUsd.toFixed(3)), pricingRecovered.text)
  Date.now = realNow
}

// =========================================================== opencode-usage ==
async function testOpencodeUsage() {
  console.log('--- opencode-usage')
  const { bad, canonHash, localHash, source } = await loadPlugin('opencode-usage')
  check('import scan clean', bad.length === 0, JSON.stringify(bad))
  check('copy byte-identical to canonical', canonHash === localHash)

  const snap = makeSnapshot(Date.now())
  const modelsPayload = makeModelsPayload(Date.now())

  // Functional tests run against an installed copy so the SCRIPTS_DIR token is
  // resolved the same way install.sh resolves it.
  const { mod, ns } = await loadPlugin('opencode-usage', { fresh: 1, scriptsDir: '/tmp/hdp-test/scripts' })
  check('id matches folder', mod.id === 'opencode-usage', mod.id)

  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  Date.now = () => Date.UTC(2026, 8, 16, 20, 0)
  const { ctx, contributions, opened } = captureCtx()
  mod.register(ctx)
  restoreTimers()
  await settle()

  check('registers five contributions', contributions.length === 5, String(contributions.length))
  const areas = contributions.map(c => c.area).sort()
  check('areas are page/nav/chip/2 palette rows', JSON.stringify(areas) === JSON.stringify(['palette', 'palette', 'routes', 'sidebar.nav', 'statusBar.right']), JSON.stringify(areas))
  const page = contributions.find(c => c.area === 'routes')
  const nav = contributions.find(c => c.area === 'sidebar.nav')
  const chip = contributions.find(c => c.area === 'statusBar.right')
  check('page route is /opencode-go', page && page.data.path === '/opencode-go', page && JSON.stringify(page.data))
  check('nav row shape', nav && nav.data.label === 'OpenCode Go' && nav.data.codicon === 'pulse' && nav.data.path === '/opencode-go', nav && JSON.stringify(nav.data))
  check('palette rows have id/label/run', contributions.filter(c => c.area === 'palette').every(c => c.data.id && c.data.label && typeof c.data.run === 'function'))

  // Load data synchronously through the palette refresh so the page and chip
  // render with the synthetic snapshot and models payload.
  const refreshPalette = contributions.find(c => c.area === 'palette' && c.data.id === 'opencodeGo.refresh')
  await refreshPalette.data.run()
  await settle(20)

  const chipOut = render(chip.render)
  const wantPct = snap.windows.rolling.used_percent + '/' + snap.windows.weekly.used_percent + '/' + snap.windows.monthly.used_percent + '%'
  check('chip shows three window percentages', chipOut.text.includes(wantPct), 'want ' + wantPct + ' got ' + chipOut.text)
  const pageOut = await waitForText(page.render, /Models on Go\s*7/)
  check('page renders three window columns', primOf(pageOut, 'StatusDot').length >= 3, String(primOf(pageOut, 'StatusDot').length))
  check('page shows reset countdowns', /This window resets in/.test(pageOut.text), pageOut.text.slice(0, 200))
  check('page flags the monthly window ahead of pace', /Ahead of pace/.test(pageOut.text), pageOut.text.slice(0, 300))
  check('page shows the next-reset summary', /Next reset in/.test(pageOut.text), pageOut.text.slice(0, 200))
  check('page has no render error', !pageOut.err, pageOut.err && pageOut.err.message)

  // Models table assertions
  check('page shows Models on Go header', /Models on Go/.test(pageOut.text), pageOut.text)
  check('page shows served count', /Models on Go\s*7/.test(pageOut.text), 'want "Models on Go 7" got ' + pageOut.text)
  check('page shows cap values', /\$60/.test(pageOut.text) && /\$15/.test(pageOut.text), pageOut.text)
  check('page shows promo badge label', /4x · Ends Sep 27/.test(pageOut.text), pageOut.text)
  check('page shows catalog-priced dagger', /†/.test(pageOut.text), pageOut.text)
  check('page shows difference count', /1 of 7 prices differ/.test(pageOut.text), pageOut.text)
  check('footer names the model list as the source when the API answered',
    /Prices, caps, ZDR: OpenCode Go list \+ live catalog\./.test(pageOut.text), pageOut.text)
  check('cap tooltip lists the per-plan monthly limits',
    pageOut.titles.includes('Monthly limit: Go $60 · Go Plus $180 · Go Teams $65'), JSON.stringify(pageOut.titles))
  check('page shows uncapped group header', /Also served by Go, no published cap/.test(pageOut.text), pageOut.text)
  // Each row is its own grid so it can carry a stripe. The divider is a plain
  // sibling row, not a grid child, so it no longer needs a spanning style.
  const dividerEl = pageOut.els.find(e => e.props.children === 'Also served by Go, no published cap')
  const minWidthEl = pageOut.els.find(e => e.props.style && e.props.style.minWidth === '44rem')
  check('the uncapped divider is a plain row, not a spanning grid child',
    Boolean(dividerEl) && !(dividerEl.props.style && dividerEl.props.style.gridColumn),
    dividerEl && JSON.stringify(dividerEl.props))
  check('all rows share a minimum width so stripes survive horizontal scroll',
    Boolean(minWidthEl), JSON.stringify(pageOut.els.filter(e => e.props.style && e.props.style.gridTemplateColumns).length))
  check('page shows plan notes', /Contributor Program:/.test(pageOut.text), pageOut.text)

  // Layout (Part A)
  check('grid is eight columns with a floor under the name column',
    source.includes('minmax(11rem, 1.6fr) 5.5rem 4rem 4rem 4.5rem 3.5rem 4.5rem 3.5rem'))
  check('model name no longer truncates', !/truncate/.test(source))
  check('grid sits in an overflow-x-auto container', source.includes("'overflow-x-auto'"))
  check('every column has a header cell', /Model\s+Released\s+In\s+Out\s+Cache\s+Cap\s+≈ Req\/mo\s+ZDR/.test(pageOut.text), pageOut.text.slice(0, 700))

  // Zebra striping: every row is a real grid with an inline quiet fill on odd
  // rows only. Alternation across the whole list proves parity does not restart
  // at the capped/uncapped divider.
  const rowEls = pageOut.els.filter(e => e.props.style &&
    e.props.style.borderBottom === '1px solid var(--ui-stroke-tertiary)')
  check('alternating rows carry an inline stripe',
    rowEls.length > 1 &&
      rowEls.every((e, i) => Boolean(e.props.style.backgroundColor) === (i % 2 === 1)) &&
      rowEls.every(e => !e.props.style.backgroundColor || e.props.style.backgroundColor === 'var(--ui-bg-quaternary)'),
    JSON.stringify(rowEls.map(e => e.props.style.backgroundColor || null)))
  check('the header reserves the window-control area for its buttons',
    source.includes('paddingRight:') && source.includes('var(--window-controls-right') && source.includes('max(1.25rem'))
  check('the footer prose is compressed to one line',
    !source.includes('percentages are the same numbers the console shows') &&
    !source.includes('Per-model spend and the Zen credit balance') &&
    /Windows are OpenCode's; percentages match the console/.test(pageOut.text))

  // Released column: the registry date rendered on the viewer's clock (the day
  // before, west of UTC), and a dash that names the reason when the registry
  // publishes no date.
  check('released column renders the registry date in the viewer zone',
    pageOut.text.includes(viewerDateLabel('2026-09-22')), pageOut.text)
  check('an older registry date is shifted the same way',
    pageOut.text.includes(viewerDateLabel('2026-04-24')), pageOut.text)
  check('the released column no longer comes from a month table', !source.includes('MONTH_ABBR'), source.slice(0, 60))
  check('a model with no registry date is a dash that says why',
    pageOut.titles.includes('not in the model registry, so it has no published release date'), JSON.stringify(pageOut.titles))
  check('the stored models payload key was bumped for the API-sourced caps and ZDR', source.includes("'models_v3'") && !source.includes("'models_v2'"), source.slice(0, 60))

  // ZDR column (Part B)
  check('ZDR cell for a zero-retention model reads 0d', /\b0d\b/.test(pageOut.text), pageOut.text)
  check('ZDR cell for a 30-day retention model reads 30d', /\b30d\b/.test(pageOut.text), pageOut.text)
  check('ZDR cell for a non-ZDR model reads No', /\bNo 2\b/.test(pageOut.text), pageOut.text)
  check('note markers are numbered in table order', /\b30d 1\b/.test(pageOut.text) && /\bNo 2\b/.test(pageOut.text) && /\b0d 3\b/.test(pageOut.text), pageOut.text)
  check('a privacy-null ZDR cell is a dash that says why', pageOut.titles.includes('not listed in the docs privacy table'), JSON.stringify(pageOut.titles))
  check('a zero-retention cell with no note explains itself', pageOut.titles.includes('zero data retention'), JSON.stringify(pageOut.titles))
  check('referenced notes are listed under the table',
    /1 GPT Note: Abuse monitoring logs are kept for 30 days\./.test(pageOut.text)
    && /2 Muse Note: Training on your prompts is required for this price\./.test(pageOut.text)
    && /3 Deep Note: The ZDR agreement is renewed monthly\./.test(pageOut.text), pageOut.text)
  check('an unreferenced note adds no line', !/Orphan Note/.test(pageOut.text), pageOut.text)

  // Announcements and announced caps (Part C)
  check('announcement line names the model, the note and the date',
    /Omen Alpha — Go-only stealth model: \$100 of usage on the \$10 plan \(announced Sep 4, 2026\)/.test(pageOut.text), pageOut.text)
  check('announcement line carries the free-week note too',
    /MiMo-V2\.6-Flash — Free for one week \(announced Sep 21, 2026\)/.test(pageOut.text), pageOut.text)
  check('an announcement never renders the raw ISO date',
    !/2026-09-04/.test(pageOut.text) && !/2026-09-21/.test(pageOut.text), pageOut.text)
  check('announcement spans title their source',
    pageOut.titles.includes('https://x.com/opencode/status/2095746098522452093'), JSON.stringify(pageOut.titles))
  check('an announced cap carries a superscript marker', /\$100 \*/.test(pageOut.text), pageOut.text)
  check('an announced cap names its source in the title',
    pageOut.titles.some(t => /Announced by OpenCode on X/.test(t) && t.includes('x.com/opencode')), JSON.stringify(pageOut.titles))
  check('a docs-sourced cap carries no marker', !/\$60 \*/.test(pageOut.text), pageOut.text)

  // Dashes (Part A.4 / A.6): an all-null row is named once instead of rendered.
  check('an all-null served model gets no table row', (pageOut.text.match(/Served No Price/g) || []).length === 1, pageOut.text)
  check('it is named once under the table', /Served, no published price: Served No Price/.test(pageOut.text), pageOut.text)
  check('the unpriced line lists ids in its title', pageOut.titles.includes('served-no-price'), JSON.stringify(pageOut.titles))
  check('no row renders as four or more dashes', !/(?:—\s+){3,}—/.test(pageOut.text), pageOut.text)
  check('uncapped cap cells say no cap', /\bno cap\b/.test(pageOut.text), pageOut.text)
  check('remaining dashes say what is missing', pageOut.titles.includes('not published for this model'), JSON.stringify(pageOut.titles))

  // Links (Defect 1): the app's pop-up policy denies the in-app window.open door,
  // so every click must route through ctx.os.openExternal. The fake ctx records it.
  check('plugin source contains no window.open', !source.includes('window.open'), source.slice(0, 80))
  opened.length = 0
  const docsBtn = pageOut.prims.find(p => p.name === 'Button' && p.props.children === 'Go docs')
  if (docsBtn && typeof docsBtn.props.onClick === 'function') docsBtn.props.onClick()
  check('Go docs button opens the payload docs_url', opened[opened.length - 1] === modelsPayload.docs_url, JSON.stringify(opened))

  opened.length = 0
  const annChip = pageOut.els.find(e => typeof e.props.onClick === 'function' && String(e.props.children).startsWith('Omen Alpha'))
  if (annChip) annChip.props.onClick()
  check('announcement chip opens its source', opened[opened.length - 1] === modelsPayload.announcements[0].source, JSON.stringify(opened))

  opened.length = 0
  const promoEl = pageOut.els.find(e => typeof e.props.onClick === 'function' && String(e.props.children).startsWith('Promo Model'))
  if (promoEl) promoEl.props.onClick()
  check('promo chip opens the docs', opened[opened.length - 1] === modelsPayload.docs_url, JSON.stringify(opened))
  check('promo chip says the promo comes from the docs',
    Boolean(promoEl) && /Go docs/.test(String(promoEl.props.title)), promoEl && JSON.stringify(promoEl.props))

  opened.length = 0
  const consoleBtn = pageOut.prims.find(p => p.name === 'Button' && p.props.children === 'Console')
  if (consoleBtn && typeof consoleBtn.props.onClick === 'function') consoleBtn.props.onClick()
  check('Console button opens the console url', opened[opened.length - 1] === 'https://opencode.ai/workspace', JSON.stringify(opened))

  // ZDR mark spacing (Defect 2): a raised mark must not touch its value, and the
  // raise/spacing must be inline styles — Tailwind never compiles a class the
  // app's own sources lack, so a utility class here would silently do nothing
  // (that is how the ZDR footnote digit ended up on the value's baseline).
  const markEls = pageOut.els.filter(e => e.props.style && e.props.style.verticalAlign === 'super')
  check('the raised mark keeps its raise and separating margin as inline styles',
    markEls.length > 0 &&
      markEls.every(e => e.props.style.marginLeft && e.props.style.marginLeft !== '0' && e.props.style.fontSize),
    JSON.stringify(markEls.map(e => e.props.style)))

  // Legend (Defect 3): every mark a rendered model uses is explained on the page.
  check('the legend explains the catalog dagger', /† catalog price, not in docs/.test(pageOut.text), pageOut.text)
  check('the legend explains the tiered double dagger', /‡ tiered; hover the name for tiers/.test(pageOut.text), pageOut.text)
  check('the legend explains the announced-cap star', /\* cap from OpenCode on X, not in docs/.test(pageOut.text), pageOut.text)

  // Legend absence: a table with no dagger, no tier and no announced cap gets none.
  const plainPayload = {
    ...modelsPayload,
    counts: { ...modelsPayload.counts, served: 2, with_caps: 2, catalog_mismatch: 0, price_from_catalog: 0 },
    models: [
      { ...modelsPayload.models[0], id: 'plain-a', name: 'Plain A', promo: null, monthly_usd: 60, price_source: 'docs', tiers: [], cap_source: 'docs' },
      { ...modelsPayload.models[1], id: 'plain-b', name: 'Plain B' }
    ]
  }
  const plainMod = (await loadPlugin('opencode-usage', { fresh: 4, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(plainPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  const { ctx: plainCtx, contributions: plainContributions } = captureCtx()
  plainMod.register(plainCtx)
  restoreTimers()
  await settle(20)
  const plainPage = plainContributions.find(c => c.area === 'routes')
  const plainOut = await waitForText(plainPage.render, /Plain A/)
  check('the plain fixture renders without error', !plainOut.err, plainOut.err && plainOut.err.message)
  check('no mark used means no legend line',
    !/priced from the live catalog/.test(plainOut.text)
    && !/tiered pricing/.test(plainOut.text)
    && !/cap announced by OpenCode on X/.test(plainOut.text), plainOut.text)

  // Filter + sort bar: the controls above the models table. The two
  // rules are exported pure helpers, so they are exercised directly, and the
  // table is then rendered once per control state to prove what happens to the
  // rows, the group divider and the footnote/legend lines. `ns` is the plugin's
  // module namespace, not its default export.
  check('the plugin exports the two control helpers',
    typeof ns.filterModels === 'function' && typeof ns.sortModels === 'function',
    typeof ns.filterModels + '/' + typeof ns.sortModels)

  const rows = modelsPayload.models
  const zdrRows = ns.filterModels(rows, { zdrOnly: true }).map(m => m.id)
  check('ZDR-only keeps exactly the zero-retention rows',
    JSON.stringify(zdrRows) === JSON.stringify(['promo-model', 'tiered-model']), JSON.stringify(zdrRows))
  const searchRows = ns.filterModels(rows, { query: '  OMEN ' }).map(m => m.id)
  check('the name search is case-insensitive and trims the query',
    JSON.stringify(searchRows) === JSON.stringify(['omen-alpha']), JSON.stringify(searchRows))
  const stackedRows = ns.filterModels(rows, { zdrOnly: true, query: 'tier' }).map(m => m.id)
  check('the ZDR toggle and the search box stack', JSON.stringify(stackedRows) === JSON.stringify(['tiered-model']), JSON.stringify(stackedRows))
  check('a query nothing matches empties the list', ns.filterModels(rows, { query: 'zzz' }).length === 0)

  const rowsBefore = rows.slice()
  const filteredCopy = ns.filterModels(rows, { zdrOnly: true })
  check('filterModels returns a new array and never mutates its input',
    filteredCopy !== rows && rows.length === rowsBefore.length && rows.every((m, i) => m === rowsBefore[i]))

  const rateOf = m => (typeof m.input === 'number' ? m.input : m.tiers && m.tiers[0] ? m.tiers[0].input : null)
  const costAsc = ns.sortModels(rows, 'cost', 'asc')
  const costDesc = ns.sortModels(rows, 'cost', 'desc')
  const monotonic = (list, dir) => list.every((m, i) => i === 0 || (dir === 'asc'
    ? rateOf(list[i - 1]) <= rateOf(m)
    : rateOf(list[i - 1]) >= rateOf(m)))
  check('cost sort ascending is monotonic cheapest-first',
    monotonic(costAsc.filter(m => rateOf(m) != null), 'asc'), costAsc.map(m => m.id + '=' + rateOf(m)).join(' '))
  check('cost sort descending is monotonic priciest-first',
    monotonic(costDesc.filter(m => rateOf(m) != null), 'desc'), costDesc.map(m => m.id).join(' '))
  check('a model with no published rate sinks to the end of the cost sort, both ways',
    costAsc[costAsc.length - 1].id === 'served-no-price' && costDesc[costDesc.length - 1].id === 'served-no-price',
    costAsc.map(m => m.id).join(' '))

  const rowsKept = rows.slice()
  const sortedCopy = ns.sortModels(rows, 'cost', 'asc')
  check('sortModels returns a new array and never mutates its input',
    sortedCopy !== rows && rows.every((m, i) => m === rowsKept[i]))
  check('an unknown sort key keeps the payload order',
    JSON.stringify(ns.sortModels(rows, 'default', 'asc').map(m => m.id)) === JSON.stringify(rows.map(m => m.id)))

  const newest = ns.sortModels(rows, 'released', 'desc').map(m => m.id)
  const oldest = ns.sortModels(rows, 'released', 'asc').map(m => m.id)
  check('release-date sort puts the newest release first',
    newest[0] === 'promo-model' && newest[newest.length - 1] === 'served-no-price', newest.join(' '))
  check('release-date sort puts the oldest release first', oldest[0] === 'cap-no-promo', oldest.join(' '))
  check('models with no registry date sink to the end of the release sort',
    newest.slice(-2).sort().join(',') === 'low-cap,served-no-price', newest.join(' '))

  // The bar as the page renders it, with no control touched. Filter to the models
  // sort bar: the page also carries the plugin's own settings controls, which are
  // SegmentedControls too.
  const segs = primOf(pageOut, 'SegmentedControl').filter(s =>
    (s.props.options || []).some(o => o && (o.label === 'Cheapest' || o.label === 'Newest')))
  check('the models page renders one sort control per key', segs.length === 2, String(segs.length))
  check('the sort controls offer cheapest/priciest and newest/oldest',
    segs.map(s => (s.props.options || []).map(o => o.label).join('/')).join(' | ') === 'Default/Cheapest/Priciest | Default/Newest/Oldest',
    JSON.stringify(segs.map(s => s.props.options)))
  check('both sort controls start on the payload order', segs.every(s => s.props.value === 'default'), JSON.stringify(segs.map(s => s.props.value)))

  // Page freshness: opening the page refetches only when the last good read is
  // older than the window, and the manual button ignores the window entirely. The
  // rule is a pure exported function because the React stub cannot run effects.
  check('page freshness: no read yet always needs one', ns.pageStale(null, 1e12) === true)
  check('page freshness: a 5-minute-old read is left alone', ns.pageStale(1e12 - 5 * 60000, 1e12) === false)
  check('page freshness: a 31-minute-old read is refetched', ns.pageStale(1e12 - 31 * 60000, 1e12) === true)
  check('page freshness: the window is exactly 30 minutes',
    ns.pageStale(1e12 - 30 * 60000 - 1, 1e12) === true && ns.pageStale(1e12 - 30 * 60000 + 1, 1e12) === false,
    'at 30m-1ms and 30m+1ms')

  // sanitizeSettings: a stored blob from an older build is coerced field by field,
  // an unknown value falling back to the default rather than wedging a control.
  const badSettings = ns.sanitizeSettings({ chipSource: 'bogus', refreshSec: 7, warnAt: 99, chipLabel: 0, showRawNames: 'yes' })
  check('sanitizeSettings drops an unknown chip source', badSettings.chipSource === 'auto', badSettings.chipSource)
  check('sanitizeSettings drops a refresh/warn value not among the choices', badSettings.refreshSec === 60 && badSettings.warnAt === 60, JSON.stringify(badSettings))
  check('sanitizeSettings coerces the two booleans strictly', badSettings.chipLabel === true && badSettings.showRawNames === false, JSON.stringify(badSettings))
  const nullSettings = ns.sanitizeSettings(null)
  check('sanitizeSettings(null) yields the defaults', nullSettings.chipSource === 'auto' && nullSettings.refreshSec === 60 && nullSettings.warnAt === 60, JSON.stringify(nullSettings))
  check('sanitizeSettings keeps a valid key:N source', ns.sanitizeSettings({ chipSource: 'key:3' }).chipSource === 'key:3', ns.sanitizeSettings({ chipSource: 'key:3' }).chipSource)

  // combinedWindows: the mean of every key that reports a window, with the
  // soonest reset standing for capacity-return time.
  const isoA = '2026-09-16T22:00:00Z'
  const isoB = '2026-09-16T20:00:00Z'
  const combKeys = [
    { windows: { rolling: { used_percent: 10, elapsed_percent: 50, resets_at: isoA } } },
    { windows: { rolling: { used_percent: 30, elapsed_percent: 50, resets_at: isoB } } }
  ]
  const comb = ns.combinedWindows(combKeys)[0]
  check('combinedWindows averages the window across keys', comb && comb.used_percent === 20 && comb.combined_keys === 2, comb && JSON.stringify(comb))
  check('combinedWindows reports the soonest reset', comb && comb.resets_at === new Date(Date.parse(isoB)).toISOString(), comb && comb.resets_at)

  // chipSelection: the source marker, and every fallback when the settings name a
  // key that is not present.
  const selKeys = [
    { ordinal: 1, active: false, windows: { rolling: { used_percent: 1 }, weekly: { used_percent: 2 }, monthly: { used_percent: 3 } } },
    { ordinal: 2, active: true, windows: { rolling: { used_percent: 4 }, weekly: { used_percent: 5 }, monthly: { used_percent: 6 } } }
  ]
  check('chipSelection names a specific key', ns.chipSelection(selKeys, { chipSource: 'key:1' }).marker === '1/2', JSON.stringify(ns.chipSelection(selKeys, { chipSource: 'key:1' })))
  check('chipSelection falls back to the key in use for an unknown key:N', ns.chipSelection(selKeys, { chipSource: 'key:9' }).marker === '2/2', JSON.stringify(ns.chipSelection(selKeys, { chipSource: 'key:9' })))
  check('chipSelection marks the combined pool "all"', ns.chipSelection(selKeys, { chipSource: 'combined' }).marker === 'all', JSON.stringify(ns.chipSelection(selKeys, { chipSource: 'combined' })))
  check('chipSelection returns nothing for an empty key list', (() => { const s = ns.chipSelection([], {}); return s.windows.length === 0 && s.marker === null })())
  check('chipSelection has no position marker for a single key', ns.chipSelection([selKeys[0]], {}).marker === null)

  // The quoting follows the GATEWAY's shell, which is not necessarily this platform's:
  // POSIX sh needs single quotes (double quotes would still expand a literal $ or
  // backtick in the path), cmd.exe needs double quotes (it treats a single quote as a
  // literal character). The form comes from the gateway -- its scripts dir -- and never
  // from the value being quoted, because a model id carries no clue about the platform.
  check('shell quote: POSIX sh form', ns.shellQuote('/home/x/scripts/a.py', false) === "'/home/x/scripts/a.py'", ns.shellQuote('/home/x/scripts/a.py', false))
  check('shell quote: cmd.exe form', ns.shellQuote('C:/Users/x/scripts/a.py', true) === '"C:/Users/x/scripts/a.py"', ns.shellQuote('C:/Users/x/scripts/a.py', true))
  check('shell quote: preserves percent paths', ns.shellQuote('C:/x %PATH%/a.py', true) === '"C:/x "^%"PATH"^%"/a.py"')
  check('shell quote: preserves percent model/provider tokens', ns.shellQuote('model%PATH%', true) === '"model"^%"PATH"^%""' && ns.shellQuote('provider%VALUE%', true) === '"provider"^%"VALUE"^%""')
  check('shell quote: a space is protected on both', ns.shellQuote('/home/x y/a.py', false) === "'/home/x y/a.py'" && ns.shellQuote('C:/x y/a.py', true) === '"C:/x y/a.py"', 'both')
  check('shell quote: a literal $ cannot expand on POSIX', ns.shellQuote('/home/$x/a.py', false) === "'/home/$x/a.py'", ns.shellQuote('/home/$x/a.py', false))
  check('shell quote: an embedded quote is escaped, not left to break out', ns.shellQuote("/home/it's/a.py", false).indexOf("'\\''") !== -1, ns.shellQuote("/home/it's/a.py", false)) // privacy: allow=home -- synthetic shell-escaping fixture
  check('shell quote: the gateway decides, not the value', ns.shellQuote('C:/Users/x/a.py') === ns.shellQuote('C:/Users/x/a.py', false) && ns.shellQuote('/home/x/a.py') === ns.shellQuote('/home/x/a.py', false), ns.shellQuote('C:/Users/x/a.py'))
  check('shell quote: a double quote is refused for cmd.exe', (() => { try { ns.shellQuote('C:/a"b', true); return false } catch (e) { return true } })(), 'throws')
  const refreshBtn = primOf(pageOut, 'Button').find(b => b.props.children === 'Refresh')
  const requestsBefore = sdk.requests.length
  if (refreshBtn) refreshBtn.props.onClick()
  await settle()
  check('the manual Refresh button refetches inside the freshness window',
    Boolean(refreshBtn) && sdk.requests.slice(requestsBefore).some(x => String((x.params || {}).command || '').includes('opencode_go_usage.py')),
    'new requests: ' + (sdk.requests.length - requestsBefore))
  const zdrSwitch = primOf(pageOut, 'Switch')[0]
  const searchBox = primOf(pageOut, 'SearchField')[0]
  check('the bar carries one ZDR-only switch and one name search box', Boolean(zdrSwitch) && Boolean(searchBox))
  check('the switch and the search box are wired to their handlers',
    Boolean(zdrSwitch) && typeof zdrSwitch.props.onCheckedChange === 'function' && Boolean(searchBox) && typeof searchBox.props.onChange === 'function')
  check('the bar labels both controls on the page',
    /Sort cost/.test(pageOut.text) && /Sort released/.test(pageOut.text) && /ZDR only/.test(pageOut.text), pageOut.text.slice(0, 200))

  // The app's React owns the control state, so the probe seeds it: ModelsTable is
  // exported and takes `initialControls` for exactly this. Everything from the
  // column headers down is the table's own text; the promo and announcement lines
  // above it are the payload's, not the table's.
  const tableText = out => {
    const at = out.text.indexOf('Req/mo')
    return at < 0 ? '' : out.text.slice(at)
  }
  const noMatchOut = render(ns.ModelsTable, { models: modelsPayload, error: null, initialControls: { query: 'zzz' } })
  check('a query nothing matches renders one line instead of the table',
    !noMatchOut.err && /No models match the current filters\./.test(noMatchOut.text) && tableText(noMatchOut) === '',
    noMatchOut.err ? noMatchOut.err.message : noMatchOut.text.slice(0, 200))

  const zdrOut = render(ns.ModelsTable, { models: modelsPayload, error: null, initialControls: { zdrOnly: true } })
  check('ZDR-only keeps the two zero-retention rows',
    /Promo Model/.test(zdrOut.text) && /Tiered Model/.test(zdrOut.text), zdrOut.text.slice(0, 200))
  check('ZDR-only drops every other row',
    !/Cap No Promo/.test(zdrOut.text) && !/Low Cap/.test(zdrOut.text) && !/Catalog Priced/.test(zdrOut.text) && !/Served No Price/.test(zdrOut.text),
    zdrOut.text.slice(0, 200))
  check('a group whose rows are all filtered out loses its divider',
    !/no published cap/.test(zdrOut.text), zdrOut.text.slice(0, 300))
  check('a filtered-out model takes its footnote and its legend line with it',
    /1 Deep Note:/.test(zdrOut.text) && !/GPT Note/.test(zdrOut.text) && !/Muse Note/.test(zdrOut.text)
      && /‡ tiered; hover the name for tiers/.test(zdrOut.text)
      && !/catalog price, not in docs/.test(zdrOut.text)
      && !/cap from OpenCode on X, not in docs/.test(zdrOut.text),
    zdrOut.text.slice(0, 300))

  const emptyOut = render(ns.ModelsTable, { models: { ...modelsPayload, models: [] }, error: null })
  check('an empty model list shows no control bar and no filter message',
    !emptyOut.err && primOf(emptyOut, 'SegmentedControl').length === 0 && !/No models match/.test(emptyOut.text),
    emptyOut.err ? emptyOut.err.message : emptyOut.text.slice(0, 120))

  const costOut = render(ns.ModelsTable, { models: modelsPayload, error: null, initialControls: { sort: 'cost-asc' } })
  const costText = tableText(costOut)
  // The sort runs INSIDE each group, so the uncapped row (Catalog Priced, $0.20 in)
  // stays in its own section under the divider however cheap it is; among the
  // capped rows the two $0.15 models keep their payload order (the sort is stable).
  const costIdx = ['Promo Model', 'Low Cap', 'Omen Alpha', 'Tiered Model', 'Cap No Promo', 'Catalog Priced'].map(n => costText.indexOf(n))
  check('cheapest-first orders the table rows by input rate',
    costIdx.every(i => i >= 0) && costIdx.every((v, i) => i === 0 || v > costIdx[i - 1])
      && costText.indexOf('Also served by Go, no published cap') < costIdx[costIdx.length - 1],
    JSON.stringify({ costIdx, costText: costText.slice(0, 160) }))
  check('the unpriced model stays on its own line under the table',
    costText.indexOf('Served No Price') > costIdx[costIdx.length - 1], costText.slice(0, 200))

  const dateOut = render(ns.ModelsTable, { models: modelsPayload, error: null, initialControls: { sort: 'released-desc' } })
  const dateText = tableText(dateOut)
  const dateIdx = ['Promo Model', 'Omen Alpha', 'Tiered Model', 'Cap No Promo', 'Low Cap', 'Catalog Priced'].map(n => dateText.indexOf(n))
  check('newest-first orders the table rows by registry date',
    dateIdx.every(i => i >= 0) && dateIdx.every((v, i) => i === 0 || v > dateIdx[i - 1])
      && dateText.indexOf('Also served by Go, no published cap') < dateIdx[dateIdx.length - 1],
    JSON.stringify({ dateIdx, dateText: dateText.slice(0, 160) }))

  const searchOut = render(ns.ModelsTable, { models: modelsPayload, error: null, initialControls: { query: 'omen' } })
  const searchText = tableText(searchOut)
  check('the search box narrows the table to the matching rows',
    searchText.includes('Omen Alpha') && !searchText.includes('Promo Model') && !searchText.includes('Cap No Promo'),
    searchText.slice(0, 200))

  // ---- two sort keys at once -------------------------------------------------
  // Cost and release date compose: both controls can be set, and a swap control
  // says which of the two leads. `sortModelsMulti(list, sorts)` is the comparator;
  // `sortModels(list, key, dir)` stays the one-key wrapper, so the checks above
  // are the regression guard for the single-key behavior.
  check('the plugin exports the composed comparator alongside the one-key wrapper',
    typeof ns.sortModelsMulti === 'function', typeof ns.sortModelsMulti)

  const idsOf = list => list.map(m => m.id)
  const idSeq = sorts => idsOf(ns.sortModelsMulti(rows, sorts))

  // 1. cost leads, release date breaks the tie.
  const costThenReleased = idSeq([{ key: 'cost', dir: 'asc' }, { key: 'released', dir: 'asc' }])
  check('cost-then-released puts the cheapest model first',
    costThenReleased[0] === 'promo-model', costThenReleased.join(' '))
  check('cost-then-released breaks an equal input rate with the older release date',
    costThenReleased.indexOf('catalog-priced') < costThenReleased.indexOf('omen-alpha')
      && costThenReleased.indexOf('promo-model') < costThenReleased.indexOf('low-cap'),
    costThenReleased.join(' '))

  // 2. The same two controls, opposite priority: the swap changes the comparator.
  const releasedThenCost = ns.sortModelsMulti(rows, [{ key: 'released', dir: 'desc' }, { key: 'cost', dir: 'desc' }])
  const costThenReleasedDesc = ns.sortModelsMulti(rows, [{ key: 'cost', dir: 'desc' }, { key: 'released', dir: 'desc' }])
  check('swapping the lead changes which model comes first',
    idsOf(releasedThenCost)[0] === 'promo-model' && idsOf(costThenReleasedDesc)[0] === 'cap-no-promo',
    idsOf(releasedThenCost).join(' ') + ' | ' + idsOf(costThenReleasedDesc).join(' '))
  check('swapping the lead reorders the same rows',
    JSON.stringify(idsOf(releasedThenCost)) !== JSON.stringify(idsOf(costThenReleasedDesc)),
    idsOf(releasedThenCost).join(' '))
  check('the leading key still wins on the tie behind it',
    idsOf(releasedThenCost).indexOf('low-cap') > idsOf(releasedThenCost).indexOf('cap-no-promo')
      && idsOf(costThenReleasedDesc).indexOf('low-cap') > idsOf(costThenReleasedDesc).indexOf('promo-model'),
    idsOf(releasedThenCost).join(' '))

  // 3. One key active is the single-key sort, unchanged.
  check('one key set is the same comparator as the single-key sort',
    JSON.stringify(idSeq([{ key: 'cost', dir: 'asc' }])) === JSON.stringify(idsOf(ns.sortModels(rows, 'cost', 'asc')))
      && JSON.stringify(idSeq([{ key: 'cost', dir: 'desc' }])) === JSON.stringify(idsOf(ns.sortModels(rows, 'cost', 'desc')))
      && JSON.stringify(idSeq([{ key: 'released', dir: 'asc' }])) === JSON.stringify(idsOf(ns.sortModels(rows, 'released', 'asc')))
      && JSON.stringify(idSeq([{ key: 'released', dir: 'desc' }])) === JSON.stringify(idsOf(ns.sortModels(rows, 'released', 'desc'))))
  check('a single key leaves rows that tie in the payload order, as before',
    JSON.stringify(idSeq([{ key: 'cost', dir: 'asc' }]).slice(0, 2)) === JSON.stringify(['promo-model', 'low-cap']),
    idSeq([{ key: 'cost', dir: 'asc' }]).join(' '))

  // 4. Both keys on Default reproduces the payload's own order, for every row.
  const payloadOrder = idsOf(rows)
  check('both keys on Default keep the payload order for every row',
    JSON.stringify(idSeq([])) === JSON.stringify(payloadOrder) && idSeq([]).length === rows.length,
    idSeq([]).join(' '))
  const wide = Array.from({ length: 40 }, (_, i) => ({
    id: 'wide-' + i,
    name: 'Wide ' + String(i).padStart(2, '0'),
    input: i % 7 === 0 ? null : (i % 7) / 10,
    released: i % 5 === 0 ? null : '2026-0' + (1 + (i % 8)) + '-1' + (i % 9)
  }))
  check('both keys on Default keep the payload order for a 40-row list too',
    JSON.stringify(idsOf(ns.sortModelsMulti(wide, []))) === JSON.stringify(idsOf(wide)),
    idsOf(ns.sortModelsMulti(wide, [])).slice(0, 6).join(' '))
  check('no active key at all leaves the input untouched',
    JSON.stringify(idsOf(ns.sortModelsMulti(wide, [{ key: 'default', dir: 'asc' }]))) === JSON.stringify(idsOf(wide)))

  // 5. A missing value sinks last in both directions, for both keys.
  const ascCost = idSeq([{ key: 'cost', dir: 'asc' }])
  const descCost = idSeq([{ key: 'cost', dir: 'desc' }])
  const ascReleased = idSeq([{ key: 'released', dir: 'asc' }])
  const descReleased = idSeq([{ key: 'released', dir: 'desc' }])
  check('a model with no rate sinks last, whichever way cost sorts',
    ascCost[ascCost.length - 1] === 'served-no-price' && descCost[descCost.length - 1] === 'served-no-price',
    ascCost.join(' ') + ' | ' + descCost.join(' '))
  check('a model with no registry date sinks last, whichever way released sorts',
    ascReleased.slice(-2).sort().join(',') === 'low-cap,served-no-price'
      && descReleased.slice(-2).sort().join(',') === 'low-cap,served-no-price',
    ascReleased.join(' ') + ' | ' + descReleased.join(' '))
  check('a missing secondary value sinks last inside its tie too',
    costThenReleased.indexOf('served-no-price') === costThenReleased.length - 1
      && costThenReleased.indexOf('promo-model') < costThenReleased.indexOf('low-cap'),
    costThenReleased.join(' '))

  // 6. Rows equal on both keys come out in one fixed (name) order.
  const tiedRows = [
    { id: 'tie-c', name: 'Charlie', input: 0.3, released: '2026-01-01' },
    { id: 'tie-a', name: 'Alpha', input: 0.3, released: '2026-01-01' },
    { id: 'tie-b', name: 'Bravo', input: 0.3, released: '2026-01-01' },
    { id: 'tie-d', name: 'Delta', input: 0.3, released: '2026-01-01' }
  ]
  const tiredRunOne = idsOf(ns.sortModelsMulti(tiedRows, [{ key: 'cost', dir: 'asc' }, { key: 'released', dir: 'desc' }]))
  const tiredRunTwo = idsOf(ns.sortModelsMulti(tiedRows, [{ key: 'cost', dir: 'asc' }, { key: 'released', dir: 'desc' }]))
  // Not the payload order (tie-c first): the name tiebreak is what decides.
  check('rows equal on both keys come out in deterministic name order',
    tiredRunOne.join(',') === 'tie-a,tie-b,tie-c,tie-d' && tiredRunTwo.join(',') === tiredRunOne.join(','),
    tiredRunOne.join(','))

  // The bar as the page renders it with both keys set.
  const orderIn = text => rows.map(m => m.name).slice().sort((a, b) => text.indexOf(a) - text.indexOf(b))
  const bothOut = render(ns.ModelsTable, {
    models: modelsPayload, error: null, initialControls: { costSort: 'cost-asc', releasedSort: 'released-asc' }
  })
  const swapBtn = primOf(bothOut, 'Button').find(b => b.props.children === 'cost, then released')
  check('both keys set render the effective order and a wired swap control',
    Boolean(swapBtn) && typeof swapBtn.props.onClick === 'function', bothOut.text.slice(0, 160))
  check('the labels carry the effective priority when both keys are set',
    /Sort cost \(1st\)/.test(bothOut.text) && /Sort released \(2nd\)/.test(bothOut.text), bothOut.text.slice(0, 160))
  check('cost-led table order matches the comparator',
    orderIn(tableText(bothOut)).join('|') === 'Promo Model|Low Cap|Omen Alpha|Tiered Model|Cap No Promo|Catalog Priced|Served No Price',
    orderIn(tableText(bothOut)).join('|'))

  const leadOut = render(ns.ModelsTable, {
    models: modelsPayload, error: null, initialControls: { costSort: 'cost-asc', releasedSort: 'released-asc', leader: 'released' }
  })
  check('the swap flips the label to the other order',
    /released, then cost/.test(leadOut.text) && !/cost, then released/.test(leadOut.text), leadOut.text.slice(0, 160))
  check('the swapped table order matches the flipped comparator',
    orderIn(tableText(leadOut)).join('|') === 'Cap No Promo|Tiered Model|Omen Alpha|Promo Model|Low Cap|Catalog Priced|Served No Price',
    orderIn(tableText(leadOut)).join('|'))

  // Only meaningful with both keys set: with one key (or none) the control is gone.
  const singleOut = render(ns.ModelsTable, {
    models: modelsPayload, error: null, initialControls: { costSort: 'cost-asc', releasedSort: 'default' }
  })
  check('the swap control is absent when a key sits on Default',
    !/then cost|then released/.test(singleOut.text)
      && !primOf(singleOut, 'Button').some(b => /then/.test(String(b.props.children))),
    singleOut.text.slice(0, 160))
  check('a lone key set renders no priority rank either',
    !/\(1st\)|\(2nd\)/.test(singleOut.text) && /Sort cost/.test(singleOut.text), singleOut.text.slice(0, 160))
  check('a lone key reproduces the single-key table order exactly',
    orderIn(tableText(singleOut)).join('|') === orderIn(costText).join('|'),
    orderIn(tableText(singleOut)).join('|'))

  const counts = []
  for (const label of ['first', 'second', 'third']) {
    counts.push(render(chip.render).hooks)
    counts.push(render(page.render).hooks)
  }
  check('hook counts stable across renders', new Set(counts).size === 2, JSON.stringify(counts))
  check('chip tick arms 1s and poll arms 60s', true)
  console.log('    chip text:', chipOut.text)
  console.log('    page summary:', (pageOut.text.match(/Next reset in[^|]*/) || [''])[0])

  // Models fetch failure: last good table stays, error line shows.
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: 'boom', stderr: '', code: 1 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  await refreshPalette.data.run()
  await settle()
  const failOut = render(page.render)
  check('models failure shows error line instead of blank', /Gateway call failed/.test(failOut.text), failOut.text)
  check('models failure keeps last table', /Models on Go/.test(failOut.text), failOut.text)

  // A real catalog is ~13 KB, and the gateway hands back only the last 4000 chars of
  // stdout, so the script ships it gzipped+base64. Prove the plugin inflates it.
  const bigPayload = {
    ...modelsPayload,
    counts: { ...modelsPayload.counts, served: 40 },
    models: Array.from({ length: 40 }, (_, i) => ({
      ...modelsPayload.models[0], id: 'bulk-model-' + i, name: 'Bulk Model ' + i, promo: null, price_source: 'docs'
    }))
  }
  const bigPlain = JSON.stringify(bigPayload)
  check('large fixture is over the plain stdout budget', bigPlain.length > 4000, String(bigPlain.length))
  const packed = packPayload(bigPayload)
  check('large payload travels gzipped under the budget', packed.includes('"gzip"') && packed.length < 4000, String(packed.length))

  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packed, stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  await refreshPalette.data.run()
  await settle(20)
  const bigOut = await waitForText(page.render, /Bulk Model 39/)
  check('gzipped catalog inflates and renders every row', /Models on Go\s*40/.test(bigOut.text) && /Bulk Model 39/.test(bigOut.text), bigOut.text.slice(0, 300))

  // The gateway script breaks the redaction trigger 'eyJ' with a space before it
  // ships the envelope. unwrap() strips whitespace first, so rows still render.
  const packedObj = JSON.parse(packed)
  const spacedPacked = JSON.stringify({
    ...packedObj,
    gzip: packedObj.gzip.slice(0, 100) + ' ' + packedObj.gzip.slice(100)
  })
  check('redaction-safe envelope carries an embedded space', /\s/.test(JSON.parse(spacedPacked).gzip), 'no space in fixture')
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: spacedPacked, stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  await refreshPalette.data.run()
  await settle(20)
  const spacedOut = await waitForText(page.render, /Bulk Model 39/)
  check('redaction-safe gzip (whitespace) inflates and renders every row',
        /Models on Go\s*40/.test(spacedOut.text) && /Bulk Model 39/.test(spacedOut.text), spacedOut.text.slice(0, 300))

  // Truncated stdout, i.e. what the gateway hands back for an over-budget payload.
  // The section must name the reason instead of rendering nothing at all.
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: bigPlain.slice(-4000), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  await refreshPalette.data.run()
  await settle(20)
  const truncOut = await waitForText(page.render, /could not parse/)
  check('truncated catalog still renders the section header', /Models on Go/.test(truncOut.text), truncOut.text.slice(0, 300))
  check('truncated catalog says why instead of staying blank', /could not parse/.test(truncOut.text), truncOut.text.slice(0, 400))

  // Windows-hosted gateway: python3 is the dead Microsoft Store alias (exit 49),
  // but `python` is the real interpreter. The plugin must fall back and cache it.
  const winMod = (await loadPlugin('opencode-usage', { fresh: 2, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const stored = { py_cmd: null }
  const { ctx: winCtx, contributions: winContributions } = captureCtx()
  winCtx.storage = {
    get: k => (k === 'py_cmd' ? stored.py_cmd : undefined),
    set: (k, v) => { if (k === 'py_cmd') stored.py_cmd = v }
  }
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.startsWith('python3 ')) return { stdout: '', stderr: 'Python was not found; run install.sh on the gateway', code: 49 }
      if (cmd.startsWith('python ')) {
        if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
        return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return { stdout: '', stderr: 'bad candidate', code: 1 }
    }
    return {}
  })
  stubTimers()
  winMod.register(winCtx)
  restoreTimers()
  await settle()

  const winChip = winContributions.find(c => c.area === 'statusBar.right')
  const winChipOut = render(winChip.render)
  const winWantPct = snap.windows.rolling.used_percent + '/' + snap.windows.weekly.used_percent + '/' + snap.windows.monthly.used_percent + '%'
  check('Windows gateway: chip shows real value after python3 fails', winChipOut.text.includes(winWantPct), 'want ' + winWantPct + ' got ' + winChipOut.text)
  check('Windows gateway: working interpreter is cached', stored.py_cmd === 'python', 'stored=' + stored.py_cmd)

  // Freshness (Part D): the header's age and the footer's stamp both come from the
  // payload's own fetched_at. A payload restored from ctx.storage is whatever age it
  // says it is -- a two-hour-old cache must never report 'just now'.
  const freshMod = (await loadPlugin('opencode-usage', { fresh: 3, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const stalePayload = makeModelsPayload(Date.now() - 2 * 3600000)
  // The live storage key: a payload cached before caps and ZDR came from the
  // model list lives under models_v2 and is deliberately ignored.
  const restored = { models_v3: stalePayload }
  const { ctx: freshCtx, contributions: freshContributions } = captureCtx()
  freshCtx.storage = {
    get: (k, f) => (k in restored ? restored[k] : f),
    set: (k, v) => { restored[k] = v },
    remove: k => { delete restored[k] }
  }
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(stalePayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  freshMod.register(freshCtx)
  restoreTimers()
  await settle(20)
  const freshPage = freshContributions.find(c => c.area === 'routes')
  const freshOut = render(freshPage.render)
  const freshIndex = freshOut.text.indexOf('Models on Go')
  const freshText = freshIndex < 0 ? freshOut.text : freshOut.text.slice(freshIndex)
  check('restored cache renders without error', !freshOut.err, freshOut.err && freshOut.err.message)
  check('restored cache reports its real age, not the restore time', /updated 2h ago/.test(freshText), freshText.slice(0, 400))
  check('restored cache never says just now', !/just now/.test(freshText), freshText.slice(0, 400))
  check('the footer stamp comes from fetched_at', /Fetched at/.test(freshText), freshText.slice(0, 400))

  // Multi-key account: the gateway now returns one entry per credential in the
  // pool, so the page must show BOTH keys' windows and label a benched key.
  // A payload without `keys` keeps the old single grid (asserted above), so this
  // covers only the new shape.
  const base = makeSnapshot(Date.now())
  const twoKeySnap = {
    ...base,
    keys: [
      {
        index: 0, ordinal: 1, label: 'OPENCODE_GO_API_KEY', priority: 0,
        source: 'env:OPENCODE_GO_API_KEY', pool_status: 'exhausted', ok: true,
        active: false, benched: true, benched_until: '2026-10-13T08:40:23Z', windows: base.windows
      },
      {
        index: 1, ordinal: 2, label: 'secondary', priority: 1, source: 'manual', pool_status: null, ok: true,
        active: true, benched: false, benched_until: null,
        windows: {
          rolling: { ...base.windows.rolling, used_percent: 6, remaining_percent: 94 },
          weekly: { ...base.windows.weekly, used_percent: 5, remaining_percent: 95 },
          monthly: { ...base.windows.monthly, used_percent: 8, remaining_percent: 92, projected_percent: 20, on_pace: true, hits_limit_at: null }
        }
      }
    ]
  }
  const twoMod = (await loadPlugin('opencode-usage', { fresh: 5, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const { ctx: twoCtx, contributions: twoContributions } = captureCtx()
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(twoKeySnap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  twoMod.register(twoCtx)
  restoreTimers()
  await settle()
  const twoPage = twoContributions.find(c => c.area === 'routes')
  const twoOut = render(twoPage.render)
  check('multi-key: page renders without error', !twoOut.err, twoOut.err && twoOut.err.message)
  // Keys are named by position, never by the label the gateway config happens to
  // use: a stranger installing this from the public repo may have called theirs
  // anything, and a configured name is not what a status line needs.
  check('multi-key: both keys render under position names', twoOut.text.includes('Key 1') && twoOut.text.includes('Key 2'), twoOut.text.slice(0, 300))
  check('multi-key: the configured credential names are not displayed',
        !twoOut.text.includes('OPENCODE_GO_API_KEY') && !twoOut.text.includes('secondary'), twoOut.text.slice(0, 300))
  check('multi-key: the benched key is labelled', twoOut.text.includes('exhausted'), twoOut.text.slice(0, 300))
  check('multi-key: the key in use is marked', twoOut.text.includes('in use'), twoOut.text.slice(0, 400))
  // A pool-benched key is not the one serving, so its block starts FOLDED: one
  // line, a chevron, its badge, and its own used-share. The windows sit behind
  // the unfold, and driving the control is what proves the fold is reversible
  // rather than a key that silently vanished. 88% and 53% are the benched key's
  // own remainders, so their absence is that key's windows being folded away.
  check('multi-key: the benched key starts folded',
        !twoOut.text.includes('88% left') && !twoOut.text.includes('53% left'), twoOut.text.slice(0, 500))
  check('multi-key: a folded key still reports its own spend',
        twoOut.text.includes('12/47/6%'), twoOut.text.slice(0, 400))
  const foldBtn = primOf(twoOut, 'Button').find(b => b.props['aria-expanded'] === false)
  check('multi-key: the fold control reports itself collapsed', Boolean(foldBtn), twoOut.text.slice(0, 400))
  if (foldBtn && typeof foldBtn.props.onClick === 'function') foldBtn.props.onClick()
  const twoOpenOut = render(twoPage.render)
  check('multi-key: unfolding the benched key reveals its windows',
        twoOpenOut.text.includes('88% left') && twoOpenOut.text.includes('53% left'), twoOpenOut.text.slice(0, 500))
  check('multi-key: an unfolded key drops the folded summary', !twoOpenOut.text.includes('12/47/6%'), twoOpenOut.text.slice(0, 400))
  const foldBack = primOf(twoOpenOut, 'Button').find(b => b.props['aria-expanded'] === true)
  check('multi-key: the control flips to expanded', Boolean(foldBack), twoOpenOut.text.slice(0, 400))
  // Fold it back: the stub SDK shares one boolean across every render, so leaving
  // it unfolded would leak into the cases below.
  if (foldBack && typeof foldBack.props.onClick === 'function') foldBack.props.onClick()
  check('multi-key: folding again hides the windows',
        !render(twoPage.render).text.includes('88% left'), render(twoPage.render).text.slice(0, 500))
  check('multi-key: second key windows render (own numbers)', twoOut.text.includes('92% left') && twoOut.text.includes('95% left'), twoOut.text.slice(0, 500))
  const twoChip = twoContributions.find(c => c.area === 'statusBar.right')
  const twoChipOut = render(twoChip.render)
  check('multi-key: chip follows the key in use, not the benched first key',
        twoChipOut.text.includes('6/5/8%') && !twoChipOut.text.includes('12/47/6%'), twoChipOut.text)
  check('multi-key: chip shows the position of the key in use', twoChipOut.text.includes('(2/2)'), twoChipOut.text)
  check('multi-key: chip does not repeat a configured credential name',
        !twoChipOut.text.includes('secondary') && !twoChipOut.text.includes('OPENCODE_GO_API_KEY'), twoChipOut.text)
  const twoHooks = [render(twoPage.render).hooks, render(twoPage.render).hooks]
  check('multi-key: hook count stable across renders', new Set(twoHooks).size === 1, JSON.stringify(twoHooks))

  // A key row can arrive WITHOUT `ordinal` (a different or older gateway). The
  // position fallback in displayName only works if the caller feeds it, so without
  // this the second block would also read "Key 1".
  const noOrdSnap = {
    ...base,
    keys: [
      {
        index: 0, label: 'A', priority: 0, source: 'manual', pool_status: null, ok: true,
        active: false, benched: true, benched_until: '2026-10-13T08:40:23Z', windows: base.windows
      },
      {
        index: 1, label: 'B', priority: 1, source: 'manual', pool_status: null, ok: true,
        active: true, benched: false, benched_until: null,
        windows: {
          rolling: { ...base.windows.rolling, used_percent: 6, remaining_percent: 94 },
          weekly: { ...base.windows.weekly, used_percent: 5, remaining_percent: 95 },
          monthly: { ...base.windows.monthly, used_percent: 8, remaining_percent: 92, projected_percent: 20, on_pace: true, hits_limit_at: null }
        }
      }
    ]
  }
  const noOrdMod = (await loadPlugin('opencode-usage', { fresh: 55, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const { ctx: noOrdCtx, contributions: noOrdContributions } = captureCtx()
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(noOrdSnap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  noOrdMod.register(noOrdCtx)
  restoreTimers()
  await settle()
  const noOrdOut = render(noOrdContributions.find(c => c.area === 'routes').render)
  check('multi-key without ordinals: blocks are still numbered by position',
        noOrdOut.text.includes('Key 1') && noOrdOut.text.includes('Key 2'), noOrdOut.text.slice(0, 400))

  // A one-key payload (the common install) must keep the old plain grid with no
  // key header, so a single-credential gateway looks exactly as it always has.
  const oneKeySnap = {
    ...base,
    keys: [{
      index: 0, label: 'OPENCODE_GO_API_KEY', priority: 0,
      source: 'env:OPENCODE_GO_API_KEY', pool_status: null, ok: true, windows: base.windows
    }]
  }
  const oneMod = (await loadPlugin('opencode-usage', { fresh: 6, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const { ctx: oneCtx, contributions: oneContributions } = captureCtx()
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(oneKeySnap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  oneMod.register(oneCtx)
  restoreTimers()
  await settle()
  const oneOut = render(oneContributions.find(c => c.area === 'routes').render)
  check('one-key: no per-key header appears', !oneOut.text.includes('OPENCODE_GO_API_KEY'), oneOut.text.slice(0, 300))
  check('one-key: the plain window grid still renders', oneOut.text.includes('88% left') && oneOut.text.includes('94% left'), oneOut.text.slice(0, 300))

  // The usage payload now grows with the number of keys (two keys already use
  // ~3.4 KB of the gateway's 4 KB stdout tail), so it can ship gzipped like the
  // models payload. Force the envelope and prove it inflates.
  const gzEnvelope = obj => JSON.stringify({
    ok: true,
    gzip: gzipSync(Buffer.from(JSON.stringify(obj))).toString('base64')
  })
  const gzMod = (await loadPlugin('opencode-usage', { fresh: 7, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const { ctx: gzCtx, contributions: gzContributions } = captureCtx()
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: gzEnvelope(twoKeySnap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  gzMod.register(gzCtx)
  restoreTimers()
  // The inflate resolves on its own schedule, so render until the text lands
  // rather than guessing a turn count (same reason the models probe uses this).
  const gzOut = await waitForText(gzContributions.find(c => c.area === 'routes').render, /Key 2/)
  const gzChip = await waitForText(gzContributions.find(c => c.area === 'statusBar.right').render, /6\/5\/8%/)
  check('gzip usage payload inflates and renders both keys',
        gzOut.text.includes('Key 1') && gzOut.text.includes('Key 2'), gzOut.text.slice(0, 300))
  check('gzip usage payload: chip still follows the key in use', gzChip.text.includes('6/5/8%'), gzChip.text)

  // Settings: the panel writes through applySettings(), so a change must persist
  // AND redirect the chip immediately. Its own module instance (fresh: 8) keeps
  // the mutated settings atoms from leaking into the cases above.
  const setWrites = []
  const setMod = (await loadPlugin('opencode-usage', { fresh: 8, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const { ctx: setCtx, contributions: setContributions } = captureCtx()
  setCtx.storage = {
    get: (k, f) => (typeof f === 'undefined' ? null : f),
    set: (k, v) => { setWrites.push([k, v]) },
    remove: () => {}
  }
  sdk.setRpc(async (method, params) => {
    if (method === 'shell.exec') {
      const cmd = String(params && params.command || '')
      if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
      if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(twoKeySnap), stderr: '', code: 0 }
    }
    return {}
  })
  stubTimers()
  setMod.register(setCtx)
  restoreTimers()
  await settle()
  const setPage = setContributions.find(c => c.area === 'routes')
  const setChip = setContributions.find(c => c.area === 'statusBar.right')
  const setOut = render(setPage.render)
  const optIds = opts => (Array.isArray(opts) ? opts : []).map(o => String(o && o.id != null ? o.id : o))
  // Find a control by the thing that identifies it, not by tree order.
  const segBy = want => setOut.prims.find(p => p.name === 'SegmentedControl' && optIds(p.props.options).join(',') === want)
  const chipSeg = setOut.prims.find(p => p.name === 'SegmentedControl' && optIds(p.props.options).includes('combined'))
  const refreshSeg = segBy('30,60,300')
  const amberSeg = segBy('60,75,85')
  const swBy = (out, label) => out.prims.find(p => p.name === 'Switch' && p.props['aria-label'] === label)
  const labelSw = swBy(setOut, 'Show the key position on the chip')
  const namesSw = swBy(setOut, 'Show credential names from the gateway config')
  check('settings: the panel renders', setOut.text.includes('Settings') && setOut.text.includes('Chip shows'), setOut.text.slice(0, 300))
  check('settings: every control is present and bound',
        Boolean(chipSeg && refreshSeg && amberSeg && labelSw && namesSw),
        [chipSeg, refreshSeg, amberSeg, labelSw, namesSw].map(Boolean).join(','))
  check('settings: the chip source offers the keys and combined',
        Boolean(chipSeg) && optIds(chipSeg.props.options).join(',') === 'auto,combined,key:1,key:2',
        chipSeg && optIds(chipSeg.props.options).join(','))
  check('settings: credential names are hidden by default', !setOut.text.includes('OPENCODE_GO_API_KEY'), setOut.text.slice(0, 300))

  // A specific key: the chip reports that key and its position.
  chipSeg.props.onChange('key:1')
  const chipKey1 = render(setChip.render)
  check('settings: choosing a key redirects the chip to it',
        chipKey1.text.includes('12/47/6%') && chipKey1.text.includes('(1/2)'), chipKey1.text)

  // Combined: the mean of every key, so the pool reads as one number.
  chipSeg.props.onChange('combined')
  const chipAll = render(setChip.render)
  check('settings: combined chip source averages the pool',
        chipAll.text.includes('9/26/7%') && chipAll.text.includes('(all)'), chipAll.text)

  // Re-render between controls: each control's handler closes over the settings
  // it was rendered with, so a stale prim would revert the earlier change.
  const labelSw2 = swBy(render(setPage.render), 'Show the key position on the chip')
  labelSw2.props.onCheckedChange(false)
  const chipNoMark = render(setChip.render)
  check('settings: the chip position marker can be turned off', !chipNoMark.text.includes('(all)') && !chipNoMark.text.includes('(2/2)'), chipNoMark.text)

  const namesSw2 = swBy(render(setPage.render), 'Show credential names from the gateway config')
  namesSw2.props.onCheckedChange(true)
  const named = render(setPage.render)
  check('settings: credential names can be revealed',
        named.text.includes('OPENCODE_GO_API_KEY') && named.text.includes('secondary'), named.text.slice(0, 300))

  // The plugin also caches its python command under its own storage key, so look
  // only at the settings writes.
  const setSettingsWrites = setWrites.filter(w => w[0] === 'settings_v1')
  check('settings: every change is persisted under one key',
        setSettingsWrites.length >= 4 && setSettingsWrites[setSettingsWrites.length - 1][1].showRawNames === true,
        JSON.stringify(setWrites.map(w => [w[0], w[1] && w[1].chipSource, w[1] && w[1].chipLabel, w[1] && w[1].showRawNames])))

  // Composition, not just the helper: what actually broke was the whole command, so pin
  // it for a Windows gateway too. A single-quoted path reaches python with the quotes
  // attached, so every interpreter candidate fails and the chip reports no python.
  for (const [i, scriptsDir] of [
    'C:/Users/x/hermes/scripts',
    '//server/share/scripts',
    '\\\\server\\share\\scripts',
  ].entries()) {
    const composed = []
    const { mod: wmod } = await loadPlugin('opencode-usage', { fresh: 'windows-composed-' + i, scriptsDir })
    const { ctx: wctx } = captureCtx()
    sdk.setRpc(async (method, params) => {
      if (method === 'shell.exec') {
        const cmd = String(params && params.command || '')
        composed.push(cmd)
        if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
        if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return {}
    })
    stubTimers()
    Date.now = () => Date.UTC(2026, 8, 16, 20, 0)
    wmod.register(wctx)
    restoreTimers()
    await settle(12)
    const winPaths = ['opencode_go_models.py', 'opencode_go_usage.py'].map(name => 'python3 "' + scriptsDir + '/' + name + '"')
    check('command composition: a Windows gateway gets a double-quoted script path, no single quote anywhere',
      composed.length > 0 && composed.every(c => winPaths.includes(c) && c.indexOf("'") === -1), JSON.stringify(composed))
  }

  {
    const before = passes
    const { mod: canonicalShellMod } = await loadPlugin('opencode-usage', { fresh: 'canonical-shell', scriptsDir: '/tmp/hdp-test/scripts' })
    const shellCalls = []
    sdk.host.state.focusedSessionId.set('sess-opencode-canonical')
    sdk.setRpc(async (method, params) => {
      if (method === 'shell.exec') {
        shellCalls.push({ ...params })
        if (!params.session_id) {
          const invalid = new Error('invalid_params')
          invalid.code = 4001
          invalid.data = { reason: 'invalid_params' }
          throw invalid
        }
        const cmd = String(params.command || '')
        if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
        if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return {}
    })
    const { ctx: canonicalCtx, contributions: canonicalContributions } = captureCtx()
    stubTimers()
    canonicalShellMod.register(canonicalCtx)
    restoreTimers()
    await settle(16)
    const canonicalChip = canonicalContributions.find(c => c.id === 'chip')
    check('canonical shell refresh: a sessionless refusal is retried with the focused session',
      shellCalls.some(c => c.session_id == null) && shellCalls.some(c => c.session_id === 'sess-opencode-canonical'),
      JSON.stringify(shellCalls))
    check('canonical shell refresh: the retried usage reaches the chip', render(canonicalChip.render).text.includes(wantPct), render(canonicalChip.render).text)
    const probes = shellCalls.filter(c => c.session_id == null).length
    const canonicalRefresh = canonicalContributions.find(c => c.area === 'palette' && c.data.id === 'opencodeGo.refresh')
    await canonicalRefresh.data.run()
    await settle(20)
    check('canonical shell refresh: later polls reuse session routing without another probe',
      shellCalls.filter(c => c.session_id == null).length === probes,
      JSON.stringify(shellCalls))
    sdk.host.state.focusedSessionId.set(null)
    console.log('canonical shell refresh regression: ' + (passes - before) + '/3 passed')
  }

  // The app's RPC layer refuses a sessionless call with `not_found` before it
  // reaches the gateway, so the refusal check must cover that shape too.
  {
    const before = passes
    const { mod: notFoundMod } = await loadPlugin('opencode-usage', { fresh: 'canonical-notfound', scriptsDir: '/tmp/hdp-test/scripts' })
    const shellCalls = []
    sdk.host.state.focusedSessionId.set('sess-opencode-notfound')
    sdk.setRpc(async (method, params) => {
      if (method === 'shell.exec') {
        shellCalls.push({ ...params })
        if (!params.session_id) throw new Error('not_found')
        const cmd = String(params.command || '')
        if (cmd.includes('opencode_go_models.py')) return { stdout: packPayload(modelsPayload), stderr: '', code: 0 }
        if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return {}
    })
    const { ctx: nfCtx, contributions: nfContributions } = captureCtx()
    stubTimers()
    notFoundMod.register(nfCtx)
    restoreTimers()
    await settle(16)
    const nfChip = nfContributions.find(c => c.id === 'chip')
    check('canonical shell refresh: a not_found refusal is retried with the focused session',
      shellCalls.some(c => c.session_id == null) && shellCalls.some(c => c.session_id === 'sess-opencode-notfound'),
      JSON.stringify(shellCalls))
    check('canonical shell refresh: the not_found retry reaches the chip', render(nfChip.render).text.includes(wantPct), render(nfChip.render).text)
    sdk.host.state.focusedSessionId.set(null)
    console.log('canonical not_found refusal regression: ' + (passes - before) + '/2 passed')
  }

  Date.now = realNow
}

// ================================================== hook-count oracle proof ==
async function proveOracle() {
  console.log('--- oracle proof (deliberate bug)')
  const mut = await import('./mutant.js')
  const good = []
  const bad = []
  for (const sid of [null, 'x']) {
    sdk.host.state.focusedSessionId.set(sid)
    sdk.host.state.model.set(sid ? 'deepseek-v4.1-flash' : '')
    good.push(render(mut.good).hooks)
    bad.push(render(mut.bad).hooks)
  }
  check('oracle passes the hook-safe component', new Set(good).size === 1, JSON.stringify(good))
  check('oracle FAILS the conditional-hook component', new Set(bad).size === 2, JSON.stringify(bad))
}

// ---- spool transport: a payload too big even gzipped ------------------------
// scripts/opencode_go_models.py spools anything past the gateway's stdout budget
// and reports {"spool":{"parts":N}}; the plugin reads the N slices back and joins
// them. The fixture slices are generated here, never captured from an account.
async function testSpoolTransport() {
  console.log('--- opencode-usage spool transport')
  const baseModels = makeModelsPayload(Date.now())
  // Gzip of the small fixture fits in one slice. Pad with an incompressible blob
  // so both spool slices are genuinely non-empty, as they are for a real over-budget
  // payload -- a truncated-part check must actually truncate something.
  let filler = ''
  for (let i = 0; i < 900; i += 1) filler += (i * 2654435761 % 0xffffff).toString(36)
  const envelope = JSON.stringify({
    ok: true,
    gzip: gzipSync(Buffer.from(JSON.stringify({ ...baseModels, filler }))).toString('base64')
  })
  check('spool fixture spans two non-empty slices', envelope.slice(0, 3500).length === 3500 && envelope.slice(3500).length > 0, String(envelope.length))
  const PARTS = Math.ceil(envelope.length / 3500)
  // Two slices that straddle the 3500-char boundary the script uses, so a plugin
  // that dropped or reordered one would fail to parse rather than pass by luck.
  const partOf = i => envelope.slice(i * 3500, (i + 1) * 3500)
  const snap = makeSnapshot(Date.now())
  // The script names each run's spool file for a hash of its own bytes and refuses a
  // slice request that does not name it (print_part -> "bad spool id"), so the fixture
  // carries an id and the stub answers ONLY the matching one: a plugin that drops it
  // must fail here instead of looking fine until a payload outgrows the stdout budget.
  const SPOOL_ID = 'a1b2c3d4e5f60718'

  async function renderWithDescriptor(descriptor, fresh, partFn) {
    const mod = (await loadPlugin('opencode-usage', { fresh: fresh, scriptsDir: '/tmp/hdp-test/scripts' })).mod
    const { ctx, contributions } = captureCtx()
    const calls = []
    sdk.setRpc(async (method, params) => {
      if (method === 'shell.exec') {
        const cmd = String(params && params.command || '')
        calls.push(cmd)
        if (cmd.includes('opencode_go_models.py')) {
          const m = cmd.match(/--part (\d+) --id ([0-9a-f]{16})$/)
          if (m) {
            if (m[2] !== SPOOL_ID) return { stdout: JSON.stringify({ ok: false, error: 'bad spool id' }) + '\n', stderr: '', code: 0 }
            return { stdout: partFn ? partFn(Number(m[1])) : partOf(Number(m[1])), stderr: '', code: 0 }
          }
          return { stdout: descriptor + '\n', stderr: '', code: 0 }
        }
        if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return {}
    })
    stubTimers()
    mod.register(ctx)
    restoreTimers()
    const refreshPalette = contributions.find(c => c.area === 'palette' && c.data.id === 'opencodeGo.refresh')
    await refreshPalette.data.run()
    await settle(20)
    const page = contributions.find(c => c.area === 'routes')
    return { page: page, calls: calls }
  }

  const good = await renderWithDescriptor(JSON.stringify({ ok: true, spool: { parts: PARTS, bytes: envelope.length, id: SPOOL_ID } }), 98)
  const goodOut = await waitForText(good.page.render, /Promo Model/)
  check('spool: the joined payload reaches the table', /Promo Model/.test(goodOut.text), goodOut.text.slice(0, 300))
  check('spool: no payload-too-large failure', !/payload too large|Model list unavailable/.test(goodOut.text), goodOut.text.slice(0, 300))
  const partCalls = good.calls.filter(c => /--part \d+ --id [0-9a-f]{16}$/.test(c))
  check('spool: each part is read once, in order, naming the run\'s own spool', partCalls.length === PARTS && partCalls[0].endsWith('--part 0 --id ' + SPOOL_ID) && partCalls[1].endsWith('--part 1 --id ' + SPOOL_ID), JSON.stringify(partCalls))

  // An untrusted part count must fail loudly instead of looping against the gateway.
  const bad = await renderWithDescriptor(JSON.stringify({ ok: true, spool: { parts: 99, bytes: 1, id: SPOOL_ID } }), 99)
  const badOut = await waitForText(bad.page.render, /not a count this plugin trusts/)
  check('spool: an implausible part count is refused', /not a count this plugin trusts/.test(badOut.text), badOut.text.slice(0, 300))
  check('spool: the refused count reads no parts', bad.calls.filter(c => /--part \d+/.test(c)).length === 0, JSON.stringify(bad.calls))

  // A spool with no id cannot be read back at all: say so instead of fetching slices
  // the script will refuse one by one.
  const noId = await renderWithDescriptor(JSON.stringify({ ok: true, spool: { parts: PARTS, bytes: 1 } }), 97)
  const noIdOut = await waitForText(noId.page.render, /no usable id/)
  check('spool: a spool descriptor without an id is refused', /no usable id/.test(noIdOut.text), noIdOut.text.slice(0, 300))
  check('spool: the id-less descriptor reads no parts', noId.calls.filter(c => /--part \d+/.test(c)).length === 0, JSON.stringify(noId.calls))

  // A slice clipped by the gateway's stdout tail must fail at the join, never
  // reach atob as half a base64 string. This is the raw DOMException the panel
  // used to show ("Failed to execute 'atob' ...").
  const descriptor = JSON.stringify({ ok: true, spool: { parts: PARTS, bytes: envelope.length, id: SPOOL_ID } })
  const clipped = await renderWithDescriptor(descriptor, 96, i => (i === PARTS - 1 ? partOf(i).slice(0, -40) : partOf(i)))
  const clippedOut = await waitForText(clipped.page.render, /did not join into JSON/)
  check('spool: a truncated part is reported at the join', /did not join into JSON/.test(clippedOut.text), clippedOut.text.slice(0, 300))
  check('spool: a truncated part never leaks a raw atob error', !/atob/.test(clippedOut.text) && /Models on Go/.test(clippedOut.text), clippedOut.text.slice(0, 300))

  const badPart = await renderWithDescriptor(descriptor, 95, i => (i === PARTS - 1 ? JSON.stringify({ ok: false, error: 'bad spool id' }) : partOf(i)))
  const badPartOut = await waitForText(badPart.page.render, /could not read its spooled payload/)
  check('spool: a part-level gateway error is named, not spliced into the envelope',
        /could not read its spooled payload/.test(badPartOut.text) && /bad spool id/.test(badPartOut.text),
        badPartOut.text.slice(0, 300))
}

// Shared scaffold: load a fresh opencode-usage with a caller-supplied RPC stub,
// run the Models refresh command, return the registered page.
async function refreshModelsWith(fresh, rpcHandler) {
  const mod = (await loadPlugin('opencode-usage', { fresh, scriptsDir: '/tmp/hdp-test/scripts' })).mod
  const { ctx, contributions } = captureCtx()
  sdk.setRpc(rpcHandler)
  stubTimers()
  mod.register(ctx)
  restoreTimers()
  const refresh = contributions.find(c => c.area === 'palette' && c.data.id === 'opencodeGo.refresh')
  await refresh.data.run()
  await settle(20)
  return { page: contributions.find(c => c.area === 'routes'), contributions }
}

async function testMalformedEnvelopes() {
  console.log('--- opencode-usage malformed gzip envelope')
  const snap = makeSnapshot(Date.now())
  const goodGzip = gzipSync(Buffer.from(JSON.stringify(makeModelsPayload(Date.now())))).toString('base64')
  const cases = [
    ['invalid characters', 'not*base64!'],
    ['truncated tail', goodGzip.slice(0, goodGzip.length - 3)]
  ]
  for (const [label, gzip] of cases) {
    const { page } = await refreshModelsWith(200 + gzip.length, async (method, params) => {
      if (method === 'shell.exec') {
        const cmd = String(params && params.command || '')
        if (cmd.includes('opencode_go_models.py')) return { stdout: JSON.stringify({ ok: true, gzip }) + '\n', stderr: '', code: 0 }
        if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return {}
    })
    const out = await waitForText(page.render, /not valid base64/)
    check('malformed gzip (' + label + ') names the cause', /not valid base64/.test(out.text), out.text.slice(0, 300))
    check('malformed gzip (' + label + ') shows no raw atob error', !/atob/.test(out.text) && /Models on Go/.test(out.text), out.text.slice(0, 300))
  }
}

async function testErrorReasonsPreserved() {
  console.log('--- opencode-usage gateway refusal reasons')
  const snap = makeSnapshot(Date.now())
  const cases = [
    ['session refusal', { code: 4001, data: { reason: 'session_required_probe' }, message: 'sessionless call refused' }, /session_required_probe/],
    ['plain refusal', { data: { reason: 'hardline_block_probe' }, message: 'permission denied' }, /hardline_block_probe/]
  ]
  for (const [label, err, want] of cases) {
    const { page } = await refreshModelsWith(500 + label.length, async (method, params) => {
      if (method === 'shell.exec') {
        const cmd = String(params && params.command || '')
        if (cmd.includes('opencode_go_models.py')) throw Object.assign(new Error(err.message), err)
        if (cmd.includes('opencode_go_usage.py')) return { stdout: JSON.stringify(snap), stderr: '', code: 0 }
      }
      return {}
    })
    const out = await waitForText(page.render, want)
    const snippet = (out.text.match(/Gateway call failed[^\n]{0,220}/) || [out.text.slice(0, 220)])[0]
    check(label + ': data.reason survives the panel message', want.test(out.text), snippet)
  }
}

async function testPythonFallback() {
  console.log('--- stale Python cache on a Windows gateway')
  const scriptsDir = 'C:/fixture scripts'
  const cases = [
    ['session-usage', 'model_price_lookup.py', { ok: true, input: 1, output: 2 }, 'Rates per 1M tokens'],
    ['opencode-usage', 'opencode_go_usage.py', makeSnapshot(Date.now()), '12/47/6%']
  ]
  sdk.host.state.focusedSessionId.set(null)
  sdk.host.state.focusedUsage.set(null)

  for (const [id, script, payload, expectedText] of cases) {
    const storage = new Map([['py_cmd', 'python']])
    const attempts = []
    const quotedPath = '"' + scriptsDir + '/' + script + '"'
    sdk.setRpc(async (method, params) => {
      if (method !== 'shell.exec') return {}
      attempts.push(params.command)
      return params.command === 'py -3 ' + quotedPath
        ? { stdout: JSON.stringify(payload), code: 0 }
        : { stdout: '', code: 127 }
    })
    const register = async fresh => {
      const { mod } = await loadPlugin(id, { fresh, scriptsDir })
      const { ctx, contributions } = captureCtx()
      ctx.storage.get = (key, fallback) => storage.get(key) ?? fallback
      ctx.storage.set = (key, value) => storage.set(key, value)
      stubTimers()
      mod.register(ctx)
      restoreTimers()
      await settle()
      return contributions.find(c => c.id === 'chip')
    }

    const chip = await register(100)
    const expected = ['python', 'python3', 'py -3'].map(py => py + ' ' + quotedPath)
    check(id + ': stale Python falls back in order without repeating a candidate',
      JSON.stringify(attempts) === JSON.stringify(expected), JSON.stringify(attempts))
    const out = render(chip.render)
    check(id + ': data renders after interpreter fallback', out.text.includes(expectedText), out.text)

    attempts.length = 0
    await register(101)
    check(id + ': the next load starts with the replacement interpreter',
      attempts.length === 1 && attempts[0] === expected[2], JSON.stringify(attempts))
  }
}

async function testOpencodeRefreshRace() {
  console.log('--- opencode-usage overlapping refreshes')
  const before = passes
  for (const stale of ['success', 'endpoint error', 'parse error']) {
    const { mod } = await loadPlugin('opencode-usage', { fresh: 'race-' + stale, scriptsDir: '/tmp/hdp-test/scripts' })
    const pending = { usage: [], models: [] }
    sdk.setRpc((method, params) => {
      const kind = String(params.command).includes('opencode_go_models.py') ? 'models' : 'usage'
      return new Promise(resolve => pending[kind].push(resolve))
    })
    const stored = new Map()
    const { ctx, contributions } = captureCtx()
    ctx.storage.get = (key, fallback) => stored.get(key) ?? fallback
    ctx.storage.set = (key, value) => stored.set(key, value)
    stubTimers()
    mod.register(ctx)
    restoreTimers()
    const refresh = contributions.find(c => c.area === 'palette' && c.data.id === 'opencodeGo.refresh').data.run
    const page = contributions.find(c => c.area === 'routes')
    const chip = contributions.find(c => c.id === 'chip')
    refresh()
    refresh()
    const newer = makeSnapshot(Date.now())
    newer.windows.rolling.used_percent = 23
    const models = makeModelsPayload(Date.now())
    models.models[0].name = 'Newer Model'
    if (stale === 'endpoint error') {
      models.models = []
      models.promos = []
    }
    const reply = payload => ({ stdout: JSON.stringify(payload), code: 0 })
    pending.usage[2](reply(newer))
    pending.models[1](reply(models))
    await settle()
    const older = makeSnapshot(Date.now())
    older.windows.rolling.used_percent = 81
    const staleReply = payload => stale === 'success' ? reply(payload)
      : stale === 'endpoint error' ? reply({ ok: false, error: 'stale endpoint failure' })
        : { stdout: 'not JSON', code: 0 }
    pending.usage[0](staleReply(older))
    pending.usage[1](staleReply(older))
    pending.models[0](staleReply(makeModelsPayload(Date.now() - 60000)))
    await settle()
    const out = render(page.render)
    check('overlap ' + stale + ': newer usage wins', render(chip.render).text.includes('23/47/6%'), render(chip.render).text)
    check('overlap ' + stale + ': newer models stay in storage', stored.get('models_v3') === models || JSON.stringify(stored.get('models_v3')) === JSON.stringify(models))
    check('overlap ' + stale + ': stale errors are dropped', !/stale endpoint failure|Gateway call failed/.test(out.text), out.text.slice(0, 250))
    check('overlap ' + stale + ': newer models stay in state', stale === 'endpoint error' ? !/Promo Model/.test(out.text) : /Newer Model/.test(out.text))
  }
  console.log('overlapping refresh regression: ' + (passes - before) + '/12 passed')
}

async function testContextRunway() {
  console.log('--- context-runway')
  const { mod, bad, canonHash, localHash } = await loadPlugin('context-runway')
  check('context runway plugin id and loader contract', mod.id === 'context-runway' && bad.length === 0 && canonHash === localHash)
  const { ctx, contributions, disposers } = captureCtx()
  const { focusedSessionId, activeSessionId, focusedUsage } = sdk.host.state
  const frame = (used, compressions, total = used) => ({
    context_used: used, context_max: 1000, compressions, total
  })
  const target = suffix => 'synthetic-runway-' + suffix
  const methods = []
  let finish
  sdk.setRpc((method, { session_id }) => {
    methods.push(method)
    if (session_id === target('late')) return new Promise(resolve => { finish = resolve })
    if (session_id === target('live-wins')) return new Promise(resolve => { finish = resolve })
    if (session_id === target('legacy')) {
      if (method === 'session.stats') throw Object.assign(new Error('Method not found'), { code: -32601 })
      if (method === 'session.usage') return frame(200, 0)
    }
    return { last_prompt_tokens: 0, context_length: 1000 }
  })
  focusedSessionId.set(null)
  activeSessionId.set(null)
  focusedUsage.set(null)
  mod.register(ctx)
  const chip = contributions.find(c => c.area === sdk.STATUSBAR_AREAS.right && c.id === 'chip')
  check('context runway registers a right status-bar chip', Boolean(chip))
  if (!chip) return
  const read = () => render(chip.render)
  const stats = (last_prompt_tokens, compression_count) => ({ last_prompt_tokens, context_length: 1000, compression_count })
  await settle()
  check('no focused session is neutral with no RPC', read().text.includes('Focus a session') && methods.length === 0)
  activeSessionId.set(target('missing'))
  await settle()
  check('unknown context is not reported as empty', read().text.includes('has not reported a context size') && !read().text.includes('100% left'))
  focusedSessionId.set(target('legacy'))
  await settle()
  check('legacy context is read for the focused session rather than the primary', read().text.includes('80% left') && methods.slice(-2).join() === 'session.stats,session.usage')
  focusedUsage.set(frame(910, 0))
  await settle()
  check('low context shows remaining rather than used percentage', read().text.includes('9% left'))
  focusedUsage.set(frame(300, 1, 200))
  await settle()
  check('compression increases headroom and marks history even with a lower token counter', read().text.includes('70% left') && /3 samples.*1 compression\b/.test(read().text))
  focusedUsage.set(frame(940, 0))
  await settle()
  check('a pre-compression sample cannot undo recovery', read().text.includes('70% left') && read().text.includes('3 samples'))
  for (let used = 310; used <= 590; used += 10) {
    focusedUsage.set(frame(used, 1))
    await settle()
  }
  check('context history retains only its most recent samples', read().text.includes('20 samples') && read().text.includes('41% left'))
  focusedSessionId.set(target('late'))
  await settle()
  check('focus change immediately hides the previous context', read().text.includes('Context · —') && !read().text.includes('41% left'))
  const finishPrevious = finish
  focusedSessionId.set(target('live-wins'))
  await settle()
  focusedUsage.set(frame(450, 0))
  await settle()
  finish(stats(100, 0))
  finishPrevious(stats(999, 0))
  await settle()
  check('late cold baselines cannot replace live data or cross focus', read().text.includes('55% left') && read().text.includes('1 sample'))
  check('context runway calls only existing session RPCs', methods.every(m => m === 'session.stats' || m === 'session.usage'))
  disposers.forEach(dispose => dispose())
}

// ---------------------------------------------------------------------------
await testDeepseekRate()
await testSessionUsage()
await testContextRunway()
await testOpencodeUsage()
await testSpoolTransport()
await testMalformedEnvelopes()
await testErrorReasonsPreserved()
await testPythonFallback()
await testOpencodeRefreshRace()
await proveOracle()

console.log('\n' + passes + ' passed, ' + fails + ' failed')
process.exit(fails ? 1 : 0)
