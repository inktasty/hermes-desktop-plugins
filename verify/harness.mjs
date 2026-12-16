// Offline harness for Usage Kit (desktop/plugin.js): real file import, stub SDK,
// v1.0.4 runtime-loader import scanner, hook-count oracle + mutant proof,
// 192-hour UTC peak-tier sweep, and full ctx.rest contract checks.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as sdk from '@hermes/plugin-sdk'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_FILE = process.env.PLUGIN_FILE
  ? path.resolve(process.env.PLUGIN_FILE)
  : process.env.PLUGIN_SRC
    ? (fs.existsSync(path.resolve(process.env.PLUGIN_SRC, 'plugin.js'))
        ? path.resolve(process.env.PLUGIN_SRC, 'plugin.js')
        : path.resolve(process.env.PLUGIN_SRC))
    : path.join(HERE, '..', 'desktop', 'plugin.js')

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

// ---- v1.0.4 app loader scan (copied verbatim from contrib/runtime-loader.ts) ----
const importSpecifierRe = () => /(from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\2/g
const regexKeywordRe = /^(?:await|case|delete|do|else|in|instanceof|new|of|return|throw|typeof|void|yield)$/

function isRegexStart(source, slash) {
  let j = slash - 1
  while (j >= 0 && /\s/.test(source[j])) j -= 1
  if (j < 0) return true
  const prev = source[j]
  if (prev === '+' || prev === '-') return source[j - 1] !== prev
  if (prev === ')' || prev === ']' || prev === "'" || prev === '"' || prev === '`') return false
  if (prev === '}') return true
  if (/[A-Za-z0-9_$]/.test(prev)) {
    let k = j
    while (k >= 0 && /[A-Za-z0-9_$]/.test(source[k])) k -= 1
    if (source[k] === '.') return false
    return regexKeywordRe.test(source.slice(k + 1, j + 1))
  }
  return true
}

function regexEnd(source, slash) {
  let j = slash + 1
  let inClass = false
  while (j < source.length) {
    const c = source[j]
    if (c === '\\') {
      j += 2
    } else if (c === '\n') {
      return -1
    } else if (c === '[') {
      inClass = true
      j += 1
    } else if (c === ']') {
      inClass = false
      j += 1
    } else if (c === '/' && !inClass) {
      j += 1
      while (j < source.length && /[A-Za-z]/.test(source[j])) j += 1
      return j
    } else {
      j += 1
    }
  }
  return -1
}

function codeRanges(source) {
  const ranges = []
  const stack = []
  let state = 'code'
  let codeStart = 0
  let i = 0
  const closeCode = end => {
    if (end > codeStart) ranges.push([codeStart, end])
  }
  while (i < source.length) {
    const ch = source[i]
    const next = i + 1 < source.length ? source[i + 1] : ''
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        closeCode(i); state = 'line-comment'; i += 2
      } else if (ch === '/' && next === '*') {
        closeCode(i); state = 'block-comment'; i += 2
      } else if (ch === "'") {
        closeCode(i); state = 'single'; i += 1
      } else if (ch === '"') {
        closeCode(i); state = 'double'; i += 1
      } else if (ch === '`') {
        closeCode(i); stack.push('template'); state = 'template'; i += 1
      } else if (ch === '/') {
        const end = isRegexStart(source, i) ? regexEnd(source, i) : -1
        if (end > 0) {
          closeCode(i); i = end; codeStart = i
        } else {
          i += 1
        }
      } else if (ch === '}' && stack[stack.length - 1] === 'expr') {
        closeCode(i); stack.pop(); state = 'template'; i += 1
      } else {
        i += 1
      }
      continue
    }
    if (state === 'line-comment') {
      if (ch === '\n') { state = 'code'; codeStart = i }
      i += 1
      continue
    }
    if (state === 'block-comment') {
      if (ch === '*' && next === '/') { i += 2; state = 'code'; codeStart = i }
      else i += 1
      continue
    }
    if (state === 'single' || state === 'double') {
      if (ch === '\\') i += 2
      else if (ch === (state === 'single' ? "'" : '"')) { i += 1; state = 'code'; codeStart = i }
      else if (ch === '\n') { i += 1; state = 'code'; codeStart = i }
      else i += 1
      continue
    }
    if (ch === '\\') i += 2
    else if (ch === '$' && next === '{') { stack.push('expr'); state = 'code'; i += 2; codeStart = i }
    else if (ch === '`') { stack.pop(); state = 'code'; i += 1; codeStart = i }
    else i += 1
  }
  closeCode(source.length)
  return ranges
}

function inCode(ranges, at) {
  for (const [start, end] of ranges) {
    if (at < start) return false
    if (at < end) return true
  }
  return false
}

const SDK_IMPORT_MAP = {
  '@hermes/plugin-sdk': 'blob:sdk',
  react: 'blob:react',
  'react/jsx-runtime': 'blob:jsx-runtime',
  'react/jsx-dev-runtime': 'blob:jsx-dev-runtime',
  'react-dom': 'blob:react-dom',
  'react-dom/client': 'blob:react-dom-client'
}

function rewriteSpecifiers(source) {
  const ranges = codeRanges(source)
  return source.replace(importSpecifierRe(), (whole, pre, quote, spec, offset) =>
    SDK_IMPORT_MAP[spec] && inCode(ranges, Number(offset)) ? `${pre}${quote}${SDK_IMPORT_MAP[spec]}${quote}` : whole
  )
}

function unsupportedImports(source) {
  const unsupported = new Set()
  const ranges = codeRanges(source)
  for (const m of source.matchAll(importSpecifierRe())) {
    const spec = m[3]
    if (!spec || !inCode(ranges, m.index ?? 0)) continue
    if (!SDK_IMPORT_MAP[spec]) unsupported.add(spec)
  }
  return [...unsupported]
}

