import { atom, host, PALETTE_AREA } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'usage-kit'
const VERSION = '__USAGE_KIT_VERSION__'
const REPO = 'inktasty/hermes-desktop-plugins'
const ROUTE = '/usage-kit'
const PLUGINS_ROUTE = '/capabilities?tab=plugins'
const DELEGATION_SETTINGS_ROUTE = '/settings?tab=config:model&page=delegation'

// Live host atoms resolved ONCE at module load so every component calls
// useValue() unconditionally on every render (prevents React #310).
const NULL_ATOM = atom(null)
const STATE = (host && host.state) || {}
const MODEL_ATOM = STATE.model || NULL_ATOM
const USAGE_ATOM = STATE.focusedUsage || NULL_ATOM
const FOCUS_ATOM = STATE.focusedSessionId || NULL_ATOM
const ACTIVE_ATOM = STATE.activeSessionId || NULL_ATOM

function focusedSid() {
  try {
    return FOCUS_ATOM.get() || ACTIVE_ATOM.get() || null
  } catch (e) {
    return null
  }
}

// ---- shared UTC peak math --------------------------------------------------
// DeepSeek bills peak (2x off-peak) at 01:00-04:00 and 06:00-10:00 UTC,
// Monday to Friday. Weekends and every other UTC hour are off-peak.
const PEAK_BLOCKS = [
  [1, 4],
  [6, 10]
]
const PEAK_MULTIPLIER = 2
const PEAK_PROVIDERS = ['opencode-go', 'opencode-zen', 'opencode', 'deepseek', 'openrouter']
const MAX_SCAN_HOURS = 96

function isDeepSeekModel(model) {
  return /deepseek/i.test(String(model || ''))
}

function isPeak(ms) {
  const d = new Date(ms)
  const weekday = d.getUTCDay() >= 1 && d.getUTCDay() <= 5
  if (!weekday) return false
  const hour = d.getUTCHours()
  return PEAK_BLOCKS.some(b => hour >= b[0] && hour < b[1])
}

function isWeekend(ms) {
  const day = new Date(ms).getUTCDay()
  return day === 0 || day === 6
}

function nextChangeAt(ms) {
  const d = new Date(ms)
  const thisHour = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours())
  const peak = isPeak(ms)
  for (let i = 1; i <= MAX_SCAN_HOURS; i += 1) {
    const t = thisHour + i * 3600000
    if (isPeak(t) !== peak) return t
  }
  return null
}

function peakApplies(model, provider) {
  const name = String(provider || '').toLowerCase()
  return isDeepSeekModel(model) && PEAK_PROVIDERS.indexOf(name) >= 0
}

// ---- shared formatting -----------------------------------------------------

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function parseMs(iso) {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? t : null
}

// Registry release_date is a bare 'YYYY-MM-DD' in UTC. Render it as UTC
// midnight on the viewer's clock so west of UTC it lands on the day the
// release reached this machine. Do NOT shift it back to a local-date parse.
function fmtReleaseDate(raw) {
  const match = ISO_DATE_RE.exec(String(raw == null ? '' : raw).trim())
  if (!match) return null
  const month = Number(match[2])
  const day = Number(match[3])
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null
  const at = new Date(Date.UTC(Number(match[1]), month - 1, day))
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(at)
}

// A stated calendar date (announcement date, promo end date) stays the exact
// calendar day in every timezone.
function fmtCalendarDate(raw) {
  const match = ISO_DATE_RE.exec(String(raw == null ? '' : raw).trim())
  if (!match) return null
  const month = Number(match[2])
  const day = Number(match[3])
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    .format(new Date(Number(match[1]), month - 1, day))
}

function trimMoney(text) {
  const parts = String(text).split('.')
  if (parts.length !== 2) return String(text)
  const kept = parts[1].replace(/0+$/, '')
  return parts[0] + '.' + (kept.length >= 2 ? kept : parts[1].slice(0, 2))
}

function errorText(e) {
  const msg = e && e.message ? String(e.message) : String(e)
  const bits = []
  if (e && typeof e.status === 'number') bits.push('HTTP ' + e.status)
  if (e && typeof e.code === 'number') bits.push('code ' + e.code)
  if (e && e.data && e.data.reason) bits.push('reason ' + String(e.data.reason))
  return bits.length ? msg + ' (' + bits.join('; ') + ')' : msg
}

