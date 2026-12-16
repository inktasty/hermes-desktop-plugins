// Target 2: session-usage delta pricing (pure functions in src/shared.js + src/session-usage.js).
import assert from 'node:assert/strict'
import { gen, property } from '@anomaly/tear/pbt'
import { propTest } from '@anomaly/tear/pbt/node'
import { loadSrc, msAtMinute } from './_load.mjs'

const m = await loadSrc(['deer-overlay.js', 'shared.js', 'session-usage.js'], [
  'isPeak', 'isDeepSeekModel', 'peakApplies', 'rateCard',
  'tokensOf', 'costOf', 'PEAK_BLOCKS', 'PEAK_MULTIPLIER', 'PEAK_PROVIDERS'
])
const { accumulate } = m

const DS = 'deepseek/deepseek-v4-flash'
const PEAK_MS = msAtMinute(2 * 60)    // Mon 02:00 UTC
const OFFPEAK_MS = msAtMinute(5 * 60) // Mon 05:00 UTC (between blocks)
const NON_DS = ['gpt-4o', 'claude-sonnet-4', 'qwen3-235b', 'gemini-2.5-pro', 'llama-4']

function close(a, b) {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
}

const sample = gen.record({
  pd: gen.int({ min: 0, max: 5000 }),
  od: gen.int({ min: 0, max: 5000 }),
  min: gen.int({ min: 0, max: 7 * 24 * 60 - 1 })
})
const samples = gen.array(sample, { minLength: 2, maxLength: 6 })
const pct = gen.int({ min: 0, max: 100 })
const rate = gen.int({ min: 1, max: 500 })

function ratesFor(model, ri, ro, rc) {
  return { input: ri, output: ro, cache_read: rc, model, provider: 'opencode-go' }
}
function peakNow(rates, model, t) {
  return m.peakApplies(rates.model, rates.provider) && m.isDeepSeekModel(model) && m.isPeak(t)
}

propTest(
  'delta prices at each sample card sum to the accumulated total',
  property(samples, pct, rate, rate, rate, (raw, p, ri, ro, rc, cx) => {
    const rows = [...raw].sort((a, b) => a.min - b.min)
    const rates = ratesFor(DS, ri, ro, rc)
    let prompt = 0, output = 0, acc = null, expected = 0, crossings = 0
    for (const r of rows) {
      const t = msAtMinute(r.min)
      prompt += r.pd
      output += r.od
      acc = accumulate(acc, { prompt, output, cache_hit_pct: p }, rates, t, DS)
      assert.ok(acc, 'accumulate-returns-state')
      const ref = accumulate(null, { prompt: r.pd, output: r.od, cache_hit_pct: p }, rates, OFFPEAK_MS, DS)
      const inPeak = peakNow(rates, DS, t)
      if (inPeak) crossings += 1
      expected += ref.usd * (inPeak ? m.PEAK_MULTIPLIER : 1)
    }
    cx.collect(crossings > 0 ? 'crossed-peak' : 'all-off-peak')
    assert.ok(close(acc.usd, expected), 'delta-sum-equals-total')
  })
)

propTest(
  'accumulated total is monotonic across growing token samples',
  property(samples, pct, rate, rate, rate, (raw, p, ri, ro, rc) => {
    const rows = [...raw].sort((a, b) => a.min - b.min)
    const rates = ratesFor(DS, ri, ro, rc)
    let prompt = 0, output = 0, acc = null, prev = -Infinity
    for (const r of rows) {
      prompt += r.pd
      output += r.od
      acc = accumulate(acc, { prompt, output, cache_hit_pct: p }, rates, msAtMinute(r.min), DS)
      assert.ok(close(acc.usd, Math.max(prev, acc.usd)), 'total-monotonic')
      prev = acc.usd
    }
  })
)

propTest(
  'same-card split equals one-shot accumulation',
  property(gen.int({ min: 0, max: 5000 }), gen.int({ min: 0, max: 5000 }),
    gen.int({ min: 0, max: 5000 }), gen.int({ min: 0, max: 5000 }),
    pct, rate, rate, rate,
    (p0, p1, o0, o1, p, ri, ro, rc) => {
      const rates = ratesFor(DS, ri, ro, rc)
      const one = accumulate(null, { prompt: p0 + p1, output: o0 + o1, cache_hit_pct: p }, rates, OFFPEAK_MS, DS)
      const first = accumulate(null, { prompt: p0, output: o0, cache_hit_pct: p }, rates, OFFPEAK_MS, DS)
      const split = accumulate(first, { prompt: p0 + p1, output: o0 + o1, cache_hit_pct: p }, rates, OFFPEAK_MS, DS)
      assert.ok(close(one.usd, split.usd), 'split-equals-one-shot')
    })
)

propTest(
  'DeepSeek multiplier never applies to a non-deepseek model id',
  property(gen.int({ min: 0, max: NON_DS.length - 1 }),
    gen.int({ min: 0, max: 5000 }), gen.int({ min: 0, max: 5000 }),
    pct, rate, rate, rate,
    (idx, pd, od, p, ri, ro, rc) => {
      const id = NON_DS[idx]
      const rates = ratesFor(id, ri, ro, rc)
      const u = { prompt: pd, output: od, cache_hit_pct: p }
      assert.equal(m.isDeepSeekModel(id), false, 'id-not-deepseek')
      assert.equal(m.peakApplies(id, 'opencode-go'), false, 'peak-not-applicable')
      const atPeak = accumulate(null, u, rates, PEAK_MS, id)
      const atOff = accumulate(null, u, rates, OFFPEAK_MS, id)
      assert.equal(atPeak.peak, false, 'non-deepseek-never-peak')
      assert.ok(close(atPeak.usd, atOff.usd), 'non-deepseek-no-2x')
    })
)
