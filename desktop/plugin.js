/**
 * Hermes desktop plugin: Usage Kit (v2.0.0).
 *
 * GENERATED FILE — edit src/*.js and run `node tools/build-desktop.mjs`.
 * Plain ESM, loaded uncompiled by Hermes Desktop: UI is jsx() calls, not JSX.
 */
import {
  atom,
  Badge,
  Button,
  cn,
  Codicon,
  EmptyState,
  haptic,
  host,
  PALETTE_AREA,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ROUTES_AREA,
  SearchField,
  SegmentedControl,
  Separator,
  SIDEBAR_NAV_AREA,
  STATUSBAR_AREAS,
  StatusDot,
  Switch,
  Tip,
  useValue
} from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

// === src/deer-overlay.js ===

// Deer mode language overlay for Hermes desktop v1.0.4.
// ES module: import { DEER_OVERLAY, DEER_KEYS } from './deer-overlay.js'
// Pass DEER_OVERLAY as `translations` to registerAppLocale('en', { translations }).
// Only keys whose bundled English value mentions subagent are overridden; all
// other copy comes from the bundled catalog. Function-valued keys stay functions.

export const DEER_OVERLAY = {
  promptNotices: {
    desktopCommands: {
      agentsEmpty: 'No active deers or background processes in this chat.',
      subagentsHeader: count => `Deers (${count}):`,
      subagentFallback: 'deer'
    }
  },
  settings: {
    subpages: {
      advancedDelegation: 'Deers'
    },
    model: {
      tasks: {
        review: {
          hint: '/review reviewer deer'
        }
      },
      subagents: {
        providerLabel: 'Deer Provider',
        modelLabel: 'Deer Model',
        customProviderLabel: 'Custom deer provider',
        parentModelWarning:
          'The chosen provider must support the parent model. A provider-only route can fail if the model is incompatible. If that provider sets its own default model, deers use that one instead.',
        routing: {
          settingsTitle: 'Deer defaults',
          intro: 'How each deer gets its model.',
          modes: {
            default: {
              description: 'Every deer runs on the deer model below.'
            },
            model_map: {
              description: 'Name a few models. The agent picks one for each deer.'
            },
            profile_routes: {
              description: 'Deers run as one of your profiles, with its own model, skills and keys.'
            }
          },
          modeFailed: 'Could not change deer routing',
          loadFailed: 'Could not load deer routing',
          blockedDetail: 'This mode is saved, so Hermes refuses every deer instead of quietly using Default.',
          blockedMissing: 'Deers will not start until Advanced Delegation is installed.',
          blockedDisabled: 'Deers will not start until Advanced Delegation is turned on for this profile.',
          blockedNotLoaded: 'Deers will not start until Hermes loads Advanced Delegation. Restart Hermes to finish.',
          blockedUnavailable: label =>
            `Deers will not start until ${label} can run here. Its plugin reports it cannot.`,
          blockedUnregistered: name =>
            `Deers will not start until a plugin that provides “${name}” is installed and turned on.`,
          modelRoutesEmpty: "No routes yet. Until you add one, deers use the main agent's model.",
          deleteConfirmBody: 'Deers can no longer pick it.',
          dialogDesc: 'The agent reads the name and description to decide which route a deer takes.',
          effortInherit: 'Deer default',
          profileRoutesTitle: 'Profiles deers can run as',
          inactiveModelMap: route =>
            `Model routes pick each deer's model. Deers that pick no route use “${route}”.`,
          inactiveProfiles: profile =>
            `Profile routes pick each deer's profile. Deers that pick no profile run as “${profile}”.`,
          inactiveModelMapNoDefault: "Model routes pick each deer's model. Deers that pick no route use the main agent's model.",
          inactiveProfilesNoDefault: "Profile routes pick each deer's profile. Deers that pick no profile use the main agent's model.",
          inactivePlugin: label => `${label} decides each deer's model, so this setting does not apply.`
        }
      }
    }
  },
  agents: {
    subtitle: 'Live deer activity for the current turn.',
    emptyTitle: 'No deers out grazing',
    steerPlaceholder: 'Nudge this deer',
    requestRejected: 'The deer did not accept the request'
  },
  sidebar: {
    row: {
      statusDelegatingAdvanced: count => `${count} ${count === 1 ? 'deer' : 'deers'}`,
      popoverWorkingAdvanced: count => `Writing reply · ${count} ${count === 1 ? 'deer' : 'deers'} out grazing`,
      popoverDelegatingAdvanced: count => `${count} ${count === 1 ? 'deer' : 'deers'} out grazing`,
      srDelegatingAdvanced: count => `reply ready, ${count} ${count === 1 ? 'deer' : 'deers'} still out grazing`,
      srAllTasksDoneAdvanced: 'the herd is home'
    }
  },
  composer: {
    commandDescs: {
      '/review': 'Spawn an independent deer to review the work just discussed (PR, code, docs)'
    }
  },
  statusStack: {
    subagent: 'Deer',
    subagents: count => `${count} Deer${count === 1 ? '' : 's'}`
  },
  updates: {
    wait: {
      kindSubagent: 'Deer'
    }
  },
  shell: {
    statusbar: {
      subagents: count => `${count} deer${count === 1 ? '' : 's'}`,
      contextUsagePanel: {
        categories: {
          subagent_definitions: 'Deer definitions'
        }
      }
    }
  }
}

export const DEER_KEYS = [
  'promptNotices.desktopCommands.agentsEmpty',
  'promptNotices.desktopCommands.subagentsHeader',
  'promptNotices.desktopCommands.subagentFallback',
  'settings.subpages.advancedDelegation',
  'settings.model.tasks.review.hint',
  'settings.model.subagents.providerLabel',
  'settings.model.subagents.modelLabel',
  'settings.model.subagents.customProviderLabel',
  'settings.model.subagents.parentModelWarning',
  'settings.model.subagents.routing.settingsTitle',
  'settings.model.subagents.routing.intro',
  'settings.model.subagents.routing.modes.default.description',
  'settings.model.subagents.routing.modes.model_map.description',
  'settings.model.subagents.routing.modes.profile_routes.description',
  'settings.model.subagents.routing.modeFailed',
  'settings.model.subagents.routing.loadFailed',
  'settings.model.subagents.routing.blockedDetail',
  'settings.model.subagents.routing.blockedMissing',
  'settings.model.subagents.routing.blockedDisabled',
  'settings.model.subagents.routing.blockedNotLoaded',
  'settings.model.subagents.routing.blockedUnavailable',
  'settings.model.subagents.routing.blockedUnregistered',
  'settings.model.subagents.routing.modelRoutesEmpty',
  'settings.model.subagents.routing.deleteConfirmBody',
  'settings.model.subagents.routing.dialogDesc',
  'settings.model.subagents.routing.effortInherit',
  'settings.model.subagents.routing.profileRoutesTitle',
  'settings.model.subagents.routing.inactiveModelMap',
  'settings.model.subagents.routing.inactiveProfiles',
  'settings.model.subagents.routing.inactiveModelMapNoDefault',
  'settings.model.subagents.routing.inactiveProfilesNoDefault',
  'settings.model.subagents.routing.inactivePlugin',
  'agents.subtitle',
  'agents.emptyTitle',
  'agents.steerPlaceholder',
  'agents.requestRejected',
  'sidebar.row.statusDelegatingAdvanced',
  'sidebar.row.popoverWorkingAdvanced',
  'sidebar.row.popoverDelegatingAdvanced',
  'sidebar.row.srDelegatingAdvanced',
  'sidebar.row.srAllTasksDoneAdvanced',
  'composer.commandDescs./review',
  'statusStack.subagent',
  'statusStack.subagents',
  'updates.wait.kindSubagent',
  'shell.statusbar.subagents',
  'shell.statusbar.contextUsagePanel.categories.subagent_definitions'
]

// === src/shared.js ===

const ID = 'usage-kit'
const VERSION = '2.0.0'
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
  return e && e.message ? String(e.message) : String(e)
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
    throw new Error('Usage Kit needs Hermes 1.0.4 or newer.')
  }
  const resp = await target.rest(path, opts)
  if (!resp || typeof resp !== 'object') {
    throw new Error('Hermes did not answer. Try again.')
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
      console.error('[usage-kit] meta check failed: ' + String(data.error || 'no data'))
      $metaError.set('Could not check the Usage Kit version on Hermes.')
      return null
    }
    $meta.set(data)
    $metaError.set(null)
    return data
  } catch (e) {
    console.error('[usage-kit] meta check failed: ' + errorText(e))
    $metaError.set('Could not check the Usage Kit version on Hermes.')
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

// === src/deepseek-rate.js ===

// ---- DeepSeek peak / off-peak chip -----------------------------------------

const DS_TICK_MS = 20000
const DS_FOCUS_POLL_MS = 10000

// Badge variants this app build defines: default, muted, success, warn,
// destructive, outline, solid.

function localHourLabel(ms) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }).format(new Date(ms))
}

function localPeakText(atMs) {
  const d = new Date(atMs)
  const midnightUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return PEAK_BLOCKS.map(
    b => localHourLabel(midnightUtc + b[0] * 3600000) + ' to ' + localHourLabel(midnightUtc + b[1] * 3600000)
  ).join(' and ')
}

function rateSnapshot(ms) {
  return { peak: isPeak(ms), weekend: isWeekend(ms), nextChangeAt: nextChangeAt(ms), at: ms }
}

function fmtWhen(iso, nowMs) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return 'soon'
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }).format(d)
  if (d.toDateString() === new Date(nowMs).toDateString()) return time
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(d)
  return day + ' ' + time
}

const $rate = atom(rateSnapshot(Date.now()))
const $sessModel = atom('')
const $sessModelFor = atom(null)

let dsPollFailures = 0
let dsModelGeneration = 0
let dsModelMethod = null

async function requestFocusedModel(sid) {
  if (dsModelMethod === 'session.usage') return host.request('session.usage', { session_id: sid })
  try {
    const resp = await host.request('session.stats', { session_id: sid })
    dsModelMethod = 'session.stats'
    return resp
  } catch (e) {
    const resp = await host.request('session.usage', { session_id: sid })
    if (resp && typeof resp === 'object') dsModelMethod = 'session.usage'
    return resp
  }
}

async function pollFocusedModel() {
  const sid = focusedSid()
  if (!sid) return
  const generation = ++dsModelGeneration
  try {
    const resp = await requestFocusedModel(sid)
    if (focusedSid() !== sid || generation !== dsModelGeneration) return
    dsPollFailures = 0
    const model = resp && typeof resp.model === 'string' ? resp.model : ''
    if ($sessModelFor.get() !== sid) $sessModelFor.set(sid)
    if ($sessModel.get() !== model) $sessModel.set(model)
  } catch (e) {
    if (generation !== dsModelGeneration) return
    dsPollFailures += 1
    if (dsPollFailures === 1) {
      console.error('[usage-kit:deepseek-rate] session model poll failed: ' + errorText(e))
    }
  }
}