// ---- tree walking & render --------------------------------------------------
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
    out.els.push({ tag: String(type), props: props || {} })
    walk(props && props.children, out)
    return
  }
  out.text.push(JSON.stringify(node))
}

function render(Comp, props) {
  sdk.counts.useValue = 0
  let err = null
  const out = { err, prims: [], text: [], titles: [], els: [] }
  try {
    const tree = Comp(props || {})
    walk(tree, out)
    out.text = out.text.join(' ').replace(/\s+/g, ' ')
  } catch (e) {
    err = e
    out.err = e
  }
  out.hooks = sdk.counts.useValue
  return out
}

const settle = async (n = 12) => {
  for (let i = 0; i < n; i += 1) await new Promise(r => setImmediate(r))
}

function primOf(out, name) {
  return out.prims.filter(p => p.name === name)
}

function captureCtx({ restHandler, initialStorage = {} } = {}) {
  const contributions = []
  const disposers = []
  const opened = []
  const copied = []
  const restCalls = []
  const localeRegistrations = []
  const localeDisposals = []
  const contribDisposals = []
  const store = new Map(Object.entries(initialStorage))
  const storageGets = []
  const ctx = {
    source: 'plugin:usage-kit',
    register: c => {
      contributions.push(c)
      return () => {
        contribDisposals.push(c.id)
        const idx = contributions.indexOf(c)
        if (idx >= 0) contributions.splice(idx, 1)
      }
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
    rest: async (p, opts) => {
      restCalls.push({ path: p, opts })
      if (restHandler) return restHandler(p, opts)
      return { ok: true }
    },
    socket: () => () => {},
    os: {
      openExternal: url => { opened.push(url); return Promise.resolve(true) },
      writeClipboard: text => { copied.push(text); return Promise.resolve(true) }
    },
    storage: {
      get: (k, f) => {
        storageGets.push({ key: k, hasFallback: arguments.length >= 2 })
        return store.has(k) ? store.get(k) : f
      },
      set: (k, v) => { store.set(k, v) },
      remove: k => { store.delete(k) }
    },
    i18n: {
      registerAppLocale: (id, reg) => {
        const entry = { id, reg, active: true }
        localeRegistrations.push(entry)
        return () => {
          if (entry.active) {
            entry.active = false
            localeDisposals.push(id)
          }
        }
      }
    }
  }
  ctx.storage.get = function (k, f) {
    storageGets.push({ key: k, hasFallback: arguments.length >= 2 })
    return store.has(k) ? store.get(k) : f
  }
  return {
    ctx, contributions, disposers, opened, copied, restCalls, store, storageGets,
    localeRegistrations, localeDisposals, contribDisposals
  }
}

// ---- timer capture ----------------------------------------------------------
const realSetInterval = globalThis.setInterval
const realClearInterval = globalThis.clearInterval
const realNow = Date.now
let timers = []
let clearedTimers = new Set()
function stubTimers() {
  timers = []
  clearedTimers = new Set()
  globalThis.setInterval = (fn, ms) => {
    const id = timers.length + 1
    timers.push({ id, fn, ms })
    return id
  }
  globalThis.clearInterval = id => { clearedTimers.add(id) }
}
function restoreTimers() {
  globalThis.setInterval = realSetInterval
  globalThis.clearInterval = realClearInterval
}

let copyCounter = 0
async function loadPlugin() {
  copyCounter += 1
  const dest = path.join(COPIES, 'usage-kit.' + copyCounter + '.js')
  const source = fs.readFileSync(PLUGIN_FILE, 'utf8')
  fs.writeFileSync(dest, source, 'utf8')
  const ns = await import(pathToFileURL(dest).href)
  return { ns, mod: ns.default, source }
}

function resetHostState() {
  sdk.host.state.focusedSessionId.set(null)
  sdk.host.state.activeSessionId.set(null)
  sdk.host.state.model.set('')
  sdk.host.state.focusedUsage.set(null)
  sdk.requests.length = 0
  sdk.navigations.length = 0
  sdk.haptics.length = 0
}

// ---- independent peak oracle ------------------------------------------------
const PEAK_BLOCKS = [[1, 4], [6, 10]]
function oraclePeak(ms) {
  const d = new Date(ms)
  const day = d.getUTCDay()
  if (day < 1 || day > 5) return false
  const h = d.getUTCHours()
  return PEAK_BLOCKS.some(([a, b]) => h >= a && h < b)
}

function viewerDateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    .format(new Date(Date.UTC(y, m - 1, d)))
}

function makeSnapshot(now, keys) {
  const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const windows = {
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
  }
  return {
    ok: true,
    fetched_at: iso(now),
    source: 'https://opencode.ai/zen/go/v1/usage',
    plan: 'OpenCode Go',
    keys: keys || [
      { index: 0, ordinal: 1, label: 'OPENCODE_GO_API_KEY', priority: 0, source: 'env:OPENCODE_GO_API_KEY', pool_status: 'ok', active: true, benched: false, benched_until: null, ok: true, windows }
    ],
    usable_keys: keys ? keys.length : 1,
    skipped_keys: [],
    windows,
    error: null
  }
}

