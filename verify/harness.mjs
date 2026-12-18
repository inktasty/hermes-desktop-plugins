// Offline harness for Usage Kit (desktop/plugin.js): real file import, stub SDK,
// v1.0.4 runtime-loader import scanner, hook-count oracle + mutant proof,
// 192-hour UTC peak-tier sweep, and full non-transport behavioral suite ported
// from 21c2a78 plus v2/v3 REST, Settings, migration, update-nudge, and Deer mode checks.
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
      get(k, f) {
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
    counts: { served: 6, with_caps: 3, catalog_mismatch: 1, price_from_catalog: 1 },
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
        monthly_usd: 100, cap_source: 'announcement',
        announcement: { note: 'Stealth $100 cap', source: 'https://x.com/opencode/status/1', date: '2026-09-04', cap_usd: 100 },
        req_month: 4000, released: '2026-06-01', promo: null, in_docs: false,
        price_source: 'catalog', price_check: 'differs',
        privacy: { training: 'used', retention: '30 days', zdr: false, note_key: null },
        tiers: []
      },
      {
        id: 'epsilon-docs', name: 'Epsilon Docs', input: 0.2, output: 0.9, cache_read: 0.02,
        monthly_usd: 60, cap_source: 'docs',
        req_month: 1500, released: '2025-11-10', promo: null, in_docs: true,
        price_source: 'docs', price_check: 'match',
        privacy: { training: 'used', retention: 'Not ZDR', zdr: false, note_key: null },
        tiers: []
      },
      {
        id: 'gamma-3', name: 'Gamma 3', input: 0.1, output: 0.3, cache_read: null,
        monthly_usd: null, cap_source: null, req_month: null, released: '2026-09-21', promo: null,
        in_docs: true, price_source: 'api', price_check: null,
        privacy: { training: 'not_used', retention: '0 days', zdr: true, note_key: null },
        announcement: { note: 'Free for one week', source: 'https://x.com/opencode/status/2', date: '2026-09-21', cap_usd: null },
        tiers: []
      },
      {
        id: 'zeta-null-privacy', name: 'Zeta Null Privacy', input: 0.5, output: 1.5, cache_read: 0.05,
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
      { model_key: 'beta-2', name: 'Beta 2', note: 'Stealth $100 cap', source: 'https://x.com/opencode/status/1', date: '2026-09-04', cap_usd: 100 },
      { model_key: 'gamma-3', name: 'Gamma 3', note: 'Free for one week', source: 'https://x.com/opencode/status/2', date: '2026-09-21', cap_usd: null }
    ],
    privacy_notes: [
      { key: 'alpha', label: 'Alpha 1', text: 'Zero data retention guaranteed.' },
      { key: 'unused-note', label: 'Unused', text: 'Should never render.' }
    ],
    docs_only: [],
    sources: { api: true, api_keyed: true, docs: true, catalog: true, catalog_age_s: 12.0 },
    errors: []
  }
}

// ---- 1. Static & v1.0.4 loader admission ------------------------------------

async function testStaticAndLoaderContract() {
  const { mod, source, ns } = await loadPlugin()
  const bad = unsupportedImports(source)
  check('loader: unsupportedImports() admits desktop/plugin.js', bad.length === 0, 'bad=' + bad.join(','))
  const rewritten = rewriteSpecifiers(source)
  check('loader: rewriteSpecifiers rewrites @hermes/plugin-sdk', rewritten.includes("'blob:sdk'"))
  check('loader: rewriteSpecifiers rewrites react', rewritten.includes("'blob:react'"))
  check('loader: rewriteSpecifiers rewrites react/jsx-runtime', rewritten.includes("'blob:jsx-runtime'"))

  // F4: codeRanges ignores import-like text inside strings/comments
  const fakeWithString = "import { atom } from '@hermes/plugin-sdk'\nconst s = \"copy from 'other-pkg'\""
  check('loader: codeRanges ignores import-like text inside string', unsupportedImports(fakeWithString).length === 0)
  check('loader: codeRanges rejects real unsupported import', unsupportedImports("import x from 'evil-pkg'").includes('evil-pkg'))

  // Guard: no import-like syntax (`from '...'` / `import '...'`) inside string literals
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

  check('static: zero window.open calls', !/\bwindow\.open\b/.test(source))
  check('static: zero shell.exec references', !source.includes('shell.exec'))
  check('static: zero __HERMES_SCRIPTS__ tokens', !source.includes('__HERMES_SCRIPTS__'))

  const regIdx = source.lastIndexOf('register(ctx)')
  const regBody = source.slice(regIdx)
  check('static: proof console.error line is last statement of register()',
    /console\.error\('\[plugins\] usage-kit loaded v' \+ VERSION\)\s*\}\s*\}\s*$/.test(regBody))

  check('export: plugin id is usage-kit', mod.id === 'usage-kit')
  check('export: register is a function', typeof mod.register === 'function')
  check('export: VERSION is semver', /^\d+\.\d+\.\d+/.test(ns.VERSION))
}

// ---- 2. DeepSeek Rate (ported + v2/v3 checks) -------------------------------