function RateChip() {
  // All hooks run unconditionally ahead of the feature-toggle return.
  const settings = useValue($settings)
  const rate = useValue($rate)
  const pickerModel = useValue(MODEL_ATOM) || ''
  const sessUsage = useValue(USAGE_ATOM)
  const focusAtomValue = useValue(FOCUS_ATOM)
  const activeAtomValue = useValue(ACTIVE_ATOM)
  const polledModel = useValue($sessModel)
  const polledFor = useValue($sessModelFor)
  const meta = useValue($meta)

  if (!settings.enableDeepseek) return null

  const focused = focusAtomValue || activeAtomValue || null
  // session.stats / session.usage polling is the authoritative model source.
  // focusedUsage.model is outside the v1.0.4 UsageStats TS type and is used
  // only as an opportunistic accelerator when present.
  const polledForFocus = focused !== null && polledFor === focused
  const liveModel = sessUsage && typeof sessUsage.model === 'string' ? sessUsage.model : ''
  const sessionModel = (polledForFocus ? polledModel : '') || liveModel
  const pickerDecides = focused === null || (polledForFocus && !sessionModel)
  const deepseekActive = sessionModel
    ? isDeepSeekModel(sessionModel)
    : pickerDecides && isDeepSeekModel(pickerModel)

  if (!deepseekActive) return null

  const when = fmtWhen(rate.nextChangeAt, rate.at)
  const localPeak = localPeakText(rate.at)
  let label = rate.weekend
    ? 'Off-peak all weekend. DeepSeek uses its normal rate on OpenCode Go.'
    : rate.peak
      ? 'Peak now. DeepSeek uses its 2x rate on OpenCode Go. The normal rate returns ' +
        when +
        '. Peak hours: ' + localPeak + ', your time.'
      : 'Off-peak now. DeepSeek uses its normal rate on OpenCode Go. The 2x rate starts ' +
        when +
        '. Peak hours: ' + localPeak + ', your time.'

  const vState = versionStatus(VERSION, meta && meta.version)
  if (vState === 'gateway-newer') {
    label += '. Update available: v' + meta.version
  }

  return jsx(Tip, {
    label,
    children: jsxs('span', {
      className: 'inline-flex h-full cursor-default items-center gap-1.5 px-1.5 text-[0.6875rem]',
      children: [
        settings.deerMode ? jsx(DeerGlyph, {}) : null,
        jsx('span', { className: 'text-(--ui-text-tertiary)', children: 'DeepSeek' }),
        jsx(Badge, {
          variant: rate.peak ? 'warn' : 'success',
          size: 'xs',
          children: rate.peak ? 'Peak 2x' : 'Off-peak'
        })
      ]
    })
  })
}

function registerDeepseekRate(ctx) {
  $rate.set(rateSnapshot(Date.now()))
  void pollFocusedModel()
  const pollTimer = setInterval(pollFocusedModel, DS_FOCUS_POLL_MS)
  const stopFocusWatch =
    typeof FOCUS_ATOM.listen === 'function' ? FOCUS_ATOM.listen(() => void pollFocusedModel()) : null
  const stopActiveWatch =
    typeof ACTIVE_ATOM.listen === 'function'
      ? ACTIVE_ATOM.listen(() => {
          try {
            if (!FOCUS_ATOM.get()) void pollFocusedModel()
          } catch (e) {
            void pollFocusedModel()
          }
        })
      : null

  const tickTimer = setInterval(() => {
    const next = rateSnapshot(Date.now())
    const prev = $rate.get()
    if (prev.peak !== next.peak || prev.weekend !== next.weekend || prev.nextChangeAt !== next.nextChangeAt) {
      $rate.set(next)
    }
  }, DS_TICK_MS)

  const dispose = () => {
    clearInterval(pollTimer)
    clearInterval(tickTimer)
    if (typeof stopFocusWatch === 'function') stopFocusWatch()
    if (typeof stopActiveWatch === 'function') stopActiveWatch()
  }
  if (typeof ctx.onDispose === 'function') ctx.onDispose(dispose)

  return {
    id: 'deepseek-chip',
    area: STATUSBAR_AREAS.right,
    order: 30,
    render: () => jsx(RateChip, {})
  }
}

// === src/session-usage.js ===

// ---- Session usage cost chip & hover popover -------------------------------

const SESSION_POLL_MS = 120000
const PRICE_CACHE_MS = 6 * 3600000
const NO_RELEASE_DATE = 'the model registry publishes no release date for this model'