function makeModelsPayload(now) {
  const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  return {
    ok: true,
    error: null,
    fetched_at: iso(now - 120000),
    docs_url: 'https://opencode.ai/v2/docs/console/go',
    api_base: 'https://opencode.ai/inference/go/v1',
    plan: {
      price_usd_month: 10,
      five_hour_share: 0.2,
      weekly_share: 0.5,
      notes: [{ name: 'Go plan', text: 'Shared monthly cap.' }]
    },
    promos: [
      { model_key: 'alpha-1', name: 'Alpha 1', label: '2x · Ends Dec 31', monthly_usd: 120, monthly_before_usd: 60 }
    ],
    counts: { served: 4, with_caps: 2, catalog_mismatch: 1, price_from_catalog: 1 },
    models: [
      {
        id: 'alpha-1', name: 'Alpha 1', input: 0.4, output: 1.6, cache_read: 0.04,
        monthly_usd: 120, monthly_by_plan: { go: 120, 'go-plus': 360 }, cap_source: 'api',
        req_month: 2500, released: '2026-09-22', promo: '2x · Ends Dec 31', in_docs: true,
        price_source: 'api', price_check: 'match',
        privacy: { training: 'not_used', retention: '0 days', zdr: true, note_key: 'alpha' },
        tiers: [{ label: '> 256K tokens', input: 1.2, output: 4.8, cache_read: 0.12 }]
      },
      {
        id: 'beta-2', name: 'Beta 2', input: 0.2, output: 0.8, cache_read: 0.02,
        monthly_usd: 60, cap_source: 'announcement',
        announcement: { note: 'Stealth $60 cap', source: 'https://x.com/opencode/status/1', date: '2026-09-04', cap_usd: 60 },
        req_month: 4000, released: '2026-06-01', promo: null, in_docs: false,
        price_source: 'catalog', price_check: 'differs',
        privacy: { training: 'used', retention: '30 days', zdr: false, note_key: null },
        tiers: []
      },
      {
        id: 'gamma-3', name: 'Gamma 3', input: 0.1, output: 0.3, cache_read: null,
        monthly_usd: null, cap_source: null, req_month: null, released: null, promo: null,
        in_docs: true, price_source: 'api', price_check: null,
        privacy: null, tiers: []
      },
      {
        id: 'delta-unpriced', name: 'Delta Unpriced', input: null, output: null, cache_read: null,
        monthly_usd: null, cap_source: null, req_month: null, released: null, promo: null,
        in_docs: false, price_source: 'docs', price_check: null,
        privacy: null, tiers: []
      }
    ],
    announcements: [
      { model_key: 'beta-2', name: 'Beta 2', note: 'Stealth $60 cap', source: 'https://x.com/opencode/status/1', date: '2026-09-04', cap_usd: 60 }
    ],
    privacy_notes: [
      { key: 'alpha', label: 'Alpha 1', text: 'Zero data retention guaranteed.' }
    ],
    docs_only: [],
    sources: { api: true, api_keyed: true, docs: true, catalog: true, catalog_age_s: 12.0 },
    errors: []
  }
}

// ---- tests ------------------------------------------------------------------

async function testStaticAndLoaderContract() {
  const { mod, source, ns } = await loadPlugin()
  const bad = unsupportedImports(source)
  check('loader: unsupportedImports() admits desktop/plugin.js', bad.length === 0, 'bad=' + bad.join(','))
  const rewritten = rewriteSpecifiers(source)
  check('loader: rewriteSpecifiers rewrites @hermes/plugin-sdk', rewritten.includes("'blob:sdk'"))
  check('loader: rewriteSpecifiers rewrites react', rewritten.includes("'blob:react'"))
  check('loader: rewriteSpecifiers rewrites react/jsx-runtime', rewritten.includes("'blob:jsx-runtime'"))

  // Verify F4 codeRanges ignores from-like text inside strings/comments
  const fakeWithString = "import { atom } from '@hermes/plugin-sdk'\nconst s = \"copy from 'other-pkg'\""
  check('loader: codeRanges ignores import-like text inside string', unsupportedImports(fakeWithString).length === 0)
  check('loader: codeRanges rejects real unsupported import', unsupportedImports("import x from 'evil-pkg'").includes('evil-pkg'))

  // Guard: no import-like syntax (`from '...'` / `import '...'`) inside any string literal
  const naiveImportRe = /(?:from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\1/
  const stringLitRe = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
  let bareFromHits = 0
  let m
  while ((m = stringLitRe.exec(source)) !== null) {
    if (naiveImportRe.test(m[2])) bareFromHits += 1
  }
  check('static: zero import-like syntax inside string literals', bareFromHits === 0, 'hits=' + bareFromHits)

  // Guard: no `key:` inside props object of jsx()/jsxs() (F6)
  const keyInPropsRe = /\bjsxs?\(\s*[^,]+,\s*\{[^}]*\bkey\s*:/g
  const keyHits = [...source.matchAll(keyInPropsRe)]
  check('static: zero key-in-props jsx() calls (F6)', keyHits.length === 0, 'hits=' + keyHits.length)

  // Guard: no shell.exec anywhere in desktop/plugin.js
  check('static: zero shell.exec references', !source.includes('shell.exec'))
  check('static: zero __HERMES_SCRIPTS__ tokens', !source.includes('__HERMES_SCRIPTS__'))

  // Guard: proof console.error line is the last statement of register()
  const regIdx = source.lastIndexOf('register(ctx)')
  const regBody = source.slice(regIdx)
  check('static: proof console.error line is last statement of register()',
    /console\.error\('\[plugins\] usage-kit loaded v' \+ VERSION\)\s*\}\s*\}\s*$/.test(regBody))

  check('export: plugin id is usage-kit', mod.id === 'usage-kit')
  check('export: VERSION is semver', /^\d+\.\d+\.\d+/.test(ns.VERSION))
}

