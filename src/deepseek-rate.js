import { atom, Badge, host, STATUSBAR_AREAS, Tip, useValue } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

// ---- DeepSeek peak / off-peak chip -----------------------------------------

const DS_TICK_MS = 20000
const DS_FOCUS_POLL_MS = 10000

// Badge variants this app build defines: default, muted, success, warn,
// destructive, outline, solid. "none" is deliberately NOT one of them, so the
// pill renders with base classes only (unfilled, uncolored) whenever a
// non-DeepSeek model is active.
const NEUTRAL_VARIANT = 'none'

function localHourLabel(ms) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }).format(new Date(ms))
}

function localPeakText(atMs) {
  const d = new Date(atMs)
  const midnightUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return PEAK_BLOCKS.map(
    b => localHourLabel(midnightUtc + b[0] * 3600000) + '-' + localHourLabel(midnightUtc + b[1] * 3600000)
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

  const when = fmtWhen(rate.nextChangeAt, rate.at)
  const localPeak = localPeakText(rate.at)
  let label = rate.weekend
    ? 'DeepSeek is off-peak all weekend: half rate on OpenCode Go. Peak (2x) returns ' + when + '.'
    : rate.peak
      ? 'DeepSeek is at peak right now: 2x the off-peak rate on OpenCode Go. Half rate returns ' +
        when +
        '. Peak is ' + localPeak + ' your time.'
      : 'DeepSeek is off-peak right now: half rate on OpenCode Go. Peak (2x) starts ' +
        when +
        '. Peak is ' + localPeak + ' your time.'

  const vState = versionStatus(VERSION, meta && meta.version)
  if (vState === 'gateway-newer') {
    label += ' · Update available (v' + meta.version + ')'
  }

  return jsx(Tip, {
    label,
    children: jsxs('span', {
      className: 'inline-flex h-full cursor-default items-center gap-1.5 px-1.5 text-[0.6875rem]',
      children: [
        settings.deerMode ? jsx(DeerGlyph, {}) : null,
        jsx('span', { className: 'text-(--ui-text-quaternary)', children: 'DeepSeek' }),
        jsx(Badge, {
          variant: deepseekActive ? (rate.peak ? 'warn' : 'success') : NEUTRAL_VARIANT,
          size: 'xs',
          children: rate.peak ? 'Peak 2\u00d7' : 'Off-peak'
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