function fmtTokens(n) {
  if (n == null || !Number.isFinite(n)) return null
  if (n >= 1000000) return (n / 1000000).toFixed(n >= 10000000 ? 0 : 1) + 'M'
  if (n >= 1000) return (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'K'
  return String(n)
}

function fmtCents(micros) {
  const d = micros / 1000000
  if (d === 0) return '$0.00'
  if (d < 0.01) return '$' + d.toFixed(4)
  if (d < 1) return '$' + d.toFixed(3)
  return '$' + d.toFixed(2)
}

function fmtSessionUsd(d) {
  if (!Number.isFinite(d)) return null
  if (d === 0) return '$0.00'
  if (d < 0.01) return '$' + d.toFixed(4)
  if (d < 1) return '$' + d.toFixed(3)
  return '$' + d.toFixed(2)
}

function fmtRateAmount(n) {
  if (!Number.isFinite(n)) return '—'
  if (n === 0) return '$0'
  if (n < 0.01) return '$' + String(Number(n.toFixed(6)))
  if (n < 1) return '$' + trimMoney(n.toFixed(3))
  return '$' + n.toFixed(2)
}

function rateCard(rates, peak) {
  const mult = peak ? PEAK_MULTIPLIER : 1
  return {
    input: rates.input * mult,
    output: rates.output * mult,
    cacheRead: (Number.isFinite(rates.cache_read) ? rates.cache_read : rates.input) * mult,
    priced: Number.isFinite(rates.cache_read)
  }
}

function tokensOf(u) {
  const prompt = Number.isFinite(u.prompt) && u.prompt > 0 ? u.prompt : Number.isFinite(u.input) ? u.input : 0
  const output = Number.isFinite(u.output) ? u.output : 0
  const pct = Number.isFinite(u.cache_hit_pct) ? Math.max(0, Math.min(100, u.cache_hit_pct)) : 0
  const cacheRead = prompt * (pct / 100)
  return { prompt, output, cacheRead, miss: Math.max(0, prompt - cacheRead) }
}

function usageFromStats(stats) {
  if (!stats || !Number.isFinite(stats.total_tokens)) throw new Error('Invalid session.stats response')
  const usage = {
    model: stats.model || '',
    provider: stats.provider || '',
    input: stats.input_tokens || stats.prompt_tokens || 0,
    output: stats.output_tokens || stats.completion_tokens || 0,
    reasoning: stats.reasoning_tokens || 0,
    prompt: stats.prompt_tokens || 0,
    completion: stats.completion_tokens || 0,
    total: stats.total_tokens || 0,
    calls: stats.api_calls || 0
  }
  const used = stats.last_prompt_tokens || 0
  const maximum = stats.context_length || 0
  if (used && maximum) {
    usage.context_used = Math.min(used, maximum)
    usage.context_max = maximum
    usage.context_percent = Math.max(0, Math.min(100, Math.round(usage.context_used / maximum * 100)))
  }
  if (stats.context_source != null) usage.compressions = stats.compression_count || 0
  if (stats.prompt_tokens > 0 && stats.cache_read_tokens > 0) {
    usage.cache_hit_pct = Math.max(0, Math.min(100, Math.round(stats.cache_read_tokens / stats.prompt_tokens * 100)))
  }
  if (Number.isFinite(stats.active_subagents)) usage.active_subagents = stats.active_subagents
  return usage
}

function costOf(miss, cacheRead, output, card) {
  return (miss * card.input + cacheRead * card.cacheRead + output * card.output) / 1000000
}

export function accumulate(prev, u, rates, nowMs, sessionModel) {
  if (!u || !rates) return prev || null
  if (!Number.isFinite(rates.input) || !Number.isFinite(rates.output)) return prev || null
  if (rates.model && sessionModel && String(rates.model) !== String(sessionModel)) return prev || null
  const peak = peakApplies(rates.model, rates.provider)
    && isDeepSeekModel(sessionModel || rates.model)
    && isPeak(nowMs)
  const card = rateCard(rates, peak)
  const now = tokensOf(u)
  const base = prev || { miss: 0, cacheRead: 0, output: 0, usd: 0 }
  const basePrompt = Number.isFinite(base.prompt) ? base.prompt : (base.miss || 0) + (base.cacheRead || 0)
  const delta = (nowV, baseV) => (nowV >= (baseV || 0) ? nowV - (baseV || 0) : nowV)
  const newPrompt = delta(now.prompt, basePrompt)
  const newSplit = tokensOf({ ...u, prompt: newPrompt, input: newPrompt })
  const deltaUsd = costOf(
    newSplit.miss,
    newSplit.cacheRead,
    delta(now.output, base.output),
    card
  )
  const usd = (base.usd || 0) + deltaUsd
  if (!Number.isFinite(usd)) return prev || null
  const tierApplies = peakApplies(rates.model, rates.provider)
  return {
    usd,
    peak,
    tierApplies,
    priced: card.priced,
    provider: rates.provider,
    model: rates.model,
    prompt: now.prompt,
    miss: (base.miss || 0) + newSplit.miss,
    cacheRead: (base.cacheRead || 0) + newSplit.cacheRead,
    output: now.output
  }
}

export function mergeUsage(polled, live) {
  const base = polled ? { ...polled } : {}
  if (!live || typeof live !== 'object') return base
  for (const k of ['input', 'output', 'reasoning', 'total', 'calls', 'prompt', 'completion']) {
    if (Number.isFinite(live[k])) {
      if (!Number.isFinite(base[k]) || live[k] > base[k]) base[k] = live[k]
    }
  }
  const baseCompressions = Number.isFinite(base.compressions) ? base.compressions : 0
  const liveCompressions = Number.isFinite(live.compressions) ? live.compressions : 0
  const newerContext = liveCompressions > baseCompressions || (liveCompressions === baseCompressions
    && !(Number.isFinite(polled && polled.total) && Number.isFinite(live.total) && live.total < polled.total))
  if (newerContext) {
    for (const k of ['context_used', 'context_max', 'context_percent']) {
      if (Number.isFinite(live[k])) base[k] = live[k]
    }
  }
  if (Number.isFinite(live.compressions)) base.compressions = Math.max(baseCompressions, live.compressions)
  if (Number.isFinite(live.cache_hit_pct)) base.cache_hit_pct = live.cache_hit_pct
  // session.stats / session.usage polling is the authoritative source for
  // model and provider; live focusedUsage fields are opportunistic only.
  if (!base.model && typeof live.model === 'string' && live.model) base.model = live.model
  if (!base.provider && typeof live.provider === 'string' && live.provider) base.provider = live.provider
  if (Number.isFinite(live.dev_credits_spent_micros)) base.dev_credits_spent_micros = live.dev_credits_spent_micros
  if (typeof live.active_subagents === 'number') base.active_subagents = live.active_subagents
  return base
}

function SessionRow({ label, value, strong, title }) {
  const valueProps = { className: strong ? 'font-semibold text-foreground' : 'text-foreground', children: value }
  if (title) valueProps.title = title
  return jsxs('div', {
    className: 'flex items-center justify-between gap-3',
    children: [
      jsx('span', { className: 'text-(--ui-text-secondary)', children: label }),
      jsx('span', valueProps)
    ]
  })
}

function RateBlock({ card, peak }) {
  const cells = [
    ['Input', card.input],
    ['Output', card.output],
    ['Cache read', card.cacheRead]
  ]
  return jsxs('div', {
    className: 'space-y-1 pt-0.5',
    children: [
      jsx('div', {
        className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
        children: peak ? 'Peak prices per 1 million tokens (2x)' : 'Prices per 1 million tokens'
      }),
      jsx('div', {
        className: 'flex items-baseline justify-between gap-2 text-[0.6875rem] tabular-nums',
        children: cells.map(cell => jsxs('span', {
          className: 'flex items-baseline gap-1',
          children: [
            jsx('span', { className: 'text-(--ui-text-tertiary)', children: cell[0] }),
            jsx('span', { className: 'text-foreground', children: fmtRateAmount(cell[1]) })
          ]
        }, cell[0]))
      })
    ]
  })
}

function costNote(key, text) {
  return jsx('div', { className: 'pt-0.5 text-[0.6875rem] text-(--ui-text-tertiary)', children: text }, key)
}

export function SessionPanel({ u, est, error, pollError, rates, updateNotice }) {
  const billed = Number.isFinite(u && u.dev_credits_spent_micros)
  const peak = est ? est.peak : false
  const priced = Boolean(rates) && Number.isFinite(rates.input) && Number.isFinite(rates.output)
  const card = priced ? rateCard(rates, peak) : null
  const released = fmtReleaseDate(rates && rates.released)
  const kids = [
    jsxs('div', {
      className: 'flex items-center justify-between',
      children: [
        jsx('span', { className: 'font-semibold text-foreground', children: 'This session' }),
        u && u.model
          ? jsx('span', {
              className: 'truncate text-[0.6875rem] text-(--ui-text-tertiary)',
              style: { maxWidth: '150px' },
              title: u.model,
              children: u.model
            })
          : null
      ]
    }, 'head'),
    jsx(SessionRow, {
      label: 'Released',
      value: released || '—',
      title: released ? null : NO_RELEASE_DATE
    }, 'released')
  ]

  const tot = fmtTokens(u && u.total)
  if (tot == null && !(u && u.calls) && !Number.isFinite(u && u.context_percent)) {
    if (pollError) {
      kids.push(jsx('div', {
        className: 'pt-0.5 text-[0.6875rem] text-destructive',
        children: pollError
      }, 'pollerr'))
    } else {
      kids.push(jsx('div', {
        className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
        children: 'No turns yet in this session'
      }, 'empty'))
    }
    if (error) {
      kids.push(jsx('div', { className: 'pt-0.5 text-[0.6875rem] text-destructive', children: error }, 'rateerr'))
    }
    if (card) {
      kids.push(jsx(RateBlock, { card, peak }, 'rates'))
    }
    if (updateNotice) {
      kids.push(costNote('upd', updateNotice))
    }
    return jsx('div', { className: 'space-y-1.5', children: kids })
  }

  if (u && u.input != null) kids.push(jsx(SessionRow, { label: 'Input tokens', value: fmtTokens(u.input) || '0' }, 'in'))
  if (u && u.output != null) kids.push(jsx(SessionRow, { label: 'Output tokens', value: fmtTokens(u.output) || '0' }, 'out'))
  if (u && Number.isFinite(u.reasoning) && u.reasoning > 0) kids.push(jsx(SessionRow, { label: 'Reasoning tokens', value: fmtTokens(u.reasoning) || '0' }, 'reas'))
  if (tot != null) kids.push(jsx(SessionRow, { label: 'Total tokens', value: tot, strong: true }, 'tot'))
  if (u && Number.isFinite(u.cache_hit_pct)) kids.push(jsx(SessionRow, { label: 'Cache hit', value: '◎ ' + u.cache_hit_pct + '%' }, 'cache'))
  if (u && u.calls != null) kids.push(jsx(SessionRow, { label: 'API calls', value: String(u.calls) }, 'calls'))
  kids.push(
    jsx(SessionRow, {
      label: billed ? 'Billed cost' : 'Estimated cost',
      value: billed ? fmtCents(u.dev_credits_spent_micros) : est ? fmtSessionUsd(est.usd) : '—',
      strong: true
    }, 'cost')
  )
  if (card) {
    kids.push(jsx(RateBlock, { card, peak }, 'rates'))
  }
  if (u && Number.isFinite(u.context_percent)) kids.push(jsx(SessionRow, { label: 'Context used', value: u.context_percent + '%' }, 'ctx'))
  if (u && Number.isFinite(u.compressions) && u.compressions > 0) kids.push(jsx(SessionRow, { label: 'Compressions', value: String(u.compressions) }, 'comp'))
  if (u && Number.isFinite(u.active_subagents)) kids.push(jsx(SessionRow, { label: 'Active subagents', value: String(u.active_subagents) }, 'subs'))

  if (pollError) {
    kids.push(jsx('div', {
      className: 'pt-0.5 text-[0.6875rem] text-destructive',
      children: pollError
    }, 'pollerr'))
  }
  if (error) {
    kids.push(jsx('div', { className: 'pt-0.5 text-[0.6875rem] text-destructive', children: error }, 'rateerr'))
  }
  if (billed) {
    kids.push(costNote('key-billed', 'Billed spend reported by the provider'))
  } else if (est) {
    const tier = est.tierApplies ? (est.peak ? ' · 2x rate' : ' · normal rate') : ''
    const cache = est.priced ? '' : ' · cached tokens at the input price'
    kids.push(costNote('est', 'Estimate using ' + est.provider + ' prices for ' + est.model + tier + cache))
  } else {
    kids.push(costNote('nocost', 'No cost yet. Prices for this model are not loaded.'))
  }
  if (updateNotice) {
    kids.push(costNote('upd', updateNotice))
  }

  return jsx('div', { className: 'space-y-1.5', children: kids })
}

function registerSessionUsage(ctx) {
  const sessData = atom({})
  const fetchedAt = atom({})
  const pollErrors = atom({})
  const ratesData = atom({})
  const pendingRates = new Map()
  const costData = atom({})
  let usageMethod = null
  let usageGeneration = 0

  function ratesKey(model, provider) {
    return JSON.stringify([String(model || '').trim(), String(provider || '').trim()])
  }

  function buildPricePath(model, provider) {
    const params = []
    if (model) params.push('model=' + encodeURIComponent(model))
    if (provider) params.push('provider=' + encodeURIComponent(provider))
    return params.length ? '/price?' + params.join('&') : '/price'
  }

  function loadRates(model, provider) {
    const want = String(model || '').trim()
    const providerId = String(provider || '').trim()
    const key = ratesKey(want, providerId)
    const cached = ratesData.get()[key]
    if (cached?.rates && Number.isFinite(cached.at) && Date.now() - cached.at < PRICE_CACHE_MS) {
      return Promise.resolve()
    }
    if (pendingRates.has(key)) return pendingRates.get(key)
    const pending = (async () => {
      try {
        const parsed = await restGet(ctx, buildPricePath(want, providerId), { timeoutMs: 30000 })
        if (parsed.ok === false) {
          const message = typeof parsed.error === 'string' && parsed.error.replace(/\s+/g, ' ').trim()
          throw new Error(message || 'Pricing lookup failed')
        }
        const priced = Number.isFinite(parsed.input) && Number.isFinite(parsed.output)
        const dated = typeof parsed.released === 'string'
        if (!priced && !dated) {
          throw new Error('Pricing lookup returned neither rates nor release date')
        }
        ratesData.set({ ...ratesData.get(), [key]: { rates: parsed, error: null, at: Date.now() } })
      } catch (e) {
        console.error('[usage-kit] price request failed: ' + errorText(e))
        ratesData.set({ ...ratesData.get(), [key]: { rates: null, error: 'Prices could not load.' } })
      } finally {
        pendingRates.delete(key)
      }
    })()
    pendingRates.set(key, pending)
    return pending
  }

  function trackCost(sid, usage) {
    const rates = usage && ratesData.get()[ratesKey(usage.model, usage.provider)]?.rates
    if (!sid || !usage || !rates) return
    const prev = costData.get()[sid] || null
    const next = accumulate(prev, usage, rates, Date.now(), usage.model)
    if (!next) return
    if (prev && prev.usd === next.usd && prev.peak === next.peak && prev.model === next.model) return
    costData.set({ ...costData.get(), [sid]: next })
  }

  async function fetchOnce() {
    const sid = focusedSid()
    if (!sid) return
    const generation = ++usageGeneration
    try {
      let resp
      if (usageMethod === 'session.usage') {
        resp = await host.request('session.usage', { session_id: sid })
      } else {
        try {
          resp = usageFromStats(await host.request('session.stats', { session_id: sid }))
          usageMethod = 'session.stats'
        } catch (e) {
          resp = await host.request('session.usage', { session_id: sid })
          if (resp && typeof resp === 'object') usageMethod = 'session.usage'
        }
      }
      if (resp && typeof resp === 'object') {
        if (generation !== usageGeneration) return
        delete resp.credits_lines
        const curMap = sessData.get()
        const prev = curMap[sid] || null
        const merged = mergeUsage(prev, resp)
        merged.sid = sid
        sessData.set({ ...curMap, [sid]: merged })
        if (pollErrors.get()[sid]) {
          pollErrors.set({ ...pollErrors.get(), [sid]: null })
        }
        const times = fetchedAt.get()
        fetchedAt.set({
          ...times,
          [sid]: new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
        })
        if (merged.model) await loadRates(merged.model, merged.provider)
        if (generation !== usageGeneration) return
        trackCost(sid, merged)
      }
    } catch (e) {
      if (generation !== usageGeneration) return
      console.error('[usage-kit] session usage request failed: ' + errorText(e))
      pollErrors.set({ ...pollErrors.get(), [sid]: 'Session usage could not load.' })
    }
  }

  void fetchOnce()
  void loadRates()
  const timer = setInterval(fetchOnce, SESSION_POLL_MS)
  const dispose = () => clearInterval(timer)
  if (typeof ctx.onDispose === 'function') ctx.onDispose(dispose)

  function SessionChip() {
    const settings = useValue($settings)
    const sessMap = useValue(sessData)
    const errMap = useValue(pollErrors)
    const loadedRates = useValue(ratesData)
    const costs = useValue(costData)
    const focusValue = useValue(FOCUS_ATOM)
    const activeValue = useValue(ACTIVE_ATOM)
    const live = useValue(USAGE_ATOM)
    const meta = useValue($meta)
    const [open, setOpen] = useState(false)

    const sid = focusValue || activeValue
    const sess = sessMap[sid] || null
    const pollErr = errMap[sid] || null

    useEffect(() => {
      if ($settings.get().enableSession) void fetchOnce()
    }, [sid])

    const u = mergeUsage(sess, live)
    const rateEntry = loadedRates[u.model ? ratesKey(u.model, u.provider) : ratesKey()]
    const rates = rateEntry?.rates || null
    const ratesErr = rateEntry?.error || null

    const billed = u && Number.isFinite(u.dev_credits_spent_micros) ? fmtCents(u.dev_credits_spent_micros) : null
    const extra = accumulate(costs[sid] || null, u, rates, Date.now(), u.model) || costs[sid] || null
    const est = rates ? extra : costs[sid] || null

    useEffect(() => {
      trackCost(sid, u)
    }, [sid, sid ? costs[sid] && costs[sid].usd : 0, rates, u.total, u.output])

    if (!settings.enableSession) return null

    const cost = billed || (est ? fmtSessionUsd(est.usd) : null)
    const display = billed || (est ? '~' + fmtSessionUsd(est.usd) : '—')
    const vState = versionStatus(VERSION, meta && meta.version)
    const updateNotice = vState === 'gateway-newer'
      ? 'Usage Kit v' + meta.version + ' is available. Open Usage Kit to update.'
      : null

    return jsxs(Popover, {
      open,
      onOpenChange: setOpen,
      children: [
        jsx(PopoverTrigger, {
          asChild: true,
          children: jsxs('button', {
            className: cn(
              'inline-flex h-full items-center gap-1 px-1.5 text-[0.6875rem] tabular-nums transition-colors',
              cost
                ? 'text-(--ui-text-secondary) hover:bg-(--chrome-action-hover) hover:text-foreground'
                : 'text-(--ui-text-tertiary)'
            ),
            type: 'button',
            onMouseEnter: () => setOpen(true),
            onMouseLeave: () => setOpen(false),
            onFocus: () => setOpen(true),
            onBlur: () => setOpen(false),
            onClick: () => {
              void fetchOnce()
            },
            children: [
              settings.deerMode ? jsx(DeerGlyph, {}) : null,
              display
            ]
          })
        }),
        jsx(PopoverContent, {
          side: 'top',
          align: 'end',
          sideOffset: 6,
          className: 'pointer-events-none w-[19rem] select-none',
          children: jsx(SessionPanel, { u, est, error: ratesErr, pollError: pollErr, rates, updateNotice })
        })
      ]
    })
  }

  return {
    id: 'session-chip',
    area: STATUSBAR_AREAS.right,
    order: 20,
    render: () => jsx(SessionChip, {})
  }
}

// === src/opencode-usage.js ===

// ---- OpenCode Go usage, models table, unified settings & update nudge ------

const MODELS_TTL_MS = 6 * 3600000
const PAGE_STALE_MS = 30 * 60000
const PAGE_RECHECK_MS = 60000
const OC_TICK_MS = 1000
const CONSOLE_URL = 'https://opencode.ai/workspace'
const WINDOW_ORDER = ['rolling', 'weekly', 'monthly']

const DASH = '—'
const NOT_PUBLISHED = 'not published for this model'
const NO_REGISTRY_DATE = 'not in the model registry, so it has no published release date'
const ZDR_TEXT = { '30 days': '30 days', 'Not ZDR': 'Kept' }

function ErrorBanner({ children }) {
  return jsxs('div', {
    className: 'flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive',
    children: [
      jsx(Codicon, { name: 'error', className: 'mt-0.5 shrink-0' }),
      jsx('span', { className: 'min-w-0 whitespace-pre-wrap break-words', children })
    ]
  })
}

export function pageStale(updatedAt, now) {
  return updatedAt == null || now - updatedAt > PAGE_STALE_MS
}

const $snap = atom(null)
const $error = atom(null)
const $updatedAt = atom(null)
const $loading = atom(false)
const $now = atom(Date.now())

const $models = atom(null)
const $modelsError = atom(null)
const $modelsAt = atom(null)
const $modelsLoading = atom(false)
const $unfoldedKeys = atom({})

let refresh = async () => {}
let refreshModels = async () => {}
let refreshTimer = null

function keyId(k, position) {
  return String(k && typeof k.ordinal === 'number' ? k.ordinal : position || 1)
}

function displayName(k, position) {
  return 'Key ' + keyId(k, position)
}

function windowList(snap) {
  if (!snap || !snap.windows) return []
  return WINDOW_ORDER.map(key => snap.windows[key]).filter(Boolean)
}

export function combinedWindows(keys) {
  const out = {}
  for (const key of WINDOW_ORDER) {
    const rows = (keys || []).map(k => (k && k.windows ? k.windows[key] : null)).filter(Boolean)
    if (!rows.length) continue
    const mean = field => {
      const vals = rows.map(r => r[field]).filter(v => typeof v === 'number' && Number.isFinite(v))
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
    }
    const used = mean('used_percent')
    const resets = rows.map(r => parseMs(r.resets_at)).filter(v => v != null)
    const projected = mean('projected_percent')
    out[key] = {
      ...rows[0],
      used_percent: used,
      remaining_percent: used == null ? null : Math.max(0, 100 - used),
      elapsed_percent: mean('elapsed_percent'),
      projected_percent: projected,
      on_pace: projected == null ? null : projected <= 100,
      hits_limit_at: null,
      resets_at: resets.length ? new Date(Math.min(...resets)).toISOString() : rows[0].resets_at,
      combined_keys: rows.length
    }
  }
  return WINDOW_ORDER.map(k => out[k]).filter(Boolean)
}

export function chipSelection(keys, settings) {
  const list = Array.isArray(keys) ? keys : []
  if (!list.length) return { windows: [], marker: null }
  if (list.length === 1) return { windows: windowList({ windows: list[0].windows }), marker: null }
  const source = String(settings.chipSource)
  if (source === 'combined') return { windows: combinedWindows(list), marker: 'all' }
  let chosen = null
  if (source.startsWith('key:')) {
    const n = Number(source.slice(4))
    chosen = list.find(k => k && k.ordinal === n) || null
  }
  if (!chosen) chosen = list.find(k => k && k.active) || list[0]
  const n = typeof chosen.ordinal === 'number' ? chosen.ordinal : list.indexOf(chosen) + 1
  return { windows: windowList({ windows: chosen.windows }), marker: n + '/' + list.length }
}

function fmtCountdown(ms) {
  if (!Number.isFinite(ms)) return '—'
  const total = Math.max(0, Math.floor(ms / 1000))
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (d > 0) return d + 'd ' + h + 'h'
  if (h > 0) return h + 'h ' + m + 'm'
  if (m > 0) return m + 'm ' + s + 's'
  return s + 's'
}

function fmtResetLocal(iso, nowMs) {
  const t = parseMs(iso)
  if (t == null) return '—'
  const soon = Math.abs(t - nowMs) < 6 * 86400000
  return new Intl.DateTimeFormat(undefined, soon
    ? { weekday: 'short', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
  ).format(new Date(t))
}

function fmtStamp(iso) {
  const t = parseMs(iso)
  if (t == null) return '—'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }).format(new Date(t))
}

