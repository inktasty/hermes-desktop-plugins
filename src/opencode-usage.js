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