// ---- shared REST & plugin context ------------------------------------------

let pluginCtx = null

function openExternal(url) {
  if (typeof url !== 'string' || !url) return
  const os = pluginCtx && pluginCtx.os
  if (!os || typeof os.openExternal !== 'function') return
  void os.openExternal(url)
}

async function copyText(text) {
  const os = pluginCtx && pluginCtx.os
  if (!os || typeof os.writeClipboard !== 'function') return false
  try {
    return Boolean(await os.writeClipboard(String(text || '')))
  } catch (e) {
    return false
  }
}

async function restGet(ctx, path, opts) {
  const target = ctx || pluginCtx
  if (!target || typeof target.rest !== 'function') {
    throw new Error('plugin REST bridge unavailable (requires Hermes v1.0.4+)')
  }
  const resp = await target.rest(path, opts)
  if (!resp || typeof resp !== 'object') {
    throw new Error('backend returned an empty response for ' + path)
  }
  return resp
}

// ---- version comparison & backend meta -------------------------------------

export function parseSemver(raw) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(raw == null ? '' : raw).trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function compareVersions(left, right) {
  const a = parseSemver(left)
  const b = parseSemver(right)
  if (!a || !b) return 0
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1
  }
  return 0
}

export function versionStatus(desktopVersion, gatewayVersion) {
  if (!gatewayVersion || !parseSemver(gatewayVersion)) return 'unknown'
  const cmp = compareVersions(gatewayVersion, desktopVersion)
  if (cmp > 0) return 'gateway-newer'
  if (cmp < 0) return 'gateway-older'
  return 'match'
}

const $meta = atom(null)
const $metaError = atom(null)

async function fetchMeta(ctx) {
  try {
    const data = await restGet(ctx, '/meta', { timeoutMs: 20000 })
    if (data.ok === false) {
      $metaError.set(String(data.error || 'meta check failed'))
      return null
    }
    $meta.set(data)
    $metaError.set(null)
    return data
  } catch (e) {
    $metaError.set(errorText(e))
    return null
  }
}

// ---- unified settings & one-time v1 migration ------------------------------

const SETTINGS_KEY = 'settings_v2'
const MIGRATION_KEY = 'migrated_v1'
const POLL_MS = 60000
const REFRESH_CHOICES = [30, 60, 300]
const WARN_CHOICES = [60, 75, 85]
const WARN_CEILING = 85

const DEFAULT_SETTINGS = {
  enableDeepseek: true,
  enableOpencode: true,
  enableSession: true,
  deerMode: false,
  chipSource: 'auto',
  chipLabel: true,
  refreshSec: Math.round(POLL_MS / 1000),
  warnAt: 60,
  showRawNames: false
}

const $settings = atom({ ...DEFAULT_SETTINGS })
let applySettings = () => {}

export function sanitizeSettings(raw) {
  const out = { ...DEFAULT_SETTINGS }
  if (raw && typeof raw === 'object') {
    for (const field of Object.keys(DEFAULT_SETTINGS)) {
      if (raw[field] !== undefined && raw[field] !== null) out[field] = raw[field]
    }
  }
  out.enableDeepseek = out.enableDeepseek !== false
  out.enableOpencode = out.enableOpencode !== false
  out.enableSession = out.enableSession !== false
  out.deerMode = out.deerMode === true
  const source = String(out.chipSource)
  if (source !== 'auto' && source !== 'combined' && !/^key:[1-9][0-9]*$/.test(source)) {
    out.chipSource = DEFAULT_SETTINGS.chipSource
  }
  out.refreshSec = REFRESH_CHOICES.indexOf(Number(out.refreshSec)) >= 0 ? Number(out.refreshSec) : DEFAULT_SETTINGS.refreshSec
  out.warnAt = WARN_CHOICES.indexOf(Number(out.warnAt)) >= 0 ? Number(out.warnAt) : DEFAULT_SETTINGS.warnAt
  out.chipLabel = out.chipLabel !== false
  out.showRawNames = out.showRawNames === true
  return out
}