function fmtUtcStamp(iso) {
  const t = parseMs(iso)
  if (t == null) return '—'
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }).format(new Date(t)) + ' UTC'
}

function fmtWindowLength(seconds) {
  if (!seconds) return '—'
  if (seconds % 86400 === 0) return Math.round(seconds / 86400) + ' days'
  return Math.round(seconds / 3600) + ' hours'
}

const pctText = value => (value == null ? '—' : (Math.round(value * 10) / 10) + '%')

function toneOf(used) {
  if (used == null) return 'muted'
  if (used >= WARN_CEILING) return 'bad'
  const warnAt = Number($settings.get().warnAt)
  if (used >= (Number.isFinite(warnAt) ? warnAt : DEFAULT_SETTINGS.warnAt)) return 'warn'
  return 'good'
}

const badgeVariantOf = used => ({ good: 'success', warn: 'warn', bad: 'destructive', muted: 'outline' })[toneOf(used)]

function fmtUsd(d) {
  if (!Number.isFinite(d)) return null
  if (d === 0) return '$0'
  if (d < 0.01) return '$' + String(Number(d.toFixed(6)))
  if (d < 1) return '$' + trimMoney(d.toFixed(3))
  return '$' + d.toFixed(2)
}

function fmtCap(d) {
  if (!Number.isFinite(d)) return null
  return Number.isInteger(d) ? '$' + String(d) : '$' + d.toFixed(2)
}

function fmtInt(n) {
  if (!Number.isFinite(n)) return null
  return Math.round(n).toLocaleString('en-US')
}

function fmtAge(ms) {
  const age = Date.now() - ms
  if (age < 60000) return 'just now'
  if (age < 3600000) return Math.floor(age / 60000) + 'm'
  if (age < 86400000) return Math.floor(age / 3600000) + 'h'
  return Math.floor(age / 86400000) + 'd'
}

function ageText(verb, ms) {
  const age = fmtAge(ms)
  return age === 'just now' ? verb + ' just now' : verb + ' ' + age + ' ago'
}

function Gauge({ used, elapsed }) {
  const u = Math.max(0, Math.min(100, used == null ? 0 : used))
  const e = elapsed == null ? null : Math.max(0, Math.min(100, elapsed))
  return jsxs('div', {
    className: 'relative',
    children: [
      jsxs('div', {
        className: 'relative h-[7px] w-full overflow-hidden rounded-full bg-(--ui-bg-quaternary)',
        children: [
          e == null
            ? null
            : jsx('div', {
                className: 'absolute inset-y-0 left-0 bg-(--ui-stroke-primary)',
                style: { width: e + '%' }
              }),
          jsx('div', {
            className: 'absolute inset-y-0 left-0 rounded-full bg-(--ui-accent) transition-[width] duration-500',
            style: { width: u + '%' }
          })
        ]
      }),
      e == null
        ? null
        : jsx('div', {
            'aria-hidden': 'true',
            className: 'absolute -top-1 -bottom-1 w-px bg-(--ui-text-quaternary)',
            style: { left: 'calc(' + e + '% - 0.5px)' }
          })
    ]
  })
}

function Field({ label, value, strong }) {
  return jsxs('div', {
    className: 'flex items-baseline justify-between gap-3',
    children: [
      jsx('span', { className: 'text-(--ui-text-quaternary)', children: label }),
      jsx('span', {
        className: cn('tabular-nums', strong ? 'text-foreground' : 'text-(--ui-text-secondary)'),
        children: value
      })
    ]
  })
}

function WindowColumn({ win, now }) {
  const [open, setOpen] = useState(false)
  const used = win.used_percent
  const resetsMs = parseMs(win.resets_at)
  const tone = toneOf(used)

  const verdict = win.projected_percent == null
    ? null
    : win.on_pace
      ? { tone: 'muted', text: 'On track for ' + win.projected_percent + '% by reset' }
      : {
          tone: 'warn',
          text: 'Ahead of pace' + (win.hits_limit_at ? ', hits the cap ~' + fmtStamp(win.hits_limit_at) : '') + ' (est.)'
        }

  const dotTone = { good: 'good', warn: 'warn', bad: 'bad', muted: 'muted' }[tone]

  return jsxs('div', {
    className: 'flex flex-col gap-3',
    // Inline hairline separator: works identically in 3-column and stacked layouts
    // without relying on uncompiled Tailwind responsive classes.
    style: { borderTop: '1px solid var(--ui-stroke-tertiary)', paddingTop: '0.75rem' },
    children: [
      jsxs('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          jsxs('span', {
            className: 'flex items-center gap-1.5',
            children: [
              jsx(StatusDot, { tone: dotTone }),
              jsx('span', {
                className: 'text-[0.6875rem] font-medium tracking-wide text-(--ui-text-secondary) uppercase',
                children: win.label
              })
            ]
          }),
          jsx(Badge, {
            variant: badgeVariantOf(used),
            size: 'xs',
            children: pctText(win.remaining_percent) + ' left'
          })
        ]
      }),
      jsxs('div', {
        className: 'flex items-baseline gap-1.5',
        children: [
          jsx('span', {
            className: cn('leading-none font-semibold tabular-nums', tone === 'bad' ? 'text-(--ui-red)' : 'text-foreground'),
            style: { fontSize: '1.75rem', lineHeight: 1 },
            children: used == null ? '—' : String(used)
          }),
          jsx('span', { className: 'text-sm font-medium text-(--ui-text-secondary)', children: '%' }),
          jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: 'of the quota spent' })
        ]
      }),
      Gauge({ used, elapsed: win.elapsed_percent }),
      jsxs('div', {
        className: 'flex items-center gap-3 text-[0.625rem] text-(--ui-text-quaternary)',
        children: [
          jsxs('span', {
            className: 'flex items-center gap-1',
            children: [
              jsx('span', { className: 'inline-block h-1.5 w-3 rounded-full bg-(--ui-accent)' }),
              'quota spent'
            ]
          }),
          win.elapsed_percent == null
            ? null
            : jsxs('span', {
                className: 'flex items-center gap-1',
                children: [
                  jsx('span', { className: 'inline-block h-1.5 w-3 rounded-full bg-(--ui-stroke-primary)' }),
                  'time gone by'
                ]
              })
        ]
      }),
      jsxs('div', {
        className: 'flex flex-col gap-1 text-[0.6875rem]',
        children: [
          jsx(Field, { label: 'This window resets in', value: resetsMs == null ? '—' : fmtCountdown(resetsMs - now), strong: true }),
          jsx(Field, { label: 'Reset happens', value: fmtResetLocal(win.resets_at, now) })
        ]
      }),
      verdict
        ? jsxs('div', {
            className: cn(
              'flex items-center gap-1.5 text-[0.6875rem]',
              verdict.tone === 'warn' ? null : 'text-(--ui-text-quaternary)'
            ),
            style: verdict.tone === 'warn' ? { color: 'var(--ui-orange)' } : undefined,
            children: [
              jsx(Codicon, { name: verdict.tone === 'warn' ? 'warning' : 'check' }),
              verdict.text
            ]
          })
        : null,
      jsx('div', {
        children: jsx(Button, {
          variant: 'ghost',
          size: 'xs',
          className: 'self-start',
          onClick: () => setOpen(v => !v),
          children: jsxs('span', {
            className: 'flex items-center gap-1',
            children: [
              jsx(Codicon, { name: open ? 'chevron-down' : 'chevron-right' }),
              open ? 'Hide details' : 'Show details'
            ]
          })
        })
      }),
      open
        ? jsxs('div', {
            className: 'flex flex-col gap-1 border-t border-(--ui-stroke-tertiary) pt-2 text-[0.6875rem]',
            children: [
              jsx(Field, { label: 'Quota left', value: pctText(win.remaining_percent) }),
              jsx(Field, { label: 'Window length', value: fmtWindowLength(win.window_seconds) }),
              jsx(Field, { label: 'Window opened', value: win.window_start ? fmtStamp(win.window_start) : '—' }),
              win.elapsed_percent == null
                ? null
                : jsx(Field, { label: 'Window time gone by', value: pctText(win.elapsed_percent) }),
              jsx(Field, { label: 'Reported status', value: win.status || '—', strong: win.status !== 'ok' }),
              jsx(Field, { label: 'Reset instant', value: fmtUtcStamp(win.resets_at) })
            ]
          })
        : null
    ]
  })
}