async function testDeepseekRate() {
  resetHostState()
  stubTimers()
  const origErr = console.error
  const logged = []
  console.error = msg => logged.push(String(msg))
  try {
    const { mod } = await loadPlugin()
    const { ctx, contributions, disposers, storageGets, store: capStore } = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return { ok: true, name: 'usage-kit', version: '2.0.1', features: { opencode_go_key_present: true } }
        return { ok: true }
      }
    })
    sdk.setRpc(async method => {
      if (method === 'session.stats') return { model: 'deepseek/deepseek-v4', total_tokens: 100 }
      return {}
    })
    mod.register(ctx)
    await settle()

    check('register: emits proof line', logged.some(l => l.startsWith('[plugins] usage-kit loaded v')))
    check('storage: every get passes explicit fallback (F2)', storageGets.every(g => g.hasFallback))

    const dsContrib = contributions.find(c => c.id === 'deepseek-chip')
    check('deepseek: chip registered in statusBar.right', Boolean(dsContrib && dsContrib.area === 'statusBar.right'))
    check('deepseek: chip render is a function', typeof dsContrib.render === 'function')

    const tickTimers = timers.filter(t => t.ms === 20000)
    const pollTimers = timers.filter(t => t.ms === 10000)
    check('deepseek: arms exactly one 20s tick', tickTimers.length === 1)
    check('deepseek: arms one 10s focused-session poll', pollTimers.length === 1)
    const tickTimer = tickTimers[0]
    const pollTimer = pollTimers[0]

    // 192-hour UTC sweep against independent oracle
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
        const wantText = expectedPeak ? 'Peak 2x' : 'Off-peak'
        if (!out.err && badge && badge.props.variant === wantVariant && badge.props.children === wantText) {
          sweepOk += 1
        }
      }
    }
    check('deepseek: 192-hour UTC sweep matches oracle (TZ=' + (process.env.TZ || 'default') + ')', sweepOk === 192, sweepOk + '/192')

    // Exact boundary instants (00:59 off, 01:00 peak, 03:59 peak, 04:00 off, 05:59 off, 06:00 peak, 09:59 peak, 10:00 off)
    for (const [h, min, want] of [[0, 59, 'Off-peak'], [1, 0, 'Peak 2x'], [3, 59, 'Peak 2x'], [4, 0, 'Off-peak'], [5, 59, 'Off-peak'], [6, 0, 'Peak 2x'], [9, 59, 'Peak 2x'], [10, 0, 'Off-peak']]) {
      Date.now = () => Date.UTC(2026, 8, 15, h, min)
      tickTimer.fn()
      const out = render(dsContrib.render)
      check(`deepseek boundary Tue ${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')} UTC -> ${want}`, out.text.includes(want), out.text)
    }

    // Neutral vs success vs warn + picker fallback
    Date.now = () => Date.UTC(2026, 8, 15, 12, 0) // Tue off-peak
    tickTimer.fn()
    sdk.host.state.focusedSessionId.set(null)
    sdk.host.state.model.set('anthropic/claude-sonnet')
    const nonDsOut = render(dsContrib.render)
    check('deepseek: default off keeps a neutral muted chip outside DeepSeek sessions',
      primOf(nonDsOut, 'Badge')[0]?.props.variant === 'muted' && nonDsOut.text.includes('DeepSeek'), nonDsOut.text)
    sdk.host.state.model.set('deepseek/deepseek-v4')
    check('deepseek: picker atom colours a draft session with no report', primOf(render(dsContrib.render), 'Badge')[0]?.props.variant === 'success')
    Date.now = () => Date.UTC(2026, 8, 15, 2, 0) // Tue peak
    tickTimer.fn()
    check('deepseek: DeepSeek session renders warn at peak', primOf(render(dsContrib.render), 'Badge')[0]?.props.variant === 'warn')

    // Canonical session.stats poll vs legacy session.usage fallback
    Date.now = () => Date.UTC(2026, 8, 15, 12, 0) // off-peak
    tickTimer.fn()
    for (const mode of ['canonical', 'legacy']) {
      const m = await loadPlugin()
      const c = captureCtx({ restHandler: async () => ({ ok: true, version: '2.0.1', features: { opencode_go_key_present: true } }) })
      sdk.requests.length = 0
      let modelResp = 'deepseek/deepseek-v4'
      sdk.setRpc(async (method) => {
        if (method === 'session.stats') {
          if (mode === 'legacy') throw new Error('unknown method')
          return { model: modelResp, total_tokens: 10 }
        }
        if (method === 'session.usage') return { model: modelResp, total_tokens: 10 }
        return {}
      })
      sdk.host.state.model.set('')
      sdk.host.state.focusedSessionId.set('ds-' + mode)
      m.mod.register(c.ctx)
      await settle()
      const chip = c.contributions.find(x => x.id === 'deepseek-chip')
      const variant = () => primOf(render(chip.render), 'Badge')[0]?.props.variant
      check(mode + ' poll: DeepSeek session colored without live frame', variant() === 'success', String(variant()))

      // Non-DeepSeek polled session stays neutral even when picker says DeepSeek
      modelResp = 'anthropic/claude-sonnet'
      sdk.host.state.model.set('deepseek/deepseek-v4')
      await timers.filter(t => t.ms === 10000).at(-1).fn()
      await settle()
      check(mode + ' poll: non-DeepSeek session renders neutral chip over a DeepSeek picker',
        primOf(render(chip.render), 'Badge')[0]?.props.variant === 'muted')

      if (mode === 'canonical') {
        check('canonical poll: session_id sent to session.stats',
          sdk.requests.some(r => r.method === 'session.stats' && r.params?.session_id === 'ds-canonical'))
        check('canonical poll: no legacy round-trip', !sdk.requests.some(r => r.method === 'session.usage'))
      } else {
        const statsCount = sdk.requests.filter(r => r.method === 'session.stats').length
        await timers.filter(t => t.ms === 10000).at(-1).fn()
        await settle()
        check('legacy poll: working method cached (no repeat session.stats)',
          sdk.requests.filter(r => r.method === 'session.stats').length === statsCount)
      }
      c.disposers.forEach(d => d())
    }

    // Overlapping DeepSeek poll race: stale slower reply cannot overwrite newer reply
    {
      // Filter out session-usage's own session.stats call by starting with enableSession=false
      const m = await loadPlugin()
      const c = captureCtx({
        initialStorage: { settings_v2: { enableSession: false }, migrated_v1: true },
        restHandler: async () => ({ ok: true, version: '2.0.1', features: { opencode_go_key_present: true } })
      })
      const pending = []
      sdk.setRpc(method => {
        if (method === 'session.stats') return new Promise(resolve => pending.push(resolve))
        return Promise.resolve({})
      })
      sdk.host.state.model.set('')
      sdk.host.state.focusedSessionId.set('ds-race')
      m.mod.register(c.ctx)
      await settle(4)
      const dsPoll = timers.filter(t => t.ms === 10000).at(-1)
      void dsPoll.fn()
      await settle(4)
      check('overlapping deepseek poll starts two stats requests', pending.length >= 2, 'len=' + pending.length)
      pending.at(-1)({ model: 'deepseek/deepseek-v4', total_tokens: 10 })
      await settle()
      const chip = c.contributions.find(x => x.id === 'deepseek-chip')
      check('overlapping deepseek poll renders newer reply', primOf(render(chip.render), 'Badge')[0]?.props.variant === 'success')
      pending[0]({ model: 'anthropic/claude-sonnet', total_tokens: 10 })
      await settle()
      check('stale deepseek reply cannot overwrite newer polled model', primOf(render(chip.render), 'Badge')[0]?.props.variant === 'success')
      c.disposers.forEach(d => d())
    }

    // Weekend & viewer-zone peak tooltips
    sdk.host.state.focusedSessionId.set(null)
    sdk.host.state.model.set('deepseek/deepseek-v4')
    Date.now = () => Date.UTC(2026, 8, 19, 2, 0) // Sat UTC
    tickTimer.fn()
    const wkndTip = primOf(render(dsContrib.render), 'Tip')[0]?.props.label || ''
    check('deepseek: weekend tooltip says off-peak all weekend', /off-peak all weekend/i.test(wkndTip), wkndTip)

    Date.now = () => Date.UTC(2026, 8, 15, 2, 0) // Tue 02:00 UTC (peak)
    tickTimer.fn()
    const peakTip = primOf(render(dsContrib.render), 'Tip')[0]?.props.label || ''
    const midnight = Date.UTC(2026, 8, 15)
    const fmtH = h => new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }).format(new Date(midnight + h * 3600000))
    const wantWindow = `${fmtH(1)} to ${fmtH(4)} and ${fmtH(6)} to ${fmtH(10)}`
    check('deepseek: peak tooltip names windows in viewer zone', peakTip.includes(wantWindow), `want "${wantWindow}" in "${peakTip}"`)
    check('deepseek: peak tooltip says "your time" with no fixed offset', peakTip.includes('your time') && !/UTC[+-]\d|GMT[+-]\d/.test(peakTip))

    // Visibility setting: default off shows neutral chip; on hides outside DeepSeek
    sdk.host.state.focusedSessionId.set(null)
    sdk.host.state.activeSessionId.set(null)
    const pageContrib = contributions.find(c => c.id === 'page')
    const dsPage = render(pageContrib.render)
    const onlyDsRow = primOf(dsPage, 'ToggleRow').find(p => p.props.label === 'Only show DeepSeek chip on DeepSeek models')
    check('settings: DeepSeek visibility row exists as label-only ToggleRow',
      Boolean(onlyDsRow) && !onlyDsRow.props.description && !onlyDsRow.props.hint)
    const onlyDsSwitch = primOf(dsPage, 'Switch').find(p => p.props['aria-label'] === 'Only show DeepSeek chip on DeepSeek models')
    check('settings: DeepSeek visibility toggle defaults off', Boolean(onlyDsSwitch) && onlyDsSwitch.props.checked === false)
    sdk.host.state.model.set('anthropic/claude-sonnet')
    onlyDsSwitch.props.onCheckedChange(true)
    const onlyDsOut = render(dsContrib.render)
    hookCounts.add(onlyDsOut.hooks)
    check('deepseek: visibility toggle on hides chip outside DeepSeek sessions',
      onlyDsOut.prims.length === 0 && onlyDsOut.text === '', onlyDsOut.text)
    check('settings: DeepSeek visibility toggle persists in storage',
      capStore.get('settings_v2')?.deepseekOnly === true)
    sdk.host.state.model.set('deepseek/deepseek-v4')
    check('deepseek: visibility toggle on still shows the coloured DeepSeek chip',
      ['success', 'warn'].includes(primOf(render(dsContrib.render), 'Badge')[0]?.props.variant))
    sdk.host.state.model.set('anthropic/claude-sonnet')
    onlyDsSwitch.props.onCheckedChange(false)
    const onlyDsOffOut = render(dsContrib.render)
    hookCounts.add(onlyDsOffOut.hooks)
    check('deepseek: visibility toggle back off restores the neutral chip',
      primOf(onlyDsOffOut, 'Badge')[0]?.props.variant === 'muted')

    // Feature toggle off hides chip & preserves hook count
    const dsSwitch = primOf(render(pageContrib.render), 'Switch').find(p => p.props['aria-label'] === 'DeepSeek chip')
    check('settings: DeepSeek feature switch present', Boolean(dsSwitch))
    dsSwitch.props.onCheckedChange(false)
    const hiddenOut = render(dsContrib.render)
    hookCounts.add(hiddenOut.hooks)
    check('deepseek: disabled via Settings hides chip', hiddenOut.prims.length === 0 && hiddenOut.text === '')
    check('deepseek: useValue hook count never changes across all transitions', hookCounts.size === 1, [...hookCounts].join(','))

    disposers.forEach(d => d())
    check('dispose: clears all timers', timers.every(t => clearedTimers.has(t.id)))
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