async function testDeepseekRate() {
  resetHostState()
  stubTimers()
  const origErr = console.error
  const logged = []
  console.error = msg => logged.push(String(msg))
  try {
    const { mod } = await loadPlugin()
    const { ctx, contributions, disposers, storageGets } = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return { ok: true, name: 'usage-kit', version: '2.0.0', features: { opencode_go_key_present: true } }
        return { ok: true }
      }
    })
    sdk.setRpc(async (method) => {
      if (method === 'session.stats') return { model: 'deepseek/deepseek-v4', total_tokens: 100 }
      return {}
    })
    mod.register(ctx)
    await settle()

    check('register: emits proof line', logged.some(l => l.startsWith('[plugins] usage-kit loaded v')))
    check('storage: every get passes explicit fallback (F2)', storageGets.every(g => g.hasFallback))

    const dsContrib = contributions.find(c => c.id === 'deepseek-chip')
    check('deepseek: chip registered in statusBar.right', Boolean(dsContrib && dsContrib.area === 'statusBar.right'))

    // 192-hour UTC sweep against independent oracle
    const tickTimer = timers.find(t => t.ms === 20000)
    check('deepseek: 20s tick timer armed', Boolean(tickTimer))

    sdk.host.state.model.set('deepseek/deepseek-v4')
    sdk.host.state.focusedSessionId.set(null)
    let sweepOk = 0
    const hookCounts = new Set()
    for (let day = 14; day < 22; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        const ms = Date.UTC(2026, 8, day, hour, 30)
        Date.now = () => ms
        tickTimer.fn()
        const out = render(dsContrib.render)
        hookCounts.add(out.hooks)
        const expectedPeak = oraclePeak(ms)
        const badge = primOf(out, 'Badge')[0]
        const wantVariant = expectedPeak ? 'warn' : 'success'
        const wantText = expectedPeak ? 'Peak 2×' : 'Off-peak'
        if (!out.err && badge && badge.props.variant === wantVariant && badge.props.children === wantText) {
          sweepOk += 1
        }
      }
    }
    check('deepseek: 192-hour UTC sweep matches oracle (TZ=' + (process.env.TZ || 'default') + ')', sweepOk === 192, sweepOk + '/192')
    check('deepseek: hook count constant across all 192 renders', hookCounts.size === 1, [...hookCounts].join(','))

    // Non-DeepSeek model -> neutral 'none' variant
    Date.now = () => Date.UTC(2026, 8, 15, 2, 0) // Tuesday peak
    tickTimer.fn()
    sdk.host.state.model.set('anthropic/claude-sonnet')
    const neutralOut = render(dsContrib.render)
    check('deepseek: non-DeepSeek model uses neutral variant', primOf(neutralOut, 'Badge')[0]?.props.variant === 'none')
    check('deepseek: hook count unchanged on neutral render', hookCounts.has(neutralOut.hooks))

    // Weekend tooltip copy
    Date.now = () => Date.UTC(2026, 8, 19, 2, 0) // Saturday UTC
    tickTimer.fn()
    const wkndOut = render(dsContrib.render)
    check('deepseek: weekend tooltip drops window list', /off-peak all weekend/i.test(primOf(wkndOut, 'Tip')[0]?.props.label || ''))

    // Toggle off via settings -> returns null, hook count unchanged
    const pageContrib = contributions.find(c => c.id === 'page')
    const pageOut = render(pageContrib.render)
    const dsSwitch = primOf(pageOut, 'Switch').find(p => p.props['aria-label'] === 'DeepSeek peak-rate status chip')
    check('settings: DeepSeek feature switch present', Boolean(dsSwitch))
    dsSwitch.props.onCheckedChange(false)
    const hiddenOut = render(dsContrib.render)
    check('deepseek: disabled via Settings hides chip', hiddenOut.prims.length === 0 && hiddenOut.text === '')
    check('deepseek: hook count unchanged when disabled', hookCounts.has(hiddenOut.hooks))

    disposers.forEach(d => d())
    check('dispose: clears all timers', timers.every(t => clearedTimers.has(t.id)))
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