// ---- model list controls ---------------------------------------------------

const SORT_DEFAULT = 'default'
const SORT_COST_ASC = 'cost-asc'
const SORT_COST_DESC = 'cost-desc'
const SORT_RELEASED_ASC = 'released-asc'
const SORT_RELEASED_DESC = 'released-desc'

const COST_SORT_OPTIONS = [
  { id: SORT_DEFAULT, label: 'Default' },
  { id: SORT_COST_ASC, label: 'Cheapest' },
  { id: SORT_COST_DESC, label: 'Priciest' }
]
const RELEASED_SORT_OPTIONS = [
  { id: SORT_DEFAULT, label: 'Default' },
  { id: SORT_RELEASED_DESC, label: 'Newest' },
  { id: SORT_RELEASED_ASC, label: 'Oldest' }
]

function modelRate(m) {
  if (typeof m.input === 'number') return m.input
  for (const t of m.tiers || []) {
    if (typeof t.input === 'number') return t.input
  }
  return null
}

function sortDirOf(value) {
  return value === SORT_COST_DESC || value === SORT_RELEASED_DESC ? 'desc' : 'asc'
}

function sortValueOf(m, key) {
  if (key === 'cost') return modelRate(m)
  return typeof m.released === 'string' ? m.released : null
}

function compareKey(a, b, key, dir) {
  const x = sortValueOf(a, key)
  const y = sortValueOf(b, key)
  if (x == null && y == null) return 0
  if (x == null) return 1
  if (y == null) return -1
  if (x === y) return 0
  const less = x < y
  return (dir === 'desc' ? !less : less) ? -1 : 1
}

function compareName(a, b) {
  const x = String(a && a.name != null ? a.name : '')
  const y = String(b && b.name != null ? b.name : '')
  if (x === y) return 0
  return x < y ? -1 : 1
}

export function sortModelsMulti(list, sorts) {
  const out = (list || []).slice()
  const active = (sorts || []).filter(s => s && (s.key === 'cost' || s.key === 'released'))
  if (!active.length) return out
  const primary = active[0]
  const secondary = active[1] || null
  out.sort((a, b) => {
    const byPrimary = compareKey(a, b, primary.key, primary.dir)
    if (byPrimary) return byPrimary
    if (!secondary) return 0
    const bySecondary = compareKey(a, b, secondary.key, secondary.dir)
    if (bySecondary) return bySecondary
    return compareName(a, b)
  })
  return out
}

export function sortModels(list, key, dir) {
  if (key !== 'cost' && key !== 'released') return (list || []).slice()
  return sortModelsMulti(list, [{ key, dir }])
}

export function filterModels(list, { zdrOnly = false, query = '' } = {}) {
  const needle = String(query == null ? '' : query).trim().toLowerCase()
  return (list || []).filter(m => {
    if (!m) return false
    if (zdrOnly && !(m.privacy && m.privacy.zdr === true)) return false
    if (needle && !String(m.name || '').toLowerCase().includes(needle)) return false
    return true
  })
}