// ---- Deer mode native language overlay + glyph -----------------------------

let disposeDeerLocale = null
let disposeDeerPalette = null

function syncDeerMode(ctx, enabled) {
  if (enabled) {
    if (!disposeDeerLocale && ctx && ctx.i18n && typeof ctx.i18n.registerAppLocale === 'function') {
      const stop = ctx.i18n.registerAppLocale('en', { translations: DEER_OVERLAY })
      disposeDeerLocale = typeof stop === 'function' ? stop : null
    }
    if (!disposeDeerPalette && ctx && typeof ctx.register === 'function') {
      const stop = ctx.register({
        id: 'deer-delegation',
        area: PALETTE_AREA,
        data: {
          id: 'usageKit.deersSettings',
          label: 'Deers',
          keywords: ['subagent', 'subagents', 'sub-agent', 'delegation', 'deer', 'deers'],
          run: () => host.navigate(DELEGATION_SETTINGS_ROUTE)
        }
      })
      disposeDeerPalette = typeof stop === 'function' ? stop : null
    }
    return
  }
  if (typeof disposeDeerLocale === 'function') {
    const stop = disposeDeerLocale
    disposeDeerLocale = null
    stop()
  }
  if (typeof disposeDeerPalette === 'function') {
    const stop = disposeDeerPalette
    disposeDeerPalette = null
    stop()
  }
}

function DeerGlyph() {
  return jsxs('svg', {
    width: 12,
    height: 12,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.4',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    'data-deer-glyph': 'true',
    style: { flexShrink: 0, display: 'inline-block' },
    children: [
      jsx('path', { d: 'M6 6.5 L4.5 3.5 L3 2.5 M4.5 3.5 L5.5 2' }),
      jsx('path', { d: 'M10 6.5 L11.5 3.5 L13 2.5 M11.5 3.5 L10.5 2' }),
      jsx('path', { d: 'M5.5 7 L3.5 6.2 L4.5 8' }),
      jsx('path', { d: 'M10.5 7 L12.5 6.2 L11.5 8' }),
      jsx('path', { d: 'M5.5 7 L10.5 7 L10 11.5 L8 14 L6 11.5 Z' })
    ]
  })
}

function readLegacyKey(oldPluginId, key) {
  try {
    if (typeof globalThis.localStorage === 'undefined' || !globalThis.localStorage) return null
    const raw = globalThis.localStorage.getItem('hermes.plugin.' + oldPluginId + '.' + key)
    if (raw === null) return null
    return JSON.parse(raw)
  } catch (e) {
    return null
  }
}

export function migrateLegacyStorage(ctx) {
  if (!ctx || !ctx.storage || typeof ctx.storage.get !== 'function' || typeof ctx.storage.set !== 'function') {
    return false
  }
  if (ctx.storage.get(MIGRATION_KEY, false) === true) return false
  let migrated = false
  try {
    const existing = ctx.storage.get(SETTINGS_KEY, null)
    if (!existing) {
      const legacyOc = readLegacyKey('opencode-usage', 'settings_v1')
      const legacyDs = readLegacyKey('deepseek-rate', 'settings_v1')
      const legacySess = readLegacyKey('session-usage', 'settings_v1')
      const merged = {}
      if (legacyDs && typeof legacyDs === 'object') Object.assign(merged, legacyDs)
      if (legacySess && typeof legacySess === 'object') Object.assign(merged, legacySess)
      if (legacyOc && typeof legacyOc === 'object') Object.assign(merged, legacyOc)
      if (Object.keys(merged).length > 0) {
        ctx.storage.set(SETTINGS_KEY, sanitizeSettings(merged))
        migrated = true
      }
    }
    const existingModels = ctx.storage.get('models_v3', null)
    if (!existingModels) {
      const legacyModels = readLegacyKey('opencode-usage', 'models_v3')
      if (legacyModels && typeof legacyModels === 'object' && Array.isArray(legacyModels.models)) {
        ctx.storage.set('models_v3', legacyModels)
        migrated = true
      }
    }
  } finally {
    ctx.storage.set(MIGRATION_KEY, true)
  }
  return migrated
}