// ---- 3. Session Usage (ported + v2/v3 checks) -------------------------------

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

    // mergeUsage full contract (all 10 cases from v1 harness + F3)
    const m1 = mergeUsage({ input: 500, total: 800, cache_hit_pct: 80 }, { input: 200, total: 400, cache_hit_pct: 25 })
    check('mergeUsage keeps larger counter from out-of-order live frame', m1.input === 500 && m1.total === 800)
    check('mergeUsage takes latest cache-hit ratio, not max', m1.cache_hit_pct === 25)
    const m2 = mergeUsage({ input: 500, total: 800 }, { input: 900, total: 1200 })
    check('mergeUsage takes newer, larger live counter', m2.input === 900 && m2.total === 1200)
    const m3 = mergeUsage({ total: 1000, context_used: 90000, context_percent: 70, compressions: 0 }, { total: 1100, context_used: 30000, context_percent: 23, compressions: 1 })
    check('mergeUsage lets context drop after compression', m3.context_used === 30000 && m3.context_percent === 23 && m3.compressions === 1)
    const m4 = mergeUsage({ total: 1100, context_used: 30000, context_percent: 23, compressions: 1 }, { total: 1000, context_used: 90000, context_percent: 70, compressions: 0 })
    check('mergeUsage rejects context from stale pre-compression frame', m4.context_used === 30000 && m4.context_percent === 23)
    const m5 = mergeUsage({ total: 1000, context_used: 40000, context_percent: 30, compressions: 1 }, { total: 1000, context_used: 45000, context_percent: 35, compressions: 1 })
    check('mergeUsage takes arriving context on ordering tie', m5.context_used === 45000)
    const m6 = mergeUsage({ total: 1000, context_used: 45000, context_percent: 35, compressions: 1 }, { total: 800, context_used: 20000, context_percent: 15, compressions: 1 })
    check('mergeUsage rejects older context within compression epoch', m6.context_used === 45000)
    const m7 = mergeUsage(null, { total: 500, context_used: 12000, context_percent: 10 })
    check('mergeUsage takes context without existing snapshot', m7.context_used === 12000)
    const m8 = mergeUsage({ total: 500, context_used: 12000, context_percent: 10 }, { total: 600 })
    check('mergeUsage keeps context when incoming sample is absent', m8.context_used === 12000)
    const m9 = mergeUsage({ total: 500, context_used: 12000, context_percent: 10 }, { total: 600, context_used: NaN, context_percent: Infinity })
    check('mergeUsage ignores non-finite context gauges', m9.context_used === 12000 && m9.context_percent === 10)
    const m10 = mergeUsage({ model: 'polled-model', provider: 'opencode-go', total: 500 }, { model: 'live-model', provider: 'other', total: 700 })
    check('mergeUsage: polled model/provider authoritative over live focusedUsage (F3)', m10.model === 'polled-model' && m10.provider === 'opencode-go')

    // accumulate full contract (all 7 cases from v1 harness + peak + date-only)
    const rates = { model: 'deepseek-v4', provider: 'opencode-go', input: 1, output: 2, cache_read: 0.1 }
    const a1 = accumulate(null, { prompt: 1000000, output: 500000, cache_hit_pct: 50 }, rates, nowOff, 'deepseek-v4')
    check('accumulate off-peak math exact', Math.abs(a1.usd - 1.55) < 1e-9, String(a1.usd))
    const aFlip = accumulate(a1, { prompt: 1000000, output: 500000, cache_hit_pct: 90 }, rates, nowOff, 'deepseek-v4')
    check('accumulate ratio-only flips never re-charge prompt tokens', Math.abs(aFlip.usd - a1.usd) < 1e-9)
    const aSplit = accumulate(a1, { prompt: 2000000, output: 500000, cache_hit_pct: 100 }, rates, nowOff, 'deepseek-v4')
    check('accumulate splits only new prompt tokens at current ratio', Math.abs(aSplit.usd - (a1.usd + 0.1)) < 1e-9, String(aSplit.usd))
    const aReset = accumulate(aSplit, { prompt: 1000000, output: 500000, cache_hit_pct: 100 }, rates, nowOff, 'deepseek-v4')
    check('accumulate re-baselines reset counter and charges post-reset prompt at current ratio', Math.abs(aReset.usd - (aSplit.usd + 0.1)) < 1e-9, String(aReset.usd))
    const legacyState = { miss: 500000, cacheRead: 500000, output: 0, usd: 0.55 }
    const aLegacy = accumulate(legacyState, { prompt: 1000000, output: 0, cache_hit_pct: 0 }, rates, nowOff, 'deepseek-v4')
    check('accumulate uses legacy charged split as prompt baseline', Math.abs(aLegacy.usd - 0.55) < 1e-9)
    const aPeak = accumulate(a1, { prompt: 2000000, output: 500000, cache_hit_pct: 0 }, rates, nowPeak, 'deepseek-v4')
    check('accumulate prices only forward delta at 2x peak', Math.abs(aPeak.usd - (a1.usd + 2.0)) < 1e-9 && aPeak.peak === true)
    const aMismatch = accumulate(aPeak, { prompt: 3000000, output: 0 }, rates, nowPeak, 'other-model')
    check('accumulate refuses to price sample whose model differs from loaded card', aMismatch === aPeak)
    const aDateOnly = accumulate(null, { prompt: 1000000, output: 1000000 }, { model: 'x', released: '2026-09-22' }, nowOff, 'x')
    check('accumulate date-only rates return null', aDateOnly === null)

    // SessionPanel rendering cases
    const panelOff = render(SessionPanel, {
      u: { model: 'deepseek-v4', input: 1000000, output: 500000, total: 1500000, calls: 3, cache_hit_pct: 50, context_percent: 42 },
      est: a1, error: null, pollError: null, rates: { ...rates, released: null }
    })
    check('session panel lists input/output/cost rows',
      panelOff.text.includes('Input tokens') && panelOff.text.includes('Output tokens') && panelOff.text.includes('Estimated cost'))
    check('session panel labels Released row', panelOff.text.includes('Released'))
    check('session panel with no registry date explains the dash', panelOff.titles.some(t => /no release date/i.test(t)))
    check('session panel shows prices block caption', panelOff.text.includes('Prices per 1 million tokens'))
    check('session panel rate line has three labelled amounts',
      panelOff.text.includes('Input $1.00') && panelOff.text.includes('Output $2.00') && panelOff.text.includes('Cache read $0.10'), panelOff.text)
    check('session rates block is not one crowded label/value row',
      !panelOff.text.includes('Input / Output / Cache read'))

    const panelPeak = render(SessionPanel, {
      u: { model: 'deepseek-v4', input: 2000000, output: 500000, total: 2500000, calls: 4 },
      est: aPeak, error: null, pollError: null, rates: { ...rates, released: '2026-09-22' }
    })
    check('session peak panel labels block as peak prices', panelPeak.text.includes('Peak prices per 1 million tokens (2x)'))
    check('session peak panel doubles all three rates',
      panelPeak.text.includes('Input $2.00') && panelPeak.text.includes('Output $4.00') && panelPeak.text.includes('Cache read $0.20'), panelPeak.text)
    check('session dated+priced model shows viewer-zone date and rates',
      panelPeak.text.includes(viewerDateLabel('2026-09-22')) && panelPeak.text.includes('Peak prices per 1 million tokens'))

    const panelEmpty = render(SessionPanel, {
      u: {}, est: null, error: null, pollError: null, rates: { ...rates, released: '2026-09-22' }
    })
    check('session empty-state panel shows no-turns message', panelEmpty.text.includes('No turns yet in this session'))
    check('session empty-state panel shows rate block', panelEmpty.text.includes('Prices per 1 million tokens'))
    check('session empty-state popover has no duplicated This session line', (panelEmpty.text.match(/This session/g) || []).length === 1)
    check('session empty-state popover has no duplicated No turns line', (panelEmpty.text.match(/No turns yet/g) || []).length === 1)

    const panelDateOnly = render(SessionPanel, {
      u: { model: 'dated-model', total: 1000, input: 800, output: 200, calls: 1 },
      est: null, error: null, pollError: null, rates: { ok: true, model: 'dated-model', released: '2026-09-22' }
    })
    check('session date-only renders viewer-zone date', panelDateOnly.text.includes(viewerDateLabel('2026-09-22')))
    check('session date-only never renders rates block', !panelDateOnly.text.includes('Prices per 1 million tokens'))
    check('session date-only never renders dashed rates', !panelDateOnly.text.includes('Input —'))
    check('session date-only renders with no error', !panelDateOnly.err)

    const panelPollErrEmpty = render(SessionPanel, {
      u: {}, est: null, error: null, pollError: 'gateway disconnected', rates: null
    })
    check('session F7 empty panel shows poll error reason',
      panelPollErrEmpty.text.includes('This session') && panelPollErrEmpty.text.includes('gateway disconnected'))

    // Provider pricing & cache TTL & error recovery over ctx.rest('/price')
    {
      const m = await loadPlugin()
      const priceCalls = []
      let priceMode = 'normal'
      let failRpc = false
      let statsResp = {
        model: 'shared-model', provider: 'prov-alpha',
        input_tokens: 1000000, prompt_tokens: 1000000, output_tokens: 0,
        cache_read_tokens: 0, total_tokens: 1000000, api_calls: 1
      }
      const c = captureCtx({
        restHandler: async p => {
          if (p === '/meta') return { ok: true, version: '2.0.1', features: { opencode_go_key_present: true } }
          if (p.startsWith('/price')) {
            priceCalls.push(p)
            if (priceMode === 'fail-beta' && p.includes('prov-beta')) return { ok: false, error: 'beta lookup failed' }
            if (priceMode === 'aged-alpha' && p.includes('prov-alpha')) return { ok: true, model: 'shared-model', provider: 'prov-alpha', input: 4, output: 4, cache_read: 4 }
            if (p.includes('prov-alpha')) return { ok: true, model: 'shared-model', provider: 'prov-alpha', input: 2, output: 2, cache_read: 2 }
            if (p.includes('prov-beta')) return { ok: true, model: 'shared-model', provider: 'prov-beta', input: 5, output: 5, cache_read: 5 }
            return { ok: true, model: 'shared-model', provider: 'configured-default', input: 7, output: 7, cache_read: 7 }
          }
          return { ok: true }
        }
      })
      sdk.setRpc(async method => {
        if (failRpc) throw new Error('synthetic rpc offline')
        if (method === 'session.stats') return { ...statsResp }
        return {}
      })
      Date.now = () => nowOff
      sdk.host.state.focusedSessionId.set('s-alpha')
      m.mod.register(c.ctx)
      await settle()
      check('rest timeout: /price call passes explicit timeoutMs sized for the route',
        c.restCalls.filter(x => x.path.startsWith('/price')).length > 0 &&
        c.restCalls.filter(x => x.path.startsWith('/price')).every(x => x.opts && x.opts.timeoutMs === 30000))
      const chip = c.contributions.find(x => x.id === 'session-chip')
      const sessPoll = timers.filter(t => t.ms === 120000).at(-1)
      const hookCounts = new Set()

      const outA = render(chip.render)
      hookCounts.add(outA.hooks)
      check('provider pricing: session provider overrides configured provider', outA.text.includes('$2.00'), outA.text)
      check('canonical stats poll: sends session_id and avoids legacy session.usage',
        sdk.requests.some(r => r.method === 'session.stats' && r.params?.session_id === 's-alpha') &&
        !sdk.requests.some(r => r.method === 'session.usage'))

      // Same provider & model reuses cache
      const beforeRe = priceCalls.length
      await sessPoll.fn()
      await settle()
      check('provider pricing: same provider and model reuses cache', priceCalls.length === beforeRe)

      // Same model on prov-beta gets its own rate
      statsResp = { ...statsResp, provider: 'prov-beta' }
      sdk.host.state.focusedSessionId.set('s-beta')
      await sessPoll.fn()
      await settle()
      const outB = render(chip.render)
      hookCounts.add(outB.hooks)
      check('provider pricing: same model on another provider gets its own rate', outB.text.includes('$5.00'), outB.text)

      // Absent provider falls back to configuration
      statsResp = { ...statsResp, provider: '' }
      sdk.host.state.focusedSessionId.set('s-default')
      await sessPoll.fn()
      await settle()
      const outD = render(chip.render)
      hookCounts.add(outD.hooks)
      check('provider pricing: absent provider falls back to configuration', outD.text.includes('$7.00'), outD.text)

      // Failed lookup on a new provider does not reuse another provider rate, and preserves alpha cache
      priceMode = 'fail-beta'
      statsResp = { ...statsResp, model: 'other-m', provider: 'prov-beta' }
      sdk.host.state.focusedSessionId.set('s-fail-b')
      await sessPoll.fn()
      await settle()
      const outFailB = render(chip.render)
      hookCounts.add(outFailB.hooks)
      check('provider pricing: failed lookup shows plain error instead of reusing another provider rate',
        outFailB.text.includes('Prices could not load.') && outFailB.text.includes('—'), outFailB.text)

      // Switching back to alpha still shows alpha's cached card cleanly without beta's error
      sdk.host.state.focusedSessionId.set('s-alpha')
      const outBackA = render(chip.render)
      hookCounts.add(outBackA.hooks)
      check('provider pricing: another key failure preserves cached rate and clears unrelated error',
        outBackA.text.includes('$2.00') && !outBackA.text.includes('Prices could not load.'))

      // Aged (>6h) rate cache refreshes to new card
      priceMode = 'aged-alpha'
      Date.now = () => nowOff + 7 * 3600000
      statsResp = { ...statsResp, model: 'shared-model', provider: 'prov-alpha', input_tokens: 2000000, prompt_tokens: 2000000, total_tokens: 2000000 }
      await sessPoll.fn()
      await settle()
      const outAged = render(chip.render)
      hookCounts.add(outAged.hooks)
      check('provider pricing: aged rate cache refreshes to new card ($4.00/M -> $2+$4=$6)', outAged.text.includes('$6.00'), outAged.text)

      // Next successful lookup clears pricing error and restores estimate
      priceMode = 'normal'
      statsResp = { ...statsResp, model: 'other-m', provider: 'prov-beta', input_tokens: 1000000, prompt_tokens: 1000000, total_tokens: 1000000 }
      sdk.host.state.focusedSessionId.set('s-fail-b')
      await sessPoll.fn()
      await settle()
      const outRecovered = render(chip.render)
      hookCounts.add(outRecovered.hooks)
      check('session: next successful lookup clears error and restores estimate',
        outRecovered.text.includes('$5.00') && !outRecovered.text.includes('Prices could not load.'), outRecovered.text)

      // F7: RPC failure surfaces visible poll error while keeping chip mounted
      failRpc = true
      sdk.host.state.focusedSessionId.set('s-rpc-fail')
      await sessPoll.fn()
      await settle()
      const outRpcFail = render(chip.render)
      hookCounts.add(outRpcFail.hooks)
      check('session F7: chip stays mounted on poll error', outRpcFail.els.some(e => e.tag === 'button'))
      check('session F7: popover carries plain poll error message', outRpcFail.text.includes('Session usage could not load.'), outRpcFail.text)

      // Toggle off session chip -> hides cleanly, constant hook count
      const pageContrib = c.contributions.find(x => x.id === 'page')
      const sessSwitch = primOf(render(pageContrib.render), 'Switch').find(p => p.props['aria-label'] === 'Session cost chip')
      sessSwitch.props.onCheckedChange(false)
      const hiddenOut = render(chip.render)
      hookCounts.add(hiddenOut.hooks)
      check('session: disabled via Settings hides chip', hiddenOut.prims.length === 0)
      check('session: useValue hook count never changes across all transitions', hookCounts.size === 1, [...hookCounts].join(','))
      c.disposers.forEach(d => d())
    }

    // Overlapping session poll race
    {
      const m = await loadPlugin()
      const pending = []
      const c = captureCtx({
        restHandler: async p => (p === '/meta' ? { ok: true, version: '2.0.1', features: { opencode_go_key_present: true } } : { ok: false, error: 'none' })
      })
      sdk.setRpc(method => {
        if (method === 'session.stats') return Promise.reject(new Error('no stats'))
        if (method === 'session.usage') return new Promise(resolve => pending.push(resolve))
        return Promise.resolve({})
      })
      sdk.host.state.focusedSessionId.set('s-race')
      m.mod.register(c.ctx)
      await settle(4)
      const sessPoll = timers.filter(t => t.ms === 120000).at(-1)
      void sessPoll.fn()
      await settle(4)
      check('overlapping session poll starts two usage requests', pending.length >= 2, 'len=' + pending.length)
      pending.at(-1)({ model: 'newer-m', total: 200, dev_credits_spent_micros: 4500000 })
      await settle()
      const chip = c.contributions.find(x => x.id === 'session-chip')
      check('overlapping session poll renders newer reply', render(chip.render).text.includes('$4.50'))
      pending[0]({ model: 'stale-m', total: 100, dev_credits_spent_micros: 1000000 })
      await settle()
      const afterStale = render(chip.render)
      check('stale session reply cannot overwrite newer polled state', afterStale.text.includes('$4.50') && afterStale.text.includes('newer-m'))
      c.disposers.forEach(d => d())
    }
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