export function ModelsTable({ models, error, initialControls }) {
  const payload = models && models.models ? models : null
  const seed = initialControls || {}
  const seedCost = typeof seed.costSort === 'string'
    ? seed.costSort
    : seed.sort === SORT_COST_ASC || seed.sort === SORT_COST_DESC ? seed.sort : SORT_DEFAULT
  const seedReleased = typeof seed.releasedSort === 'string'
    ? seed.releasedSort
    : seed.sort === SORT_RELEASED_ASC || seed.sort === SORT_RELEASED_DESC ? seed.sort : SORT_DEFAULT
  const [costSort, setCostSort] = useState(seedCost)
  const [releasedSort, setReleasedSort] = useState(seedReleased)
  const [leader, setLeader] = useState(seed.leader === 'released' ? 'released' : 'cost')
  const [zdrOnly, setZdrOnly] = useState(seed.zdrOnly === true)
  const [query, setQuery] = useState(typeof seed.query === 'string' ? seed.query : '')

  if (!payload) {
    return jsxs('div', {
      className: 'flex flex-col gap-2',
      children: [
        jsx('div', {
          className: 'flex items-baseline gap-2 text-[0.8125rem]',
          children: jsx('span', { className: 'font-medium text-foreground', children: 'Models on Go' })
        }),
        jsx('div', {
          className: cn('text-[0.6875rem]', 'text-(--ui-text-tertiary)'),
          children: error ? 'Could not load the model list.' : 'Loading…'
        })
      ]
    })
  }

  const list = payload.models || []
  const costActive = costSort !== SORT_DEFAULT
  const releasedActive = releasedSort !== SORT_DEFAULT
  const bothSorts = costActive && releasedActive
  const activeSorts = []
  if (bothSorts) {
    const costEntry = { key: 'cost', dir: sortDirOf(costSort) }
    const releasedEntry = { key: 'released', dir: sortDirOf(releasedSort) }
    activeSorts.push(...(leader === 'released' ? [releasedEntry, costEntry] : [costEntry, releasedEntry]))
  } else if (costActive) {
    activeSorts.push({ key: 'cost', dir: sortDirOf(costSort) })
  } else if (releasedActive) {
    activeSorts.push({ key: 'released', dir: sortDirOf(releasedSort) })
  }

  const orderLabel = leader === 'released' ? 'released, then cost' : 'cost, then released'
  const rankLabel = (base, rank) => (rank ? base + ' (' + rank + ')' : base)
  const costRank = bothSorts ? (leader === 'cost' ? '1st' : '2nd') : null
  const releasedRank = bothSorts ? (leader === 'released' ? '1st' : '2nd') : null

  const shown = filterModels(sortModelsMulti(list, activeSorts), { zdrOnly, query })
  const nothingMatches = list.length > 0 && shown.length === 0

  const hasPrice = m => m.input != null || m.output != null || m.cache_read != null || m.monthly_usd != null
  const capped = shown.filter(m => m.monthly_usd != null)
  const uncapped = shown.filter(m => m.monthly_usd == null && hasPrice(m))
  const unpriced = shown.filter(m => m.monthly_usd == null && !hasPrice(m))
  const fetchedMs = parseMs(payload.fetched_at)

  const gridTemplate = 'minmax(11rem, 1.6fr) 5.5rem 4rem 4rem 4.5rem 3.5rem 4.5rem 3.5rem'
  const tableMinWidth = '44rem'

  const notesByKey = new Map((payload.privacy_notes || []).map(n => [n.key, n]))
  const noteIndex = new Map()
  const noteLines = []
  for (const m of capped.concat(uncapped)) {
    const key = m.privacy && m.privacy.note_key
    if (!key || noteIndex.has(key)) continue
    const note = notesByKey.get(key)
    if (!note) continue
    noteIndex.set(key, noteLines.length + 1)
    noteLines.push(note)
  }

  function tierTitle(m) {
    const tiers = (m.tiers || []).filter(t => t.label)
    if (!tiers.length) return null
    return tiers.map(t => {
      const pieces = [fmtUsd(t.input) + ' in', fmtUsd(t.output) + ' out']
      if (t.cache_read != null) pieces.push(fmtUsd(t.cache_read) + ' cache')
      return t.label + ': ' + pieces.join(' / ')
    }).join('; ')
  }

  const rendered = capped.concat(uncapped)
  const legendLines = []
  if (rendered.some(m => m.price_source === 'catalog')) legendLines.push('† catalog price, not in docs')
  if (rendered.some(m => tierTitle(m))) legendLines.push('‡ tiered; hover the name for tiers')
  if (capped.some(m => m.cap_source === 'announcement')) legendLines.push('* cap announced by OpenCode on X, not in docs')

  function NameCell({ m }) {
    const catalogTitle = m.price_source === 'catalog' ? 'Priced via the live catalog; not yet listed in the docs' : null
    const tier = tierTitle(m)
    const suffixes = []
    if (m.price_source === 'catalog') suffixes.push({ char: '†', title: catalogTitle })
    if (tier) suffixes.push({ char: '‡', title: tier })
    return jsxs('div', {
      className: 'flex min-w-0 items-center gap-1.5',
      children: [
        jsx('span', {
          style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          title: m.name,
          children: m.name
        }),
        m.promo
          ? jsx(Badge, { variant: 'warn', size: 'xs', title: m.promo, children: m.promo })
          : null,
        suffixes.map((s, i) => jsx('span', {
          className: 'shrink-0 text-(--ui-text-quaternary)',
          title: s.title,
          children: s.char
        }, i))
      ]
    })
  }

  function RowCell({ children, right, title }) {
    const props = {
      className: cn('py-1 text-[0.6875rem]', right ? 'text-right tabular-nums' : 'text-(--ui-text-secondary)'),
      children
    }
    if (title) props.title = title
    return jsx('div', props)
  }

  function moneyCell(d) {
    const text = fmtUsd(d)
    return text == null ? { right: true, title: NOT_PUBLISHED, children: DASH } : { right: true, children: text }
  }

  function reqCell(d) {
    const text = fmtInt(d)
    return text == null ? { right: true, title: NOT_PUBLISHED, children: DASH } : { right: true, children: text }
  }

  function superMark(text) {
    return jsx('span', {
      style: { fontSize: '0.5rem', verticalAlign: 'super', marginLeft: '0.125rem' },
      children: text
    })
  }

  function planCapsTitle(byPlan) {
    if (!byPlan) return undefined
    const names = { go: 'Go', 'go-plus': 'Go Plus', 'go-teams': 'Go Teams' }
    const parts = Object.keys(byPlan)
      .filter(plan => byPlan[plan] != null)
      .map(plan => (names[plan] || plan) + ' ' + fmtCap(byPlan[plan]))
    return parts.length ? 'Monthly limit: ' + parts.join(' · ') : undefined
  }

  function capCell(m) {
    if (m.monthly_usd == null) {
      return { right: true, children: jsx('span', { className: 'text-(--ui-text-quaternary)', children: 'No cap' }) }
    }
    if (m.cap_source === 'announcement') {
      const source = (m.announcement && m.announcement.source) || ''
      return {
        right: true,
        title: 'Announced by OpenCode on X, not in the docs' + (source ? ': ' + source : ''),
        children: [fmtCap(m.monthly_usd), superMark('*')]
      }
    }
    return { right: true, title: planCapsTitle(m.monthly_by_plan), children: fmtCap(m.monthly_usd) }
  }

  function zdrCell(m) {
    const privacy = m.privacy
    if (!privacy) {
      return { right: true, title: 'Not listed in the docs privacy table', children: DASH }
    }
    const index = privacy.note_key ? noteIndex.get(privacy.note_key) : null
    const note = index ? notesByKey.get(privacy.note_key) : null
    const text = privacy.zdr ? 'None' : (ZDR_TEXT[privacy.retention] || privacy.retention || DASH)
    const props = { right: true, children: note ? [text, superMark(String(index))] : text }
    if (note) props.title = note.text
    else if (privacy.zdr) props.title = 'Zero data retention'
    return props
  }

  function releaseCell(m) {
    const text = fmtReleaseDate(m.released)
    return text == null ? { title: NO_REGISTRY_DATE, children: DASH } : { children: text }
  }

  function modelRow(m, index) {
    const rowStyle = {
      display: 'grid',
      columnGap: '0.5rem',
      gridTemplateColumns: gridTemplate,
      borderBottom: '1px solid var(--ui-stroke-tertiary)'
    }
    return jsxs('div', {
      style: index % 2 === 1
        ? { ...rowStyle, backgroundColor: 'var(--ui-bg-quaternary)' }
        : rowStyle,
      children: [
        jsx('div', { className: 'py-1', style: { minWidth: 0, overflow: 'hidden' }, children: jsx(NameCell, { m }) }),
        jsx(RowCell, releaseCell(m)),
        jsx(RowCell, moneyCell(m.input)),
        jsx(RowCell, moneyCell(m.output)),
        jsx(RowCell, moneyCell(m.cache_read)),
        jsx(RowCell, capCell(m)),
        jsx(RowCell, reqCell(m.req_month)),
        jsx(RowCell, zdrCell(m))
      ]
    }, m.id)
  }

  const headerClass = 'py-1 font-medium tracking-wide text-(--ui-text-quaternary) uppercase'
  const headerStyle = { display: 'grid', columnGap: '0.5rem', gridTemplateColumns: gridTemplate, borderBottom: '1px solid var(--ui-stroke-secondary)' }
  const headerCell = (text, right) => jsx('div', {
    className: headerClass,
    style: right ? { fontSize: '0.625rem', textAlign: 'right' } : { fontSize: '0.625rem' },
    children: text
  })

  return jsxs('div', {
    className: 'flex flex-col gap-3',
    children: [
      jsxs('div', {
        className: 'flex items-center justify-between gap-3',
        children: [
          jsxs('div', {
            className: 'flex items-baseline gap-2 text-[0.8125rem]',
            children: [
              jsx('span', { className: 'font-medium text-foreground', children: 'Models on Go' }),
              jsx('span', { className: 'text-(--ui-text-quaternary)', children: payload.counts ? payload.counts.served : list.length }),
              fetchedMs ? jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: ageText('updated', fetchedMs) }) : null
            ]
          }),
          jsx(Button, {
            variant: 'outline',
            size: 'xs',
            onClick: () => openExternal(payload.docs_url),
            children: 'OpenCode Go docs'
          })
        ]
      }),

      (payload.promos || []).length
        ? jsx('div', {
            className: 'flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem]',
            style: { color: 'var(--ui-orange)' },
            children: payload.promos.map(p => {
              const before = p.monthly_before_usd != null ? fmtCap(p.monthly_before_usd) : null
              const after = p.monthly_usd != null ? fmtCap(p.monthly_usd) : null
              return jsx('span', {
                className: 'cursor-pointer hover:underline',
                title: 'Promo in the OpenCode Go docs: ' + payload.docs_url,
                onClick: () => openExternal(payload.docs_url),
                children: p.name + ' — ' + p.label + (before && after ? ' (' + before + ' → ' + after + ' cap)' : '')
              }, p.model_key)
            })
          })
        : null,

      (payload.announcements || []).length
        ? jsx('div', {
            className: 'flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem]',
            style: { color: 'var(--ui-orange)' },
            children: payload.announcements.map(a => jsx('span', {
              title: a.source,
              className: 'cursor-pointer hover:underline',
              onClick: () => openExternal(a.source),
              children: a.name + ' — ' + a.note + ' (announced ' + (fmtCalendarDate(a.date) || a.date) + ')'
            }, a.model_key))
          })
        : null,

      error
        ? jsx('div', { className: 'text-[0.75rem] text-(--ui-red)', children: error })
        : null,

      list.length
        ? jsxs('div', {
            className: 'flex flex-wrap items-center gap-x-3 gap-y-1',
            children: [
              jsxs('div', {
                className: 'flex items-center gap-1.5 text-[0.6875rem] text-(--ui-text-quaternary)',
                children: [
                  jsx('span', { children: rankLabel('Sort cost', costRank) }),
                  jsx(SegmentedControl, { options: COST_SORT_OPTIONS, value: costSort, onChange: setCostSort })
                ]
              }),
              bothSorts
                ? jsx('div', {
                    className: 'flex items-center gap-1.5 text-[0.6875rem] text-(--ui-text-quaternary)',
                    children: jsx(Button, {
                      variant: 'outline',
                      size: 'xs',
                      title: 'Swap which sort leads',
                      'aria-label': 'Swap which sort leads: ' + orderLabel,
                      onClick: () => setLeader(prev => (prev === 'released' ? 'cost' : 'released')),
                      children: orderLabel
                    })
                  })
                : null,
              jsxs('div', {
                className: 'flex items-center gap-1.5 text-[0.6875rem] text-(--ui-text-quaternary)',
                children: [
                  jsx('span', { children: rankLabel('Sort released', releasedRank) }),
                  jsx(SegmentedControl, { options: RELEASED_SORT_OPTIONS, value: releasedSort, onChange: setReleasedSort })
                ]
              }),
              jsxs('div', {
                className: 'flex items-center gap-1.5 text-[0.6875rem] text-(--ui-text-quaternary)',
                children: [
                  jsx(Switch, {
                    checked: zdrOnly,
                    size: 'xs',
                    'aria-label': 'Zero data retention models only',
                    onCheckedChange: next => setZdrOnly(next === true)
                  }),
                  jsx('span', { children: 'ZDR only' })
                ]
              }),
              jsx(SearchField, {
                placeholder: 'Search models',
                'aria-label': 'Search models by name',
                value: query,
                onChange: next => setQuery(next == null ? '' : String(next))
              })
            ]
          })
        : null,

      nothingMatches
        ? jsx('div', {
            className: 'text-[0.6875rem] text-(--ui-text-quaternary)',
            children: 'No models match the current filters.'
          })
        : jsx('div', {
            className: 'overflow-x-auto',
            children: jsxs('div', {
              style: { minWidth: tableMinWidth },
              children: [
                jsxs('div', {
                  style: headerStyle,
                  children: [
                    headerCell('Model'),
                    headerCell('Released'),
                    headerCell('In', true),
                    headerCell('Out', true),
                    headerCell('Cache', true),
                    headerCell('Cap', true),
                    headerCell('≈ Req/mo', true),
                    headerCell('ZDR', true)
                  ]
                }),
                capped.map((m, i) => modelRow(m, i)),
                uncapped.length
                  ? jsx('div', {
                      className: 'border-b border-(--ui-stroke-secondary) py-1.5 text-[0.625rem] font-medium tracking-wide text-(--ui-text-quaternary) uppercase',
                      children: 'Also served by Go, no published cap'
                    })
                  : null,
                uncapped.map((m, i) => modelRow(m, capped.length + i))
              ]
            })
          }),

      unpriced.length
        ? jsx('div', {
            className: 'text-[0.6875rem] text-(--ui-text-quaternary)',
            title: unpriced.map(m => m.id).join(', '),
            children: 'Served, no published price: ' + unpriced.map(m => m.name).join(', ')
          })
        : null,

      noteLines.length
        ? jsx('div', {
            className: 'flex flex-col gap-1 text-[0.6875rem] text-(--ui-text-quaternary)',
            children: noteLines.map((n, i) => jsx('div', { children: (i + 1) + ' ' + n.label + ': ' + n.text }, n.key))
          })
        : null,

      legendLines.length
        ? jsx('div', {
            className: 'text-[0.6875rem] text-(--ui-text-quaternary)',
            children: legendLines.map((line, i) => jsx('div', { children: line }, i))
          })
        : null,

      (payload.plan && payload.plan.notes && payload.plan.notes.length)
        ? jsx('div', {
            className: 'flex flex-col gap-1 text-[0.6875rem] text-(--ui-text-quaternary)',
            children: payload.plan.notes.map((n, i) => jsxs('div', { children: [jsx('strong', { children: n.name + ':' }), ' ', n.text] }, i))
          })
        : null,

      jsxs('div', {
        className: 'flex flex-col gap-1 text-[0.625rem] text-(--ui-text-quaternary)',
        children: [
          jsx('div', {
            children: (payload.sources && payload.sources.api
              ? 'Prices, caps, ZDR: OpenCode Go list + live catalog. '
              : 'Prices and caps: OpenCode Go docs + live catalog. ')
              + (payload.counts ? payload.counts.catalog_mismatch + ' of ' + payload.counts.served + ' prices differ.' : '')
          }),
          payload.plan && (payload.plan.five_hour_share != null || payload.plan.weekly_share != null)
            ? jsx('div', {
                children: 'Window share rules: '
                  + (payload.plan.five_hour_share != null ? '5-hour = ' + Math.round(payload.plan.five_hour_share * 100) + '% of the monthly cap' : '')
                  + (payload.plan.five_hour_share != null && payload.plan.weekly_share != null ? '; ' : '')
                  + (payload.plan.weekly_share != null ? 'weekly = ' + Math.round(payload.plan.weekly_share * 100) + '%' : '')
                  + '.'
              })
            : null,
          fetchedMs ? jsx('div', { children: 'Fetched at ' + new Date(fetchedMs).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) }) : null
        ]
      })
    ]
  })
}

function KeyBlock({ k, now, settings, position }) {
  const wins = windowList({ windows: k.windows })
  const failed = k.ok === false || wins.length === 0
  const poolNote = k.pool_status && k.pool_status !== 'ok' ? String(k.pool_status) : null
  const poolTitle = poolNote ? poolNote + (k.benched_until ? ' until ' + k.benched_until : '') : null
  const raw = k.label ? String(k.label) : null
  const source = k.source ? String(k.source) : null
  const showRaw = Boolean(settings && settings.showRawNames)
  const unfolded = useValue($unfoldedKeys)
  const id = keyId(k, position)
  const foldable = Boolean(k.benched)
  const open = !foldable || unfolded[id] === true
  const used = wins.length
    ? wins.map(w => (w.used_percent == null ? '—' : String(Math.round(w.used_percent)))).join('/') + '%'
    : null

  const head = [
    foldable ? jsx(Codicon, { name: open ? 'chevron-down' : 'chevron-right' }, 'chev') : null,
    jsx(StatusDot, { tone: failed ? 'bad' : k.benched ? 'warn' : 'good' }, 'dot'),
    jsx('span', {
      className: 'text-[0.75rem] font-medium text-foreground',
      children: displayName(k, position)
    }, 'name'),
    k.active && !k.benched
      ? jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: 'in use' }, 'inuse')
      : null,
    !open && used
      ? jsx('span', {
          className: 'text-[0.6875rem] text-(--ui-text-quaternary)',
          title: 'Share of each window used: 5-hour / weekly / monthly',
          children: used
        }, 'used')
      : null,
    showRaw && raw
      ? jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: raw }, 'raw')
      : null,
    showRaw && source
      ? jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: source }, 'src')
      : null,
    poolNote
      ? jsx(Badge, { variant: 'warn', size: 'xs', title: poolTitle || undefined, children: poolNote }, 'pool')
      : null
  ]

  return jsxs('div', {
    className: 'flex flex-col gap-3',
    children: [
      foldable
        ? jsx(Button, {
            variant: 'ghost',
            size: 'xs',
            className: 'self-start',
            'aria-expanded': open,
            title: [raw, source, poolTitle, open ? 'fold this key' : 'unfold this key'].filter(Boolean).join(' · ') || undefined,
            onClick: () => $unfoldedKeys.set({ ...$unfoldedKeys.get(), [id]: !open }),
            children: jsx('span', { className: 'flex flex-wrap items-center gap-2', children: head })
          })
        : jsx('div', {
            className: 'flex flex-wrap items-center gap-2',
            title: [raw, source, poolTitle].filter(Boolean).join(' · ') || undefined,
            children: head
          }),
      open
        ? (failed
            ? jsx('div', {
                className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
                children: 'No usage data for this key.'
              })
            : jsx('div', {
                className: 'grid gap-6 sm:grid-cols-3',
                children: wins.map(win => jsx(WindowColumn, { win, now }, win.key))
              }))
        : null
    ]
  })
}