async function testSessionUsage() {
  resetHostState()
  stubTimers()
  const origErr = console.error
  console.error = () => {}
  try {
    const { mod, ns } = await loadPlugin()
    const { accumulate, mergeUsage, SessionPanel } = ns
    const nowPeak = Date.UTC(2026, 8, 15, 2, 0) // Tue 02:00 UTC (peak)
    const nowOff = Date.UTC(2026, 8, 15, 12, 0) // Tue 12:00 UTC (off-peak)

    // accumulate unit contracts
    const rates = { model: 'deepseek-v4', provider: 'opencode-go', input: 1, output: 2, cache_read: 0.1 }
    const s1 = accumulate(null, { prompt: 1000000, output: 500000, cache_hit_pct: 50 }, rates, nowOff, 'deepseek-v4')
    check('session: off-peak cost math exact', Math.abs(s1.usd - (0.5 * 1 + 0.5 * 0.1 + 0.5 * 2)) < 1e-9, String(s1.usd))
    check('session: off-peak flag false', s1.peak === false && s1.tierApplies === true)

    const s2 = accumulate(s1, { prompt: 2000000, output: 500000, cache_hit_pct: 0 }, rates, nowPeak, 'deepseek-v4')
    check('session: incremental peak 2x only prices new tokens', Math.abs(s2.usd - (s1.usd + 2.0)) < 1e-9, String(s2.usd))
    check('session: peak flag true during peak', s2.peak === true)

    // Model mismatch skips update
    const mismatch = accumulate(s2, { prompt: 3000000, output: 0 }, rates, nowPeak, 'other-model')
    check('session: model mismatch preserves previous estimate', mismatch === s2)

    // Date-only rates must not price
    const dateOnly = accumulate(null, { prompt: 1000000, output: 1000000 }, { model: 'x', released: '2026-09-22' }, nowOff, 'x')
    check('session: date-only rates do not accumulate cost', dateOnly === null)

    // mergeUsage: polled model wins over opportunistic live focusedUsage.model (F3)
    const merged = mergeUsage({ model: 'polled-model', provider: 'opencode-go', total: 500 }, { model: 'live-model', total: 700 })
    check('session: polled model is authoritative over live focusedUsage (F3)', merged.model === 'polled-model' && merged.total === 700)

    // Release date viewer-clock rendering
    const panelDated = render(SessionPanel, {
      u: { model: 'dated-model', total: 1000, input: 800, output: 200, calls: 1 },
      est: null,
      error: null,
      pollError: null,
      rates: { ok: true, model: 'dated-model', released: '2026-09-22' }
    })
    check('session: release date rendered in viewer timezone', panelDated.text.includes(viewerDateLabel('2026-09-22')), panelDated.text)
    check('session: date-only panel hides rate block', !panelDated.text.includes('Rates per 1M tokens'))

    // F7: pollError renders visibly in empty AND populated SessionPanel
    const panelPollErrEmpty = render(SessionPanel, {
      u: {}, est: null, error: null, pollError: 'gateway disconnected', rates: null
    })
    check('session: F7 empty panel shows poll error reason',
      panelPollErrEmpty.text.includes('This session') && panelPollErrEmpty.text.includes('gateway disconnected'),
      panelPollErrEmpty.text)

    // Full registration with ctx.rest('/price')
    const priceCalls = []
    let failRpc = false
    const { ctx, contributions, disposers } = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return { ok: true, name: 'usage-kit', version: '2.0.0', features: { opencode_go_key_present: true } }
        if (p.startsWith('/price')) {
          priceCalls.push(p)
          return { ok: true, model: 'deepseek-v4', provider: 'opencode-go', input: 1, output: 2, cache_read: 0.1, released: '2026-09-22' }
        }
        return { ok: true }
      }
    })
    sdk.setRpc(async (method) => {
      if (failRpc) throw new Error('synthetic rpc offline')
      if (method === 'session.stats') {
        return { model: 'deepseek-v4', provider: 'opencode-go', input_tokens: 1000000, prompt_tokens: 1000000, output_tokens: 0, total_tokens: 1000000, api_calls: 2 }
      }
      return {}
    })
    Date.now = () => nowOff
    sdk.host.state.focusedSessionId.set('sess-1')
    mod.register(ctx)
    await settle()

    check('session: calls ctx.rest /price with model and provider',
      priceCalls.some(p => p.includes('model=deepseek-v4') && p.includes('provider=opencode-go')),
      priceCalls.join(', '))

    const chipContrib = contributions.find(c => c.id === 'session-chip')
    const chipOut = render(chipContrib.render)
    check('session: chip renders computed cost', chipOut.text.includes('$1.00'), chipOut.text)

    // Simulate poll error on a fresh session -> chip stays mounted and panel shows reason (F7)
    failRpc = true
    sdk.host.state.focusedSessionId.set('sess-fail')
    const sessTimer = timers.find(t => t.ms === 120000)
    await sessTimer.fn()
    await settle()
    const failOut = render(chipContrib.render)
    check('session: F7 chip stays mounted on poll error', failOut.els.some(e => e.tag === 'button') && (failOut.text.includes('usage') || failOut.text.includes('$0.00')), failOut.text)
    check('session: F7 popover carries poll error reason', failOut.text.includes('synthetic rpc offline'), failOut.text)

    // Toggle off session feature -> returns null, hook count unchanged
    const pageContrib = contributions.find(c => c.id === 'page')
    const pageOut = render(pageContrib.render)
    const sessSwitch = primOf(pageOut, 'Switch').find(p => p.props['aria-label'] === 'Session usage cost chip')
    sessSwitch.props.onCheckedChange(false)
    const hiddenOut = render(chipContrib.render)
    check('session: disabled via Settings hides chip', hiddenOut.prims.length === 0)
    check('session: hook count unchanged when disabled', hiddenOut.hooks === chipOut.hooks)

    disposers.forEach(d => d())
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

