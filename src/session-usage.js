import { atom, cn, host, Popover, PopoverContent, PopoverTrigger, STATUSBAR_AREAS, useValue } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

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
        className: 'text-[0.6875rem] text-(--ui-text-secondary)',
        children: peak ? 'Peak prices per 1 million tokens (2x)' : 'Prices per 1 million tokens'
      }),
      jsx('div', {
        className: 'flex items-baseline justify-between gap-2 text-[0.6875rem] tabular-nums',
        children: cells.map(cell => jsxs('span', {
          className: 'flex items-baseline gap-1',
          children: [
            jsx('span', { className: 'text-(--ui-text-secondary)', children: cell[0] }),
            jsx('span', { className: 'text-foreground', children: fmtRateAmount(cell[1]) })
          ]
        }, cell[0]))
      })
    ]
  })
}

function costNote(key, text) {
  return jsx('div', { className: 'pt-0.5 text-[0.6875rem] text-(--ui-text-secondary)', children: text }, key)
}

export function SessionPanel({ u, est, error, pollError, rates, updateNotice, deerMode }) {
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
              className: 'truncate text-[0.6875rem] text-(--ui-text-secondary)',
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
        className: 'text-[0.6875rem] text-(--ui-text-secondary)',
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
  if (u && Number.isFinite(u.active_subagents)) kids.push(jsx(SessionRow, { label: deerMode ? 'Active deers' : 'Active subagents', value: String(u.active_subagents) }, 'subs'))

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
                : 'text-(--ui-text-secondary)'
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
          children: jsx(SessionPanel, { u, est, error: ratesErr, pollError: pollErr, rates, updateNotice, deerMode: settings.deerMode === true })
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