function UpdateBanner({ meta }) {
  const [copied, setCopied] = useState(false)
  const state = versionStatus(VERSION, meta && meta.version)
  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  if (state !== 'gateway-newer' && state !== 'gateway-older') return null

  if (state === 'gateway-older') {
    return jsxs('div', {
      className: 'flex flex-wrap items-center gap-2 rounded-lg border border-(--ui-stroke-tertiary) px-3 py-2 text-[0.75rem] text-(--ui-text-secondary)',
      children: [
        jsx(StatusDot, { tone: 'warn' }),
        jsxs('span', {
          children: [
            'Hermes has an older Usage Kit (v' + meta.version + '). Run: ',
            jsx('code', {
              className: 'font-mono text-[0.6875rem]',
              children: 'hermes plugins update usage-kit'
            })
          ]
        })
      ]
    })
  }

  return jsxs('div', {
    className: 'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--ui-stroke-tertiary) px-3 py-2 text-[0.75rem]',
    children: [
      jsxs('div', {
        className: 'flex flex-wrap items-center gap-2',
        children: [
          jsx(StatusDot, { tone: 'warn' }),
          jsx('span', {
            className: 'text-foreground',
            children: 'Usage Kit v' + meta.version + ' is available. This computer has v' + VERSION + '.'
          }),
          jsx('span', {
            className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
            children: 'In Capabilities, then Plugins, reinstall ' + REPO + ' with Force reinstall (replace if already installed).'
          })
        ]
      }),
      jsxs('div', {
        className: 'flex items-center gap-1.5',
        children: [
          jsx(Button, {
            variant: 'outline',
            size: 'xs',
            onClick: () => {
              void copyText(REPO).then(ok => {
                if (ok) setCopied(true)
              })
            },
            children: copied ? 'Copied' : 'Copy repo name'
          }),
          jsx(Button, {
            variant: 'secondary',
            size: 'xs',
            onClick: () => {
              haptic('tap')
              host.navigate(PLUGINS_ROUTE)
            },
            children: 'Open Plugins'
          })
        ]
      })
    ]
  })
}

function SettingsPanel({ settings, keys }) {
  const total = Array.isArray(keys) ? keys.length : 0
  const rowClass = 'flex flex-wrap items-center gap-x-3 gap-y-2'
  const labelClass = 'text-[0.6875rem] text-(--ui-text-quaternary)'
  const save = patch => applySettings({ ...settings, ...patch })

  const chipOptions = [
    { id: 'auto', label: 'Key in use' },
    { id: 'combined', label: 'Combined' }
  ]
  if (total > 1) {
    for (let n = 1; n <= total; n += 1) chipOptions.push({ id: 'key:' + n, label: 'Key ' + n })
  }

  return jsxs('div', {
    className: 'flex flex-col gap-3 pt-1',
    children: [
      jsx(Separator, {}),
      jsx('div', {
        className: 'text-[0.625rem] font-medium tracking-wide text-(--ui-text-quaternary) uppercase',
        children: 'Settings'
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx(Switch, {
            checked: settings.enableDeepseek !== false,
            size: 'xs',
            'aria-label': 'DeepSeek peak-rate status chip',
            onCheckedChange: next => save({ enableDeepseek: next === true })
          }),
          jsx('span', { className: labelClass, children: 'DeepSeek peak-rate chip' })
        ]
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx(Switch, {
            checked: settings.enableOpencode !== false,
            size: 'xs',
            'aria-label': 'OpenCode Go chip and page',
            onCheckedChange: next => save({ enableOpencode: next === true })
          }),
          jsx('span', { className: labelClass, children: 'OpenCode Go chip & page' })
        ]
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx(Switch, {
            checked: settings.enableSession !== false,
            size: 'xs',
            'aria-label': 'Session usage cost chip',
            onCheckedChange: next => save({ enableSession: next === true })
          }),
          jsx('span', { className: labelClass, children: 'Session usage chip' })
        ]
      }),

      total > 1
        ? jsxs('div', {
            className: rowClass,
            children: [
              jsx('span', { className: labelClass, children: 'Chip shows' }),
              jsx(SegmentedControl, {
                options: chipOptions,
                value: String(settings.chipSource),
                onChange: next => save({ chipSource: String(next) })
              }),
              jsx('span', { className: labelClass, children: 'Combined = the mean of every key, what the whole pool is spending' })
            ]
          })
        : null,

      jsxs('div', {
        className: rowClass,
        children: [
          jsx(Switch, {
            checked: settings.chipLabel !== false,
            size: 'xs',
            'aria-label': 'Show the key position on the chip',
            onCheckedChange: next => save({ chipLabel: next === true })
          }),
          jsx('span', {
            className: labelClass,
            children: total > 1
              ? 'Show the key position on the chip, e.g. (2/' + total + ')'
              : 'Show the key position on the chip'
          })
        ]
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx('span', { className: labelClass, children: 'Refresh every' }),
          jsx(SegmentedControl, {
            options: REFRESH_CHOICES.map(s => ({ id: String(s), label: s < 60 ? s + 's' : (s / 60) + 'm' })),
            value: String(settings.refreshSec),
            onChange: next => save({ refreshSec: Number(next) })
          })
        ]
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx('span', { className: labelClass, children: 'Dot turns amber at' }),
          jsx(SegmentedControl, {
            options: WARN_CHOICES.map(w => ({ id: String(w), label: w + '%' })),
            value: String(settings.warnAt),
            onChange: next => save({ warnAt: Number(next) })
          }),
          jsx('span', { className: labelClass, children: 'Red starts at ' + WARN_CEILING + '%.' })
        ]
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx(Switch, {
            checked: settings.showRawNames === true,
            size: 'xs',
            'aria-label': 'Show gateway credential names',
            onCheckedChange: next => save({ showRawNames: next === true })
          }),
          jsx('span', { className: labelClass, children: 'Show gateway credential names' })
        ]
      }),

      jsxs('div', {
        className: rowClass,
        children: [
          jsx(Switch, {
            checked: settings.deerMode === true,
            size: 'xs',
            'aria-label': 'Deer mode',
            onCheckedChange: next => save({ deerMode: next === true })
          }),
          jsx('span', { className: labelClass, children: 'Deer mode' })
        ]
      })
    ]
  })
}

function UsagePage() {
  const snap = useValue($snap)
  const error = useValue($error)
  const loading = useValue($loading)
  const updatedAt = useValue($updatedAt)
  const now = useValue($now)
  const models = useValue($models)
  const modelsError = useValue($modelsError)
  const settings = useValue($settings)
  const meta = useValue($meta)
  const metaError = useValue($metaError)

  useEffect(() => {
    const check = () => {
      if ($settings.get().enableOpencode !== false) {
        if (pageStale($updatedAt.get(), Date.now())) void refresh()
        if ($modelsAt.get() == null || Date.now() - $modelsAt.get() > MODELS_TTL_MS) void refreshModels()
      }
    }
    check()
    const timer = setInterval(check, PAGE_RECHECK_MS)
    return () => clearInterval(timer)
  }, [])

  const noGoKey = Boolean(meta && meta.features && meta.features.opencode_go_key_present === false)
  const windows = windowList(snap)
  const keyList = snap && Array.isArray(snap.keys) ? snap.keys : null
  const stale = updatedAt != null && Date.now() - updatedAt > 5 * POLL_MS

  let soonest = null
  let flagged = null
  for (const win of windows) {
    const at = parseMs(win.resets_at)
    if (at != null && (soonest == null || at < soonest.at)) soonest = { at, win }
    if (win.on_pace === false && (flagged == null || win.projected_percent > flagged.projected_percent)) flagged = win
  }

  const summary = windows.length
    ? [
        soonest ? 'Next reset in ' + fmtCountdown(soonest.at - now) + ' (' + soonest.win.label + ')' : null,
        flagged
          ? flagged.label + ' is ahead of pace: about ' + Math.round(flagged.projected_percent) + '% used by reset (estimate)'
          : 'Every limit is on pace.'
      ].filter(Boolean).join(' · ')
    : null
  const reload = () => {
    void fetchMeta(pluginCtx)
    void refresh()
    void refreshModels(true)
  }

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col',
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2.5 border-b border-(--ui-stroke-secondary) px-5 py-3',
        style: { paddingRight: 'max(1.25rem, calc(var(--window-controls-right, 8.625rem) + 0.5rem))' },
        children: [
          jsx(Codicon, { name: 'pulse', className: 'text-(--ui-text-tertiary)' }),
          jsx('span', { className: 'text-[0.8125rem] font-medium text-foreground', children: 'Usage Kit' }),
          jsx(StatusDot, { tone: error && !snap ? 'bad' : noGoKey ? 'muted' : stale ? 'warn' : 'good' }),
          jsx('span', {
            className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
            children: updatedAt == null
              ? 'Never'
              : (error ? 'last good read ' : 'updated ') + fmtCountdown(Date.now() - updatedAt) + ' ago'
          }),
          jsx('div', { className: 'flex-1' }),
          jsx(Button, {
            variant: 'outline',
            size: 'xs',
            onClick: () => openExternal(CONSOLE_URL),
            children: 'OpenCode console'
          }),
          jsx(Button, {
            variant: 'secondary',
            size: 'xs',
            loading: loading,
            onClick: reload,
            children: 'Refresh'
          })
        ]
      }),
      jsxs('div', {
        className: 'flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5',
        children: [
          jsx(UpdateBanner, { meta }),

          metaError ? jsx(ErrorBanner, { children: metaError }) : null,

          settings.enableOpencode === false
            ? jsx('div', {
                className: 'text-[0.75rem] text-(--ui-text-tertiary)',
                children: 'The OpenCode Go chip and page are off. Turn them on below.'
              })
            : jsxs('div', {
                className: 'flex flex-col gap-5',
                children: [
                  noGoKey
                    ? jsxs('div', {
                        className: 'flex items-center gap-2 rounded-lg border border-(--ui-stroke-tertiary) px-3 py-2 text-[0.75rem] text-(--ui-text-secondary)',
                        children: [
                          jsx(StatusDot, { tone: 'muted' }),
                          jsx('span', {
                            children: 'No OpenCode Go key found. Add your key to Hermes to see usage here and in the status bar.'
                          })
                        ]
                      })
                    : null,

                  !noGoKey && error ? jsx(ErrorBanner, { children: error }) : null,

                  !noGoKey && summary
                    ? jsx('div', { className: 'text-[0.75rem] text-(--ui-text-tertiary)', children: summary })
                    : null,

                  noGoKey
                    ? null
                    : keyList && keyList.length > 1
                      ? jsx('div', {
                          className: 'flex flex-col gap-6',
                          children: keyList.map((k, index) => jsx(KeyBlock, {
                            k,
                            now,
                            settings,
                            position: index + 1
                          }, 'k' + (k.ordinal || index)))
                        })
                      : windows.length
                        ? jsx('div', {
                            className: 'grid gap-6 sm:grid-cols-3',
                            children: windows.map(win => jsx(WindowColumn, { win, now }, win.key))
                          })
                        : error
                          ? null
                          : loading
                            ? jsx('div', {
                                className: 'text-[0.8125rem] text-(--ui-text-tertiary)',
                                children: 'Loading OpenCode Go usage…'
                              })
                            : jsx(EmptyState, {
                                title: 'No usage data yet',
                                action: jsx(Button, {
                                  variant: 'secondary',
                                  size: 'xs',
                                  onClick: reload,
                                  children: 'Refresh'
                                })
                              }),

                  noGoKey ? null : jsx(ModelsTable, { models, error: modelsError })
                ]
              }),

          jsx(SettingsPanel, { settings, keys: keyList }),

          jsxs('div', {
            className: 'mt-auto flex flex-col gap-3 pt-1',
            children: [
              jsx(Separator, {}),
              jsx('div', {
                className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
                children: 'Usage Kit v' + VERSION + '. Limits come from OpenCode. Percentages are rounded to whole numbers. Spend and Zen balance need you to be logged in to the OpenCode console, not just an API key.'
              })
            ]
          })
        ]
      })
    ]
  })
}