async function testOpencodeUsageAndSettingsAndUpdateNudge() {
  resetHostState()
  stubTimers()
  const origErr = console.error
  console.error = () => {}
  try {
    const { mod, ns } = await loadPlugin()
    const now = Date.UTC(2026, 9, 15, 12, 0)
    Date.now = () => now

    // Pure helpers
    check('opencode: pageStale null is stale', ns.pageStale(null, now) === true)
    check('opencode: pageStale recent is fresh', ns.pageStale(now - 60000, now) === false)
    check('opencode: pageStale >30m is stale', ns.pageStale(now - 31 * 60000, now) === true)
    check('opencode: versionStatus gateway-newer', ns.versionStatus('2.0.0', '2.1.0') === 'gateway-newer')
    check('opencode: versionStatus gateway-older', ns.versionStatus('2.0.0', '1.9.0') === 'gateway-older')
    check('opencode: versionStatus match', ns.versionStatus('2.0.0', '2.0.0') === 'match')

    // Multi-key snap (Key 1 benched, Key 2 active)
    const baseSnap = makeSnapshot(now)
    const multiKeys = [
      { index: 0, ordinal: 1, label: 'pool-primary', priority: 0, source: 'env:OPENCODE_GO_API_KEY', pool_status: 'exhausted', active: false, benched: true, benched_until: null, ok: true, windows: {
        rolling: { ...baseSnap.windows.rolling, used_percent: 100, remaining_percent: 0 },
        weekly: { ...baseSnap.windows.weekly, used_percent: 80, remaining_percent: 20 },
        monthly: { ...baseSnap.windows.monthly, used_percent: 50, remaining_percent: 50 }
      } },
      { index: 1, ordinal: 2, label: 'pool-backup', priority: 1, source: 'env:OPENCODE_GO_API_KEY_2', pool_status: 'ok', active: true, benched: false, benched_until: null, ok: true, windows: baseSnap.windows }
    ]
    const selAuto = ns.chipSelection(multiKeys, ns.sanitizeSettings({}))
    check('opencode: chipSelection auto chooses active key 2/2', selAuto.marker === '2/2' && selAuto.windows[0].used_percent === 12)
    const selComb = ns.chipSelection(multiKeys, ns.sanitizeSettings({ chipSource: 'combined' }))
    check('opencode: chipSelection combined averages keys', selComb.marker === 'all' && Math.abs(selComb.windows[0].used_percent - 56) < 0.01)

    // Multi-key sort + filter
    const modelsPayload = makeModelsPayload(now)
    const sortedCost = ns.sortModels(modelsPayload.models, 'cost', 'asc')
    check('opencode: sortModels cost asc puts cheapest first and null last', sortedCost[0].id === 'gamma-3' && sortedCost[3].id === 'delta-unpriced')
    const sortedMulti = ns.sortModelsMulti(modelsPayload.models, [{ key: 'released', dir: 'desc' }, { key: 'cost', dir: 'asc' }])
    check('opencode: sortModelsMulti released desc puts newest first', sortedMulti[0].id === 'alpha-1')
    const zdrOnly = ns.filterModels(modelsPayload.models, { zdrOnly: true })
    check('opencode: filterModels zdrOnly keeps only ZDR models', zdrOnly.length === 1 && zdrOnly[0].id === 'alpha-1')

    // Full registration with gateway-newer version nudge
    let metaResp = { ok: true, name: 'usage-kit', version: '2.1.0', features: { opencode_go_key_present: true, opencode_go_key_count: 2 } }
    let usageResp = makeSnapshot(now, multiKeys)
    let modelsResp = modelsPayload

    const { ctx, contributions, disposers, opened, copied } = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return metaResp
        if (p === '/opencode/usage') return usageResp
        if (p === '/opencode/models') return modelsResp
        return { ok: true }
      }
    })
    mod.register(ctx)
    await settle()

    const pageContrib = contributions.find(c => c.id === 'page')
    const chipContrib = contributions.find(c => c.id === 'opencode-chip')
    const refreshCmd = contributions.find(c => c.id === 'refresh')
    refreshCmd.data.run()
    await settle()

    const pageOut = render(pageContrib.render)
    check('opencode: page renders without error', !pageOut.err, String(pageOut.err || ''))
    check('opencode: page shows update available banner when gateway newer', pageOut.text.includes('Update available: gateway has v2.1.0'), pageOut.text)
    check('opencode: page shows benched key folded with used share', pageOut.text.includes('Key 1') && pageOut.text.includes('100/80/50%'))
    check('opencode: page shows active Key 2 in use', pageOut.text.includes('Key 2') && pageOut.text.includes('in use'))
    check('opencode: page renders models table & footnotes & promos',
      pageOut.text.includes('Alpha 1') && pageOut.text.includes('Zero data retention guaranteed.') && pageOut.text.includes('Stealth $60 cap'))

    // Click Open Plugins button -> host.navigate('/capabilities?tab=plugins')
    const openPluginsBtn = primOf(pageOut, 'Button').find(b => b.props.children === 'Open Plugins')
    check('update-nudge: Open Plugins button present', Boolean(openPluginsBtn))
    openPluginsBtn.props.onClick()
    check('update-nudge: Open Plugins navigates to /capabilities?tab=plugins', sdk.navigations.includes('/capabilities?tab=plugins'))

    // Click Copy repo button -> ctx.os.writeClipboard
    const copyRepoBtn = primOf(pageOut, 'Button').find(b => b.props.children === 'Copy repo')
    check('update-nudge: Copy repo button present', Boolean(copyRepoBtn))
    copyRepoBtn.props.onClick()
    await settle()
    check('update-nudge: Copy repo writes repo slug to clipboard', copied.includes('inktasty/hermes-desktop-plugins'))

    // Console button calls openExternal
    const consoleBtn = primOf(pageOut, 'Button').find(b => b.props.children === 'Console')
    consoleBtn.props.onClick()
    check('opencode: Console button calls ctx.os.openExternal', opened.includes('https://opencode.ai/workspace'))

    // Chip tooltip includes Update available when gateway newer
    const chipOut = render(chipContrib.render)
    const tipLabel = primOf(chipOut, 'Tip')[0]?.props.label || ''
    check('opencode: chip shows (2/2) 12/47/6%', chipOut.text.includes('(2/2)') && chipOut.text.includes('12/47/6%'), chipOut.text)
    check('opencode: chip tooltip includes Update available', tipLabel.includes('Update available (v2.1.0)'), tipLabel)

    // Gateway-older state
    metaResp = { ok: true, name: 'usage-kit', version: '1.8.0', features: { opencode_go_key_present: true } }
    refreshCmd.data.run()
    await settle()
    const olderPage = render(pageContrib.render)
    check('update-nudge: gateway-older banner shows CLI update instruction',
      olderPage.text.includes('Gateway half is older') && olderPage.text.includes('hermes plugins update usage-kit'),
      olderPage.text)

    // No Go key state -> chip auto-hides, page explains why!
    metaResp = { ok: true, name: 'usage-kit', version: '2.0.0', features: { opencode_go_key_present: false, opencode_go_key_count: 0 } }
    refreshCmd.data.run()
    await settle()
    const noKeyChip = render(chipContrib.render)
    const noKeyPage = render(pageContrib.render)
    check('opencode: no Go key hides status chip', noKeyChip.prims.length === 0 && noKeyChip.text === '')
    check('opencode: no Go key keeps chip hook count constant', noKeyChip.hooks === chipOut.hooks)
    check('opencode: no Go key explains reason on plugin page',
      noKeyPage.text.includes('status-bar chip is hidden') && noKeyPage.text.includes('OPENCODE_GO_API_KEY'),
      noKeyPage.text)

    // Error state on REST failure
    metaResp = { ok: true, name: 'usage-kit', version: '2.0.0', features: { opencode_go_key_present: true } }
    usageResp = { ok: false, error: 'synthetic upstream timeout' }
    refreshCmd.data.run()
    await settle()
    const errPage = render(pageContrib.render)
    check('opencode: REST error shows visible reason on page', errPage.text.includes('synthetic upstream timeout'), errPage.text)

    // Settings migration test
    const fakeLocal = new Map([
      ['hermes.plugin.opencode-usage.settings_v1', JSON.stringify({ refreshSec: 300, warnAt: 75, showRawNames: true })],
      ['hermes.plugin.opencode-usage.models_v3', JSON.stringify(modelsPayload)]
    ])
    const prevLS = globalThis.localStorage
    globalThis.localStorage = { getItem: k => (fakeLocal.has(k) ? fakeLocal.get(k) : null) }
    try {
      const migCap = captureCtx()
      const didMigrate = ns.migrateLegacyStorage(migCap.ctx)
      check('migration: copies legacy v1 settings and models once', didMigrate === true)
      check('migration: preserved refreshSec=300 and warnAt=75',
        migCap.store.get('settings_v2')?.refreshSec === 300 && migCap.store.get('settings_v2')?.warnAt === 75)
      check('migration: preserved models_v3', Array.isArray(migCap.store.get('models_v3')?.models))
      check('migration: marks migrated_v1 true and does not re-run',
        migCap.store.get('migrated_v1') === true && ns.migrateLegacyStorage(migCap.ctx) === false)
    } finally {
      if (prevLS === undefined) delete globalThis.localStorage
      else globalThis.localStorage = prevLS
    }

    disposers.forEach(d => d())
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