// ---- 4. OpenCode Go, ModelsTable, Multi-Key, Settings, Update Nudge ---------

async function testOpencodeUsageFull() {
  resetHostState()
  stubTimers()
  const origErr = console.error
  console.error = () => {}
  try {
    const { mod, ns } = await loadPlugin()
    const {
      pageStale, sanitizeSettings, combinedWindows, chipSelection,
      filterModels, sortModels, sortModelsMulti, ModelsTable, pctText, versionStatus
    } = ns
    const now = Date.UTC(2026, 9, 15, 12, 0)
    Date.now = () => now

    // Pure helper contracts (ported from v1 harness)
    check('page freshness: no read yet always needs one', pageStale(null, now) === true)
    check('page freshness: 5m-old read left alone', pageStale(now - 5 * 60000, now) === false)
    check('page freshness: 31m-old read refetched', pageStale(now - 31 * 60000, now) === true)
    check('page freshness: exact 30m boundary is fresh', pageStale(now - 30 * 60000, now) === false)

    check('sanitizeSettings drops unknown chipSource', sanitizeSettings({ chipSource: 'bogus' }).chipSource === 'auto')
    check('sanitizeSettings drops invalid refreshSec/warnAt',
      sanitizeSettings({ refreshSec: 999, warnAt: 12 }).refreshSec === 60 && sanitizeSettings({ warnAt: 12 }).warnAt === 60)
    check('sanitizeSettings coerces booleans strictly',
      sanitizeSettings({ chipLabel: 0, showRawNames: 'yes', deerMode: 1 }).chipLabel === true &&
      sanitizeSettings({ showRawNames: 'yes' }).showRawNames === false &&
      sanitizeSettings({ deerMode: 1 }).deerMode === false)
    check('sanitizeSettings(null) yields defaults', sanitizeSettings(null).refreshSec === 60 && sanitizeSettings(null).enableDeepseek === true)
    check('sanitizeSettings keeps valid key:N source', sanitizeSettings({ chipSource: 'key:2' }).chipSource === 'key:2')

    check('versionStatus: gateway-newer', versionStatus('2.0.0', '2.1.0') === 'gateway-newer')
    check('versionStatus: gateway-older', versionStatus('2.0.0', '1.9.0') === 'gateway-older')
    check('versionStatus: match', versionStatus('2.0.0', '2.0.0') === 'match')
    check('versionStatus: invalid version returns unknown', versionStatus('2.0.0', 'bad') === 'unknown')

    const baseSnap = makeSnapshot(now)
    const multiKeys = [
      {
        index: 0, ordinal: 1, label: 'pool-primary', priority: 0, source: 'env:OPENCODE_GO_API_KEY',
        pool_status: 'exhausted', active: false, benched: true, benched_until: '2026-10-15T14:00:00Z', ok: true,
        windows: {
          rolling: { ...baseSnap.windows.rolling, used_percent: 100, remaining_percent: 0, resets_at: new Date(now + 3600000).toISOString() },
          weekly: { ...baseSnap.windows.weekly, used_percent: 80, remaining_percent: 20 },
          monthly: { ...baseSnap.windows.monthly, used_percent: 50, remaining_percent: 50 }
        }
      },
      {
        index: 1, ordinal: 2, label: 'pool-backup', priority: 1, source: 'env:OPENCODE_GO_API_KEY_2',
        pool_status: 'ok', active: true, benched: false, benched_until: null, ok: true,
        windows: baseSnap.windows
      }
    ]

    const comb = combinedWindows(multiKeys)
    check('combinedWindows averages used_percent across keys', Math.abs(comb[0].used_percent - 56) < 0.01)
    check('combinedWindows reports soonest reset', Date.parse(comb[0].resets_at) === now + 3600000)

    check('chipSelection names specific key:1', chipSelection(multiKeys, sanitizeSettings({ chipSource: 'key:1' })).marker === '1/2')
    check('chipSelection falls back to active key for unknown key:9', chipSelection(multiKeys, sanitizeSettings({ chipSource: 'key:9' })).marker === '2/2')
    check('chipSelection marks combined pool "all"', chipSelection(multiKeys, sanitizeSettings({ chipSource: 'combined' })).marker === 'all')
    check('chipSelection returns empty for empty key list', chipSelection([], sanitizeSettings({})).windows.length === 0)
    check('chipSelection has no marker for single key', chipSelection([multiKeys[1]], sanitizeSettings({})).marker === null)

    // filterModels + sortModels + sortModelsMulti full contract
    const modelsPayload = makeModelsPayload(now)
    const inputCopy = modelsPayload.models.slice()
    const zdrRows = filterModels(modelsPayload.models, { zdrOnly: true })
    check('filterModels ZDR-only keeps exact zero-retention rows', zdrRows.length === 2 && zdrRows.every(m => m.privacy?.zdr === true))
    check('filterModels name search is case-insensitive and trims query', filterModels(modelsPayload.models, { query: '  ALPHA ' }).length === 1)
    check('filterModels ZDR and search stack', filterModels(modelsPayload.models, { zdrOnly: true, query: 'beta' }).length === 0)
    check('filterModels unmatched query empties list', filterModels(modelsPayload.models, { query: 'zzz-none' }).length === 0)
    check('filterModels returns new array without mutating input',
      zdrRows !== modelsPayload.models && modelsPayload.models.every((m, i) => m === inputCopy[i]))

    const costAsc = sortModels(modelsPayload.models, 'cost', 'asc')
    check('sortModels cost asc monotonic cheapest-first and null last',
      costAsc[0].id === 'gamma-3' && costAsc[costAsc.length - 1].id === 'delta-unpriced')
    const costDesc = sortModels(modelsPayload.models, 'cost', 'desc')
    check('sortModels cost desc monotonic priciest-first and null last',
      costDesc[0].id === 'zeta-null-privacy' && costDesc[costDesc.length - 1].id === 'delta-unpriced')
    check('sortModels returns new array without mutating input',
      costAsc !== modelsPayload.models && modelsPayload.models.every((m, i) => m === inputCopy[i]))
    check('sortModels unknown key preserves payload order',
      sortModels(modelsPayload.models, 'unknown', 'asc').every((m, i) => m.id === modelsPayload.models[i].id))
    const relDesc = sortModels(modelsPayload.models, 'released', 'desc')
    const relAsc = sortModels(modelsPayload.models, 'released', 'asc')
    check('sortModels released desc puts newest first and null last', relDesc[0].id === 'alpha-1' && relDesc[relDesc.length - 1].released === null)
    check('sortModels released asc puts oldest first and null last', relAsc[0].id === 'epsilon-docs' && relAsc[relAsc.length - 1].released === null)

    // Composed multi-key comparator (cost + released + tie-break + 40-row stability)
    const tieList = [
      { id: 'b', name: 'Bravo', input: 0.2, released: '2026-06-01' },
      { id: 'a', name: 'Alpha', input: 0.2, released: '2026-06-01' },
      { id: 'c', name: 'Charlie', input: 0.2, released: '2025-11-10' },
      { id: 'd', name: 'Delta', input: 0.1, released: '2026-09-01' },
      { id: 'e', name: 'Echo', input: 0.2, released: null }
    ]
    const costThenRel = sortModelsMulti(tieList, [{ key: 'cost', dir: 'asc' }, { key: 'released', dir: 'asc' }])
    check('sortModelsMulti cost-then-released puts cheapest first', costThenRel[0].id === 'd')
    check('sortModelsMulti breaks equal cost with older release date', costThenRel[1].id === 'c')
    check('sortModelsMulti missing secondary sinks last inside tie', costThenRel[4].id === 'e')
    check('sortModelsMulti double-tie resolves deterministically by name', costThenRel[2].id === 'a' && costThenRel[3].id === 'b')
    const relThenCost = sortModelsMulti(tieList, [{ key: 'released', dir: 'asc' }, { key: 'cost', dir: 'asc' }])
    check('sortModelsMulti swapping lead changes order', relThenCost[0].id === 'c')
    const forty = Array.from({ length: 40 }, (_, i) => ({ id: 'm' + i, name: 'M' + i, input: i % 5 }))
    check('sortModelsMulti no active keys keeps 40-row order untouched',
      sortModelsMulti(forty, []).every((m, i) => m.id === 'm' + i))

    // ModelsTable rendered controls, stripes, footnotes, legends, filter states
    const tblDefault = render(ModelsTable, { models: modelsPayload, error: null })
    check('ModelsTable shows Models on Go header and served count', tblDefault.text.includes('Models on Go') && tblDefault.text.includes('6'))
    check('ModelsTable shows promo badge and catalog dagger', tblDefault.text.includes('2x · Ends Dec 31') && tblDefault.text.includes('†'))
    check('ModelsTable shows mismatch count and plain source footer',
      tblDefault.text.includes('1 of 6 prices differ') && tblDefault.text.includes('Prices from OpenCode\'s docs and live catalog.'))
    check('ModelsTable cap tooltip lists per-plan limits', tblDefault.titles.some(t => t.includes('Go $120') && t.includes('Go Plus $360')))
    check('ModelsTable shows uncapped divider as plain row', tblDefault.text.includes('Also served by Go, no published cap'))
    const dividerEl = tblDefault.els.find(e => e.props.children === 'Also served by Go, no published cap')
    check('ModelsTable uncapped divider is not a spanning grid child',
      Boolean(dividerEl) && !(dividerEl.props.style && dividerEl.props.style.gridColumn),
      dividerEl && JSON.stringify(dividerEl.props))
    check('ModelsTable uses an eight-column grid with a 12rem name floor',
      (() => {
        const grid = tblDefault.els.find(e => String(e.props?.style?.gridTemplateColumns || '').startsWith('minmax(12rem'))
        const cols = (String(grid?.props?.style?.gridTemplateColumns || '').match(/minmax\([^)]*\)|\S+/g) || [])
        return Boolean(grid) && cols.length === 8
      })())
    check('ModelsTable uses clear headers and caption',
      tblDefault.text.includes('Requests a month (est.)') && tblDefault.text.includes('Data kept') &&
      tblDefault.text.includes('Prices are per 1 million tokens. Cap is the monthly spend limit.'))
    check('ModelsTable shares minWidth 52rem for horizontal scroll stripes', tblDefault.els.some(e => e.props?.style?.minWidth === '52rem'))
    check('ModelsTable uses 8-column grid with minmax(12rem) floor', tblDefault.els.some(e => String(e.props?.style?.gridTemplateColumns || '').startsWith('minmax(12rem')))
    check('ModelsTable sits inside overflow-x-auto', tblDefault.els.some(e => String(e.props?.className || '').includes('overflow-x-auto')))
    check('ModelsTable alternating rows carry class zebra stripe',
      tblDefault.els.some(e => String(e.props?.className || '').includes('bg-(--ui-bg-quaternary)')) &&
      !tblDefault.els.some(e => e.props?.style?.backgroundColor))
    check('ModelsTable exposes table and header/cell roles',
      tblDefault.els.some(e => e.props?.role === 'table') &&
      tblDefault.els.filter(e => e.props?.role === 'columnheader').length >= 8 &&
      tblDefault.els.some(e => e.props?.role === 'cell'))
    check('ModelsTable hover-only notes moved to visible text',
      tblDefault.text.includes('Zero data retention guaranteed.') &&
      !tblDefault.titles.some(t => /not listed in the docs privacy table/i.test(t)))
    check('ModelsTable shows plan notes', tblDefault.text.includes('Go plan:') && tblDefault.text.includes('Shared monthly cap.'))
    check('ModelsTable renders viewer-zone released date', tblDefault.text.includes(viewerDateLabel('2026-09-22')))
    check('ModelsTable ZDR cells render None, 30 days, Kept and missing-privacy dash',
      tblDefault.text.includes('None') && tblDefault.text.includes('30 days') && tblDefault.text.includes('Kept'))
    check('ModelsTable lists referenced privacy footnote and omits unreferenced note',
      tblDefault.text.includes('Zero data retention guaranteed.') && !tblDefault.text.includes('Should never render.'))
    check('ModelsTable announcements render calendar dates (not raw ISO) and source titles',
      tblDefault.text.includes('Stealth $100 cap') && tblDefault.text.includes('Free for one week') &&
      !tblDefault.text.includes('2026-09-04') &&
      primOf(tblDefault, 'Button').some(b => b.props.title === 'https://x.com/opencode/status/1'))
    check('ModelsTable unpriced model omitted from grid and named once under table',
      tblDefault.text.includes('Served, no published price: Delta Unpriced') && tblDefault.titles.includes('delta-unpriced'))
    check('ModelsTable uncapped cells say No cap', tblDefault.text.includes('No cap'))
    check('ModelsTable renders 2 sort controls without swap button when on Default',
      primOf(tblDefault, 'SegmentedControl').length === 2 &&
      !primOf(tblDefault, 'Button').some(b => /Cost first|Release date first/.test(String(b.props.children))))

    const tblBoth = render(ModelsTable, { models: modelsPayload, error: null, initialControls: { costSort: 'cost-asc', releasedSort: 'released-desc', leader: 'cost' } })
    check('ModelsTable both sorts active renders swap button for next leader',
      tblBoth.text.includes('Sort by cost') && tblBoth.text.includes('Sort by release date') &&
      primOf(tblBoth, 'Button').some(b => b.props.children === 'Release date first' && b.props['aria-label'] === 'Sort by release date first'))
    const tblSwapped = render(ModelsTable, { models: modelsPayload, error: null, initialControls: { costSort: 'cost-asc', releasedSort: 'released-desc', leader: 'released' } })
    check('ModelsTable swapped leader offers cost first',
      primOf(tblSwapped, 'Button').some(b => b.props.children === 'Cost first' && b.props['aria-label'] === 'Sort by cost first'))
    const tblZdr = render(ModelsTable, { models: modelsPayload, error: null, initialControls: { zdrOnly: true } })
    check('ModelsTable ZDR filter keeps only ZDR rows and drops non-ZDR legend marks',
      tblZdr.text.includes('Alpha 1') && tblZdr.text.includes('Gamma 3') &&
      !tblZdr.text.includes('Epsilon Docs') && !tblZdr.text.includes('Zeta Null Privacy') &&
      !tblZdr.text.includes('catalog price'))
    const tblEmptyMatch = render(ModelsTable, { models: modelsPayload, error: null, initialControls: { query: 'zzz-nothing' } })
    check('ModelsTable unmatched search shows empty filter message', tblEmptyMatch.text.includes('No models match the current filters.'))
    const tblEmptyPayload = render(ModelsTable, { models: { ...modelsPayload, models: [] }, error: null })
    check('ModelsTable empty payload hides control bar and filter message',
      primOf(tblEmptyPayload, 'SegmentedControl').length === 0 && !tblEmptyPayload.text.includes('No models match'))

    // Full plugin registration: multi-key, folding, settings, update nudge, no-key, errors, overlap race
    let metaResp = { ok: true, name: 'usage-kit', version: '2.1.0', features: { opencode_go_key_present: true, opencode_go_key_count: 2 } }
    let usageResp = makeSnapshot(now, multiKeys)
    let modelsResp = modelsPayload

    const cap = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return metaResp
        if (p === '/opencode/usage') return usageResp
        if (p === '/opencode/models') return modelsResp
        return { ok: true }
      }
    })
    mod.register(cap.ctx)
    await settle()

    const timeoutFor = p => (cap.restCalls.find(c => c.path === p) || {}).opts?.timeoutMs
    check('rest timeout: /meta passes explicit timeoutMs', timeoutFor('/meta') === 20000, String(timeoutFor('/meta')))
    check('rest timeout: /opencode/usage passes explicit timeoutMs', timeoutFor('/opencode/usage') === 30000, String(timeoutFor('/opencode/usage')))

    // Contribution shapes
    const pageContrib = cap.contributions.find(c => c.id === 'page')
    const navContrib = cap.contributions.find(c => c.id === 'nav')
    const chipContrib = cap.contributions.find(c => c.id === 'opencode-chip')
    const openCmd = cap.contributions.find(c => c.id === 'open')
    const refreshCmd = cap.contributions.find(c => c.id === 'refresh')
    check('opencode: page route is /usage-kit', pageContrib?.data?.path === '/usage-kit')
    check('opencode: nav row shape', navContrib?.data?.label === 'Usage Kit' && navContrib?.data?.path === '/usage-kit')
    check('opencode: palette rows have id/label/run', Boolean(openCmd?.data?.run && refreshCmd?.data?.run))
    check('opencode: arms 1s tick and 60s poll', timers.some(t => t.ms === 1000) && timers.some(t => t.ms === 60000))

    refreshCmd.data.run()
    await settle()
    check('rest timeout: /opencode/models passes explicit timeoutMs', timeoutFor('/opencode/models') === 45000, String(timeoutFor('/opencode/models')))

    const pageHooks = new Set()
    const noKeyHooks = new Set()
    const chipHooks = new Set()
    const pageOut = render(pageContrib.render)
    pageHooks.add(pageOut.hooks)
    check('multi-key: page renders without error', !pageOut.err, String(pageOut.err || ''))
    check('multi-key: header reserves --window-controls-right',
      pageOut.els.some(e => String(e.props?.style?.paddingRight || '').includes('--window-controls-right')))
    check('multi-key: header reserves the window-control area and pads past its width',
      pageOut.els.some(e => String(e.props?.style?.paddingRight || '').includes('max(1.25rem')))
    check('multi-key: both keys render under position names without raw labels',
      pageOut.text.includes('Key 1') && pageOut.text.includes('Key 2') &&
      !pageOut.text.includes('pool-primary') && !pageOut.text.includes('pool-backup'))
    check('multi-key: benched Key 1 starts folded with spend summary and aria-expanded=false',
      pageOut.text.includes('exhausted') && pageOut.text.includes('Used: 5-hour 100%, Weekly 80%, Monthly 50%') &&
      primOf(pageOut, 'Button').some(b => b.props['aria-expanded'] === false))
    check('multi-key: active Key 2 is marked in use with windows and next-reset summary',
      pageOut.text.includes('in use') && pageOut.text.includes('Next reset in') && pageOut.text.includes('Ahead of pace'))
    check('opencode: page shows window limit rules in plain units',
      pageOut.text.includes('5-hour cap is 20% of the monthly cap; weekly cap is 50% of the monthly cap.') &&
      pageOut.text.includes('Prices are per 1 million tokens. Cap is the monthly spend limit.'))
    check('opencode: window column uses plain reset labels',
      pageOut.text.includes('Resets in') && pageOut.text.includes('Resets'))
    check('opencode: percentage formatter keeps one decimal for small labels',
      pctText(59.6) === '59.6%' && pctText(12) === '12%' && pctText(null) === '—', String(pctText(59.6)))
    check('opencode: footer only claims whole-number rounding for big figures',
      pageOut.text.includes('Big percentages and chip figures are rounded to whole numbers.'),
      pageOut.text.slice(-260))

    // Unfold Key 1 -> reveals windows & drops inline summary; fold again -> hides
    const foldBtn = primOf(pageOut, 'Button').find(b => b.props['aria-expanded'] === false)
    foldBtn.props.onClick()
    const unfoldedPage = render(pageContrib.render)
    pageHooks.add(unfoldedPage.hooks)
    check('multi-key: unfolding reveals Key 1 windows and flips aria-expanded=true',
      !unfoldedPage.text.includes('Used: 5-hour 100%') && primOf(unfoldedPage, 'Button').some(b => b.props['aria-expanded'] === true))
    primOf(unfoldedPage, 'Button').find(b => b.props['aria-expanded'] === true).props.onClick()
    const refoldedPage = render(pageContrib.render)
    pageHooks.add(refoldedPage.hooks)
    check('multi-key: re-folding restores summary', refoldedPage.text.includes('Used: 5-hour 100%, Weekly 80%, Monthly 50%'))

    // Open external links: OpenCode console, OpenCode Go docs, promo, announcement
    primOf(pageOut, 'Button').find(b => b.props.children === 'OpenCode console').props.onClick()
    primOf(pageOut, 'Button').find(b => b.props.children === 'OpenCode Go docs').props.onClick()
    primOf(pageOut, 'Button').find(b => b.props.title === 'https://x.com/opencode/status/1').props.onClick()
    check('opencode: console, docs, and announcement open via ctx.os.openExternal',
      cap.opened.includes('https://opencode.ai/workspace') &&
      cap.opened.includes('https://opencode.ai/v2/docs/console/go') &&
      cap.opened.includes('https://x.com/opencode/status/1'))

    // Manual Refresh button refetches inside the freshness window
    const refreshCountBefore = cap.restCalls.length
    const countPath = (p, from) => cap.restCalls.slice(from).filter(c => c.path === p).length
    primOf(pageOut, 'Button').find(b => b.props.children === 'Refresh').props.onClick()
    await settle()
    check('opencode: manual Refresh button refetches meta, usage, and models inside freshness window',
      countPath('/meta', refreshCountBefore) === 1 &&
      countPath('/opencode/usage', refreshCountBefore) === 1 &&
      countPath('/opencode/models', refreshCountBefore) === 1,
      JSON.stringify(cap.restCalls.slice(refreshCountBefore).map(c => c.path)))

    // Update nudge (gateway newer -> exact app labels + Open Plugins + Copy repo name)
    check('update-nudge: page shows layout-neutral Hermes Market and Force reinstall labels',
      pageOut.text.includes('Usage Kit v2.1.0 is available. This computer has v2.0.3.') &&
      pageOut.text.includes('In Hermes Market (Capabilities in the classic layout), open Plugins, reinstall inktasty/hermes-desktop-plugins with Install from Git (the + button), and turn on Force reinstall (replace if already installed) under Advanced.'),
      pageOut.text)
    primOf(pageOut, 'Button').find(b => b.props.children === 'Open Plugins').props.onClick()
    check('update-nudge: Open Plugins navigates to /capabilities?tab=plugins', sdk.navigations.includes('/capabilities?tab=plugins'))
    primOf(pageOut, 'Button').find(b => b.props.children === 'Copy repo name').props.onClick()
    await settle()
    check('update-nudge: Copy repo name copies slug', cap.copied.includes('inktasty/hermes-desktop-plugins'))

    // Settings panel interactions (chipSource, chipLabel, showRawNames, persistence)
    const chipOut = render(chipContrib.render)
    chipHooks.add(chipOut.hooks)
    check('multi-key: chip follows active key (2/2) 12/47/6% and includes Update available in tip',
      chipOut.text.includes('(2/2)') && chipOut.text.includes('12/47/6%') &&
      !chipOut.text.includes('pool-backup') &&
      (primOf(chipOut, 'Tip')[0]?.props.label || '').includes('Update available: v2.1.0'))
    check('opencode: Go chip exposes state for screen readers',
      chipOut.els.some(e => String(e.props?.className || '').includes('sr-only') && String(e.props?.children || '').includes('Status:')) &&
      chipOut.els.some(e => String(e.props?.['aria-label'] || '').includes('Status: ok')))

    const chipSrcControl = primOf(pageOut, 'SegmentedControl').find(s => (s.props.options || []).some(o => o.id === 'combined'))
    check('settings: chipSource offers Key in use, Combined, Key 1, Key 2',
      Boolean(chipSrcControl) && chipSrcControl.props.options.length === 4)
    chipSrcControl.props.onChange('key:1')
    check('settings: choosing key:1 redirects chip to (1/2) 100/80/50%', render(chipContrib.render).text.includes('(1/2)') && render(chipContrib.render).text.includes('100/80/50%'))
    primOf(render(pageContrib.render), 'SegmentedControl').find(s => (s.props.options || []).some(o => o.id === 'combined')).props.onChange('combined')
    check('settings: choosing combined averages pool (all) 56/64/28%', render(chipContrib.render).text.includes('(all)'))
    primOf(render(pageContrib.render), 'Switch').find(s => s.props['aria-label'] === 'Show key number on the chip').props.onCheckedChange(false)
    check('settings: chip position marker can be turned off', !render(chipContrib.render).text.includes('(all)'))
    primOf(render(pageContrib.render), 'Switch').find(s => s.props['aria-label'] === 'Show key names from Hermes').props.onCheckedChange(true)
    check('settings: credential names can be revealed', render(pageContrib.render).text.includes('pool-primary'))
    check('settings: changes persisted under settings_v2',
      cap.store.get('settings_v2')?.chipSource === 'combined' &&
      cap.store.get('settings_v2')?.chipLabel === false &&
      cap.store.get('settings_v2')?.showRawNames === true)

    // Gateway-older nudge
    metaResp = { ok: true, name: 'usage-kit', version: '1.8.0', features: { opencode_go_key_present: true } }
    refreshCmd.data.run()
    await settle()
    const olderPage = render(pageContrib.render)
    pageHooks.add(olderPage.hooks)
    check('update-nudge: gateway-older shows CLI update command',      olderPage.text.includes('Hermes has an older Usage Kit') && olderPage.text.includes('hermes plugins update usage-kit'))

    // No Go key -> chip auto-hides, page explains why
    metaResp = { ok: true, name: 'usage-kit', version: '2.0.1', features: { opencode_go_key_present: false, opencode_go_key_count: 0 } }
    refreshCmd.data.run()
    await settle()
    const noKeyChip = render(chipContrib.render)
    chipHooks.add(noKeyChip.hooks)
    const noKeyPage = render(pageContrib.render)
    noKeyHooks.add(noKeyPage.hooks)
    check('opencode: no Go key hides status chip', noKeyChip.prims.length === 0 && noKeyChip.text === '')
    check('opencode: no Go key explains reason on plugin page',
      noKeyPage.text.includes('No OpenCode Go key found. Add your key to Hermes to see usage here and in the status bar.') &&
      !noKeyPage.text.includes('OPENCODE_GO_API_KEY'))
    check('opencode: no Go key hides usage blocks but keeps the public models table',
      !noKeyPage.text.includes('of the quota spent') &&
      noKeyPage.text.includes('Models on Go') && noKeyPage.text.includes('Alpha 1'), noKeyPage.text)

    // One-key layout: no per-key header, plain window grid renders
    metaResp = { ok: true, name: 'usage-kit', version: '2.0.1', features: { opencode_go_key_present: true, opencode_go_key_count: 1 } }
    usageResp = makeSnapshot(now)
    refreshCmd.data.run()
    await settle()
    const oneKeyPage = render(pageContrib.render)
    check('one-key: no per-key Key 1 header appears and plain 3-column grid renders',
      !oneKeyPage.text.includes('Key 1') && oneKeyPage.text.includes('5-hour') && oneKeyPage.text.includes('Weekly'))

    // Models failure keeps last table and shows error; REST error preserves data.reason
    modelsResp = { ok: false, error: 'upstream models timeout' }
    usageResp = Promise.reject(Object.assign(new Error('gateway refused'), { code: 503, data: { reason: 'upstream_down' } }))
    refreshCmd.data.run()
    await settle()
    const errPage = render(pageContrib.render)
    check('opencode: models failure shows plain error and keeps last table',
      errPage.text.includes('The model list could not load.') && errPage.text.includes('Alpha 1'))
    check('opencode: REST failure shows one plain sentence without technical detail',
      errPage.text.includes('Could not load OpenCode Go usage.') &&
      !errPage.text.includes('code 503') && !errPage.text.includes('upstream_down'), errPage.text)

    // Multi-key page hooks (10 page + 2 KeyBlock = 12) and single-key/no-key page hooks (10)
    // are each constant. The no-key page renders zero KeyBlocks just like one-key, so it is
    // asserted against the single-key count in its own set (not the multi-key set).
    check('opencode: multi-key page hook count constant across all transitions', pageHooks.size === 1, [...pageHooks].join(','))
    check('opencode: single-key page hook count constant across normal/error states', oneKeyPage.hooks === errPage.hooks, `${oneKeyPage.hooks} vs ${errPage.hooks}`)
    check('opencode: no-key page hook count is constant and matches the single-key page',
      noKeyHooks.size === 1 && noKeyPage.hooks === oneKeyPage.hooks,
      `noKey=${[...noKeyHooks]} oneKey=${oneKeyPage.hooks}`)
    check('opencode: chip hook count stable across all states', chipHooks.size === 1, [...chipHooks].join(','))

    // Restored models cache reports real fetched_at age (never "just now")
    {
      const m = await loadPlugin()
      const oldModels = { ...modelsPayload, fetched_at: new Date(now - 3 * 3600000).toISOString() }
      const c = captureCtx({
        initialStorage: { models_v3: oldModels, migrated_v1: true },
        restHandler: async p => (p === '/meta' ? { ok: true, version: '2.0.1', features: { opencode_go_key_present: true } } : makeSnapshot(now))
      })
      m.mod.register(c.ctx)
      await settle()
      const restoredOut = render(c.contributions.find(x => x.id === 'page').render)
      check('restored cache renders without error and reports real age (3h ago, not just now)',
        !restoredOut.err && restoredOut.text.includes('updated 3h ago') && !restoredOut.text.includes('just now'), restoredOut.text)
      c.disposers.forEach(d => d())
    }

    // Per-key failures: plain short reason on screen, raw detail to console.error
    {
      const m = await loadPlugin()
      const logs = []
      const prevErr = console.error
      console.error = msg => logs.push(String(msg))
      const badKeys = [
        { index: 0, ordinal: 1, label: 'bad-auth', priority: 0, source: 'env:BAD_1', pool_status: 'ok', active: true, benched: false, benched_until: null, ok: false, windows: {}, error: 'API key rejected', status: 401 },
        { index: 1, ordinal: 2, label: 'bad-sub', priority: 1, source: 'env:BAD_2', pool_status: 'ok', active: false, benched: false, benched_until: null, ok: false, windows: {}, error: 'no Go subscription on this key', status: 403 },
        { index: 2, ordinal: 3, label: 'bad-net', priority: 2, source: 'env:BAD_3', pool_status: 'ok', active: false, benched: false, benched_until: null, ok: false, windows: {}, error: 'HTTP 502', status: 502 },
        { index: 3, ordinal: 4, label: 'bad-timeout', priority: 3, source: 'env:BAD_4', pool_status: 'ok', active: false, benched: false, benched_until: null, ok: false, windows: {}, error: 'timed out' }
      ]
      const failedSnap = { ...makeSnapshot(now), keys: badKeys, usable_keys: badKeys.length }
      const c = captureCtx({
        restHandler: async p => {
          if (p === '/meta') return { ok: true, version: '2.0.1', features: { opencode_go_key_present: true } }
          if (p === '/opencode/usage') return failedSnap
          if (p === '/opencode/models') return modelsPayload
          return { ok: true }
        }
      })
      m.mod.register(c.ctx)
      await settle()
      const failedPage = render(c.contributions.find(x => x.id === 'page').render)
      check('per-key failure: plain reasons appear on screen',
        failedPage.text.includes('API key rejected.') &&
        failedPage.text.includes('No Go subscription on this key.') &&
        failedPage.text.includes('OpenCode did not answer.'),
        failedPage.text)
      check('per-key failure: raw server error and HTTP status stay off screen',
        !failedPage.text.includes('HTTP 502') && !failedPage.text.includes('no Go subscription on this key'),
        failedPage.text)
      check('per-key failure: raw technical detail goes to console.error',
        logs.some(l => l.includes('HTTP 502')) &&
        logs.some(l => l.includes('no Go subscription on this key')) &&
        logs.some(l => l.includes('API key rejected')),
        JSON.stringify(logs))
      console.error = prevErr
      c.disposers.forEach(d => d())
    }

    // Stale cached snapshot: real fetched_at age, warn dot, and plain stale note
    {
      const m = await loadPlugin()
      const staleAt = now - 2 * 3600000
      let staleNow = true
      const freshSnap = makeSnapshot(now)
      const staleSnap = {
        ...makeSnapshot(staleAt),
        stale: true,
        fetched_at: new Date(staleAt).toISOString().replace(/\.\d{3}Z$/, 'Z'),
        error: 'usage endpoint returned no windows'
      }
      const c = captureCtx({
        restHandler: async p => {
          if (p === '/meta') return { ok: true, version: '2.0.1', features: { opencode_go_key_present: true } }
          if (p === '/opencode/usage') return staleNow ? staleSnap : freshSnap
          if (p === '/opencode/models') return modelsPayload
          return { ok: true }
        }
      })
      m.mod.register(c.ctx)
      await settle()
      const stalePage = render(c.contributions.find(x => x.id === 'page').render)
      check('stale usage: shows plain last-good note with fetched_at age',
        stalePage.text.includes('Showing the last good reading from 2h ago'), stalePage.text)
      check('stale usage: header age comes from fetched_at, not now',
        stalePage.text.includes('last good read 2h 0m ago') && !stalePage.text.includes('updated 0s ago'),
        stalePage.text.slice(0, 400))
      check('stale usage: header status dot is warning, not green',
        primOf(stalePage, 'StatusDot')[0]?.props.tone === 'warn',
        JSON.stringify(primOf(stalePage, 'StatusDot').map(d => d.props.tone)))
      check('stale usage: stale note is not an error sentence',
        !stalePage.text.includes('usage endpoint returned no windows'))
      staleNow = false
      c.contributions.find(x => x.id === 'refresh').data.run()
      await settle()
      const freshPage = render(c.contributions.find(x => x.id === 'page').render)
      check('stale usage: fresh response clears stale note and returns dot to green',
        !freshPage.text.includes('Showing the last good reading') &&
        primOf(freshPage, 'StatusDot')[0]?.props.tone === 'good')
      c.disposers.forEach(d => d())
    }

    // Overlapping OpenCode refresh race (usage + models)
    {
      const m = await loadPlugin()
      const pendingUsage = []
      const pendingModels = []
      const c = captureCtx({
        restHandler: p => {
          if (p === '/meta') return Promise.resolve({ ok: true, version: '2.0.1', features: { opencode_go_key_present: true } })
          if (p === '/opencode/usage') return new Promise((resolve, reject) => pendingUsage.push({ resolve, reject }))
          if (p === '/opencode/models') return new Promise((resolve, reject) => pendingModels.push({ resolve, reject }))
          return Promise.resolve({ ok: true })
        }
      })
      m.mod.register(c.ctx)
      await settle(4)
      const refCmd = c.contributions.find(x => x.id === 'refresh')
      refCmd.data.run()
      await settle(4)
      refCmd.data.run()
      await settle(4)
      check('overlap refresh starts multiple in-flight requests', pendingUsage.length >= 2 && pendingModels.length >= 2)
      const newerSnap = makeSnapshot(now)
      newerSnap.windows.rolling.used_percent = 33
      newerSnap.keys[0].windows.rolling.used_percent = 33
      pendingUsage.at(-1).resolve(newerSnap)
      pendingModels.at(-1).resolve({ ...modelsPayload, counts: { ...modelsPayload.counts, served: 99 } })
      await settle()
      // Older requests settle late (one stale data, one error) — neither may overwrite newer state
      const staleSnap = makeSnapshot(now)
      staleSnap.windows.rolling.used_percent = 88
      staleSnap.keys[0].windows.rolling.used_percent = 88
      pendingUsage[0].resolve(staleSnap)
      pendingUsage[1]?.reject(new Error('late stale failure'))
      pendingModels[0].reject(new Error('late stale models error'))
      await settle()
      const racePage = render(c.contributions.find(x => x.id === 'page').render)
      const raceChip = render(c.contributions.find(x => x.id === 'opencode-chip').render)
      check('overlap refresh: newer usage reply wins over late stale reply', raceChip.text.includes('33/47/6%'), raceChip.text)
      check('overlap refresh: late stale usage failure does not overwrite newer state', !racePage.text.includes('late stale failure'))
      check('overlap refresh: newer models reply wins over late stale failure', racePage.text.includes('99') && !racePage.text.includes('late stale models error'))
      c.disposers.forEach(d => d())
    }

    // Legacy v1 localStorage migration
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
      check('migration: preserves refreshSec=300 and warnAt=75',
        migCap.store.get('settings_v2')?.refreshSec === 300 && migCap.store.get('settings_v2')?.warnAt === 75)
      check('migration: preserves models_v3', Array.isArray(migCap.store.get('models_v3')?.models))
      check('migration: sets migrated_v1 and does not re-run',
        migCap.store.get('migrated_v1') === true && ns.migrateLegacyStorage(migCap.ctx) === false)
    } finally {
      if (prevLS === undefined) delete globalThis.localStorage
      else globalThis.localStorage = prevLS
    }

    cap.disposers.forEach(d => d())
  } finally {
    Date.now = realNow
    console.error = origErr
    restoreTimers()
  }
}