function UsageChip() {
  const settings = useValue($settings)
  const meta = useValue($meta)
  const snap = useValue($snap)
  const error = useValue($error)
  const loading = useValue($loading)
  const now = useValue($now)

  if (!settings.enableOpencode) return null
  if (meta && meta.features && meta.features.opencode_go_key_present === false) return null

  const keys = snap && Array.isArray(snap.keys) ? snap.keys : null
  const picked = chipSelection(keys, settings)
  const windows = picked.windows.length ? picked.windows : windowList(snap)

  const worst = windows.reduce((acc, w) => Math.max(acc, w.used_percent || 0), 0)
  const pctOf = w => (w.used_percent == null ? DASH : Math.round(w.used_percent) + '%')
  const text = windows.length
    ? windows.map(w => (w.used_percent == null ? DASH : Math.round(w.used_percent))).join('/') + '%'
    : loading
      ? 'Loading…'
      : DASH
  const marker = settings.chipLabel && picked.marker ? '(' + picked.marker + ')' : null

  const tipLines = []
  if (keys && keys.length > 1) {
    if (picked.marker === 'all') {
      tipLines.push('Combined average of all keys: ' + (windows.length
        ? windows.map(w => pctOf(w)).join('/')
        : DASH))
    }
    for (const [i, k] of keys.entries()) {
      const ks = windowList({ windows: k.windows })
      const used = ks.length ? 'Used: ' + ks.map(w => w.label + ' ' + pctOf(w)).join(', ') : 'No usage data.'
      const shown = picked.marker && picked.marker !== 'all' && String(picked.marker).split('/')[0] === String(k.ordinal)
      const standing = k.active ? 'in use' : k.benched ? 'benched' : 'standby'
      const raw = settings.showRawNames && k.label ? ' [' + k.label + ']' : ''
      tipLines.push(displayName(k, i + 1) + ': ' + standing + raw + '. ' + used + (shown ? ' (shown on chip)' : ''))
    }
  } else if (windows.length) {
    for (const w of windows) {
      const at = parseMs(w.resets_at)
      tipLines.push(w.label + ' ' + pctOf(w) + ', resets in ' + (at == null ? DASH : fmtCountdown(at - now)))
    }
  } else {
    tipLines.push(error ? 'OpenCode Go usage could not load.' : 'OpenCode Go usage')
  }
  const vState = versionStatus(VERSION, meta && meta.version)
  if (vState === 'gateway-newer') {
    tipLines.push('Update available: v' + meta.version)
  } else if (vState === 'gateway-older') {
    tipLines.push('Hermes has an older Usage Kit (v' + meta.version + ')')
  }
  tipLines.push('Click to open Usage Kit.')
  const tip = tipLines.join('\n')
  const spoken = windows.length
    ? 'OpenCode Go usage: ' + windows.map(w => w.label + ' ' + pctOf(w) + ' used').join(', ') + '. Opens the Usage Kit page.'
    : 'OpenCode Go usage. Opens the Usage Kit page.'

  const chip = jsxs('button', {
    className: cn(
      'inline-flex h-full items-center gap-1.5 px-1.5 text-[0.6875rem] tabular-nums transition-colors',
      error && !windows.length
        ? 'text-(--ui-text-tertiary)'
        : 'text-(--ui-text-secondary) hover:bg-(--chrome-action-hover) hover:text-foreground'
    ),
    type: 'button',
    'aria-label': spoken,
    onClick: () => {
      haptic('tap')
      host.navigate(ROUTE)
    },
    children: [
      jsx(StatusDot, { tone: windows.length ? toneOf(worst) : 'muted' }),
      settings.deerMode ? jsx(DeerGlyph, {}) : null,
      jsx('span', { children: 'Go' }),
      marker
        ? jsx('span', { className: 'text-(--ui-text-tertiary)', children: marker })
        : null,
      jsx('span', { className: 'text-(--ui-text-tertiary)', children: text })
    ]
  })

  return jsx(Tip, { label: tip, children: chip })
}

function registerOpencodeUsage(ctx) {
  function armRefreshTimer() {
    if (refreshTimer) clearInterval(refreshTimer)
    const secs = Number($settings.get().refreshSec)
    refreshTimer = setInterval(() => {
      if ($settings.get().enableOpencode !== false) void refresh()
    }, (Number.isFinite(secs) && secs >= 10 ? secs : DEFAULT_SETTINGS.refreshSec) * 1000)
  }

  applySettings = next => {
    const clean = sanitizeSettings(next)
    $settings.set(clean)
    if (ctx.storage && typeof ctx.storage.set === 'function') ctx.storage.set(SETTINGS_KEY, clean)
    syncDeerMode(ctx, clean.deerMode)
    armRefreshTimer()
  }

  const storedModels = ctx.storage && typeof ctx.storage.get === 'function' ? ctx.storage.get('models_v3', null) : null
  if (storedModels && typeof storedModels === 'object' && storedModels.models) {
    $models.set(storedModels)
    $modelsAt.set(parseMs(storedModels.fetched_at))
  }

  let usageGeneration = 0
  let modelsGeneration = 0

  refresh = async () => {
    const generation = ++usageGeneration
    $loading.set(true)
    try {
      const snap = await restGet(ctx, '/opencode/usage', { timeoutMs: 30000 })
      if (generation !== usageGeneration) return
      if (snap.ok === false) {
        console.error('[usage-kit] usage request failed: ' + String(snap.error || 'no data'))
        $error.set('Usage could not load.')
        return
      }
      $snap.set(snap)
      $updatedAt.set(Date.now())
      $error.set(null)
    } catch (e) {
      if (generation === usageGeneration) {
        console.error('[usage-kit] usage request failed: ' + errorText(e))
        $error.set('Could not load OpenCode Go usage.')
      }
    } finally {
      if (generation === usageGeneration) $loading.set(false)
    }
  }

  refreshModels = async force => {
    if (!force && $modelsAt.get() && Date.now() - $modelsAt.get() < MODELS_TTL_MS) return
    const generation = ++modelsGeneration
    $modelsLoading.set(true)
    try {
      const payload = await restGet(ctx, '/opencode/models', { timeoutMs: 45000 })
      if (generation !== modelsGeneration) return
      if (payload.ok === false) {
        console.error('[usage-kit] models request failed: ' + String(payload.error || 'no data'))
        $modelsError.set('The model list could not load.')
        return
      }
      $models.set(payload)
      $modelsAt.set(Date.now())
      $modelsError.set(null)
      if (ctx.storage && typeof ctx.storage.set === 'function') {
        ctx.storage.set('models_v3', payload)
      }
    } catch (e) {
      if (generation === modelsGeneration) {
        console.error('[usage-kit] models request failed: ' + errorText(e))
        $modelsError.set('Could not load the model list.')
      }
    } finally {
      if (generation === modelsGeneration) $modelsLoading.set(false)
    }
  }

  void refresh()
  const tickTimer = setInterval(() => $now.set(Date.now()), OC_TICK_MS)
  armRefreshTimer()

  const dispose = () => {
    if (refreshTimer) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    clearInterval(tickTimer)
  }
  if (typeof ctx.onDispose === 'function') ctx.onDispose(dispose)

  return [
    {
      id: 'page',
      area: ROUTES_AREA,
      data: { path: ROUTE },
      render: () => jsx(UsagePage, {})
    },
    {
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      order: 55,
      data: { codicon: 'pulse', label: 'Usage Kit', path: ROUTE }
    },
    {
      id: 'opencode-chip',
      area: STATUSBAR_AREAS.right,
      order: 10,
      render: () => jsx(UsageChip, {})
    },
    {
      id: 'open',
      area: PALETTE_AREA,
      data: {
        id: 'usageKit.open',
        label: 'Usage Kit: Open usage & settings',
        keywords: [
          'usage', 'kit', 'opencode', 'go', 'deepseek', 'session', 'quota', 'limits', 'settings',
          'DeepSeek Rate', 'deepseek-rate', 'OpenCode Go Usage', 'opencode-usage', 'Session Usage', 'session-usage'
        ],
        run: () => host.navigate(ROUTE)
      }
    },
    {
      id: 'refresh',
      area: PALETTE_AREA,
      data: {
        id: 'usageKit.refresh',
        label: 'Usage Kit: Refresh OpenCode Go usage now',
        keywords: [
          'usage', 'kit', 'opencode', 'go', 'refresh', 'quota',
          'OpenCode Go Usage', 'opencode-usage', 'DeepSeek Rate', 'deepseek-rate', 'Session Usage', 'session-usage'
        ],
        run: () => {
          void fetchMeta(ctx)
          void refresh()
          void refreshModels(true)
        }
      }
    },
    {
      id: 'deer-mode',
      area: PALETTE_AREA,
      data: {
        id: 'usageKit.deerMode',
        label: 'Deer mode',
        keywords: ['deer', 'deer mode', 'subagent', 'subagents', 'usage', 'kit'],
        run: () => applySettings({ ...$settings.get(), deerMode: !$settings.get().deerMode })
      }
    }
  ]
}

// === src/index.js ===

// ---- plugin entrypoint -----------------------------------------------------

export { VERSION }

export default {
  id: ID,
  name: 'Usage Kit',
  description: 'Usage Kit (DeepSeek Rate / deepseek-rate, OpenCode Go Usage / opencode-usage, Session Usage / session-usage): DeepSeek peak-rate chip, OpenCode Go usage page and chip, and session cost chip.',
  SessionPanel,
  register(ctx) {
    pluginCtx = ctx
    migrateLegacyStorage(ctx)
    const storedSettings = ctx.storage && typeof ctx.storage.get === 'function'
      ? ctx.storage.get(SETTINGS_KEY, null)
      : null
    $settings.set(sanitizeSettings(storedSettings))
    syncDeerMode(ctx, $settings.get().deerMode)
    if (typeof ctx.onDispose === 'function') {
      ctx.onDispose(() => syncDeerMode(ctx, false))
    }

    void fetchMeta(ctx)
    const contributions = [
      registerDeepseekRate(ctx),
      registerSessionUsage(ctx),
      ...registerOpencodeUsage(ctx)
    ]
    ctx.registerMany(contributions)
    console.error('[plugins] usage-kit loaded v' + VERSION)
  }
}