async function testDeerMode() {
  resetHostState()
  stubTimers()
  const origErr = console.error
  console.error = () => {}
  try {
    const { mod, ns } = await loadPlugin()
    const { DEER_OVERLAY, DEER_KEYS } = ns
    check('deer: DEER_OVERLAY and DEER_KEYS exported (47 keys)',
      Boolean(DEER_OVERLAY) && Array.isArray(DEER_KEYS) && DEER_KEYS.length === 47,
      String(DEER_KEYS && DEER_KEYS.length))

    // Plural & specific wording assertions
    check('deer: steerPlaceholder -> Nudge this deer', DEER_OVERLAY.agents.steerPlaceholder === 'Nudge this deer')
    check('deer: emptyTitle -> No deers out grazing', DEER_OVERLAY.agents.emptyTitle === 'No deers out grazing')
    check('deer: srAllTasksDoneAdvanced -> the herd is home', DEER_OVERLAY.sidebar.row.srAllTasksDoneAdvanced === 'the herd is home')
    check('deer: subpages.advancedDelegation -> Deers', DEER_OVERLAY.settings.subpages.advancedDelegation === 'Deers')
    check('deer: statusStack.subagent -> Deer', DEER_OVERLAY.statusStack.subagent === 'Deer')
    check('deer: statusStack.subagents singular/plural',
      DEER_OVERLAY.statusStack.subagents(1) === '1 Deer' && DEER_OVERLAY.statusStack.subagents(3) === '3 Deers')
    check('deer: statusbar.subagents singular/plural',
      DEER_OVERLAY.shell.statusbar.subagents(1) === '1 deer' && DEER_OVERLAY.shell.statusbar.subagents(3) === '3 deers')
    check('deer: popoverDelegatingAdvanced singular/plural',
      DEER_OVERLAY.sidebar.row.popoverDelegatingAdvanced(1) === '1 deer out grazing' &&
      DEER_OVERLAY.sidebar.row.popoverDelegatingAdvanced(3) === '3 deers out grazing')
    check('deer: popoverWorkingAdvanced singular/plural',
      DEER_OVERLAY.sidebar.row.popoverWorkingAdvanced(1) === 'Writing reply · 1 deer out grazing' &&
      DEER_OVERLAY.sidebar.row.popoverWorkingAdvanced(2) === 'Writing reply · 2 deers out grazing')

    const now = Date.UTC(2026, 9, 15, 12, 0)
    Date.now = () => now
    const cap = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return { ok: true, name: 'usage-kit', version: '2.0.0', features: { opencode_go_key_present: true } }
        if (p === '/opencode/usage') return makeSnapshot(now)
        if (p === '/opencode/models') return makeModelsPayload(now)
        return { ok: true }
      }
    })
    mod.register(cap.ctx)
    await settle()

    // Old plugin names searchable in palette keywords
    const openCmd = cap.contributions.find(c => c.id === 'open')
    const kws = openCmd?.data?.keywords || []
    for (const oldName of ['DeepSeek Rate', 'deepseek-rate', 'OpenCode Go Usage', 'opencode-usage', 'Session Usage', 'session-usage']) {
      check('searchability: palette keywords include ' + oldName, kws.includes(oldName))
    }

    // Deer mode starts OFF: no locale overlay, no deer-delegation row, no deer glyph on any chip
    check('deer: off by default (no overlay registered)', cap.localeRegistrations.length === 0)
    check('deer: off by default (no deer-delegation palette entry)', !cap.contributions.some(c => c.id === 'deer-delegation'))

    const dsChip = cap.contributions.find(c => c.id === 'deepseek-chip')
    const sessChip = cap.contributions.find(c => c.id === 'session-chip')
    const ocChip = cap.contributions.find(c => c.id === 'opencode-chip')
    const pageContrib = cap.contributions.find(c => c.id === 'page')

    const hasDeerSvg = out => out.els.some(e => e.tag === 'svg' && e.props['data-deer-glyph'] === 'true')
    const dsOff = render(dsChip.render)
    const sessOff = render(sessChip.render)
    const ocOff = render(ocChip.render)
    check('deer: chips have NO deer glyph when off', !hasDeerSvg(dsOff) && !hasDeerSvg(sessOff) && !hasDeerSvg(ocOff))

    // Settings switch labelled "Deer mode" with no extra hint/description
    const pageOff = render(pageContrib.render)
    const deerSwitch = primOf(pageOff, 'Switch').find(p => p.props['aria-label'] === 'Deer mode')
    check('deer: Settings switch labelled Deer mode exists', Boolean(deerSwitch))

    // Toggle ON via Settings switch -> registers en overlay + deer-delegation palette row + persists
    deerSwitch.props.onCheckedChange(true)
    check('deer: toggling on registers en overlay with DEER_OVERLAY',
      cap.localeRegistrations.length === 1 &&
      cap.localeRegistrations[0].id === 'en' &&
      cap.localeRegistrations[0].reg.translations === DEER_OVERLAY &&
      cap.localeRegistrations[0].active === true)
    check('deer: toggling on persists deerMode: true in storage', cap.store.get('settings_v2')?.deerMode === true)

    const deerDeleg = cap.contributions.find(c => c.id === 'deer-delegation')
    check('deer: toggling on registers Deers delegation palette entry with subagent keywords',
      Boolean(deerDeleg) &&
      deerDeleg.data.label === 'Deers' &&
      deerDeleg.data.keywords.includes('subagent') &&
      deerDeleg.data.keywords.includes('delegation'))
    deerDeleg.data.run()
    check('deer: Deers palette entry navigates to Settings > Model > delegation',
      sdk.navigations.includes('/settings?tab=config:model&page=delegation'))

    // All three chips now render the DeerGlyph SVG, with UNCHANGED hook counts
    const dsOn = render(dsChip.render)
    const sessOn = render(sessChip.render)
    const ocOn = render(ocChip.render)
    check('deer: all three chips render deer SVG glyph when on', hasDeerSvg(dsOn) && hasDeerSvg(sessOn) && hasDeerSvg(ocOn))
    check('deer: chip hook counts stable across toggle',
      dsOn.hooks === dsOff.hooks && sessOn.hooks === sessOff.hooks && ocOn.hooks === ocOff.hooks)

    // Toggle OFF via command palette entry "Deer mode" -> calls disposers and removes glyphs
    const deerPaletteCmd = cap.contributions.find(c => c.id === 'deer-mode')
    check('deer: command palette toggle entry exists with required keywords',
      Boolean(deerPaletteCmd) &&
      deerPaletteCmd.data.label === 'Deer mode' &&
      deerPaletteCmd.data.keywords.includes('deer') &&
      deerPaletteCmd.data.keywords.includes('subagent'))
    deerPaletteCmd.data.run()
    check('deer: toggling off disposes locale overlay', cap.localeDisposals.length === 1 && cap.localeRegistrations[0].active === false)
    check('deer: toggling off disposes Deers palette entry', cap.contribDisposals.includes('deer-delegation'))
    check('deer: toggling off removes deer glyphs', !hasDeerSvg(render(dsChip.render)) && !hasDeerSvg(render(sessChip.render)) && !hasDeerSvg(render(ocChip.render)))

    // Survives restart: registering fresh with deerMode: true in storage immediately activates overlay
    cap.disposers.forEach(d => d())
    const restartCap = captureCtx({
      initialStorage: { settings_v2: { deerMode: true }, migrated_v1: true },
      restHandler: async p => (p === '/meta' ? { ok: true, version: '2.0.0', features: { opencode_go_key_present: true } } : { ok: true })
    })
    mod.register(restartCap.ctx)
    await settle()
    check('deer: survives restart when stored true', restartCap.localeRegistrations.length === 1 && restartCap.localeRegistrations[0].active === true)
    restartCap.disposers.forEach(d => d())
    check('deer: plugin dispose cleans up active locale overlay', restartCap.localeDisposals.length === 1)
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

async function proveOracle() {
  const mutant = await import('./mutant.js')
  sdk.host.state.model.set('')
  const g1 = render(mutant.good).hooks
  const b1 = render(mutant.bad).hooks
  sdk.host.state.model.set('something')
  const g2 = render(mutant.good).hooks
  const b2 = render(mutant.bad).hooks
  check('oracle proof: unconditional good keeps constant hook count', g1 === g2)
  check('oracle proof: conditional mutant shifts hook count', b1 !== b2, `${b1} vs ${b2}`)
}

// ---- run --------------------------------------------------------------------
await testStaticAndLoaderContract()
await testDeepseekRate()
await testSessionUsage()
await testOpencodeUsageAndSettingsAndUpdateNudge()
await testDeerMode()
await proveOracle()

console.log('\n' + passes + ' passed, ' + fails + ' failed')
process.exitCode = fails ? 1 : 0