// ---- 5. Deer Mode (overlay, plurals, glyph, searchability) ------------------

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
    check('deer: statusDelegatingAdvanced singular/plural',
      DEER_OVERLAY.sidebar.row.statusDelegatingAdvanced(1) === '1 deer' &&
      DEER_OVERLAY.sidebar.row.statusDelegatingAdvanced(4) === '4 deers')
    check('deer: srDelegatingAdvanced singular/plural',
      DEER_OVERLAY.sidebar.row.srDelegatingAdvanced(1) === 'reply ready, 1 deer still out grazing' &&
      DEER_OVERLAY.sidebar.row.srDelegatingAdvanced(2) === 'reply ready, 2 deers still out grazing')

    const now = Date.UTC(2026, 9, 15, 12, 0)
    Date.now = () => now
    sdk.host.state.model.set('deepseek/deepseek-v4')
    const cap = captureCtx({
      restHandler: async p => {
        if (p === '/meta') return { ok: true, name: 'usage-kit', version: '2.0.1', features: { opencode_go_key_present: true } }
        if (p === '/opencode/usage') return makeSnapshot(now)
        if (p === '/opencode/models') return makeModelsPayload(now)
        return { ok: true }
      }
    })
    mod.register(cap.ctx)
    await settle()

    const openCmd = cap.contributions.find(c => c.id === 'open')
    const kws = openCmd?.data?.keywords || []
    const refreshKws = cap.contributions.find(c => c.id === 'refresh')?.data?.keywords || []
    for (const oldName of ['DeepSeek Rate', 'deepseek-rate', 'OpenCode Go Usage', 'opencode-usage', 'Session Usage', 'session-usage']) {
      check('searchability: palette keywords include ' + oldName, kws.includes(oldName) && refreshKws.includes(oldName))
      check('searchability: plugin description includes ' + oldName, String(mod.description || '').includes(oldName))
    }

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

    const pageOff = render(pageContrib.render)
    const deerSwitch = primOf(pageOff, 'Switch').find(p => p.props['aria-label'] === 'Deer mode')
    check('deer: Settings switch labelled Deer mode exists', Boolean(deerSwitch))
    const deerRow = primOf(pageOff, 'ToggleRow').find(p => p.props.label === 'Deer mode')
    check('deer: Deer mode row is a ToggleRow with label only (no description or hint)',
      Boolean(deerRow) && !deerRow.props.description && !deerRow.props.hint)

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

    const deerPanel = render(mod.SessionPanel, {
      u: { model: 'deepseek-v4', total: 100, input: 80, output: 20, calls: 1, active_subagents: 2 },
      est: null, error: null, pollError: null, rates: null, deerMode: true
    })
    check('deer: plugin session panel says Active deers in Deer mode', deerPanel.text.includes('Active deers') && !deerPanel.text.includes('Active subagents'))

    const dsOn = render(dsChip.render)
    const sessOn = render(sessChip.render)
    const ocOn = render(ocChip.render)
    check('deer: all three chips render deer SVG glyph when on', hasDeerSvg(dsOn) && hasDeerSvg(sessOn) && hasDeerSvg(ocOn))
    check('deer: chip hook counts stable across toggle',
      dsOn.hooks === dsOff.hooks && sessOn.hooks === sessOff.hooks && ocOn.hooks === ocOff.hooks)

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

    cap.disposers.forEach(d => d())
    const restartCap = captureCtx({
      initialStorage: { settings_v2: { deerMode: true }, migrated_v1: true },
      restHandler: async p => (p === '/meta' ? { ok: true, version: '2.0.1', features: { opencode_go_key_present: true } } : { ok: true })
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

// ---- 6. Hook-count oracle mutant proof --------------------------------------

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
await testOpencodeUsageFull()
await testDeerMode()
await proveOracle()

console.log('\n' + passes + ' passed, ' + fails + ' failed')
process.exitCode = fails ? 1 : 0
