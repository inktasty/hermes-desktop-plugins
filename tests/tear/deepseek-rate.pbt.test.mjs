// Target 1: DeepSeek peak-window math (pure functions in src/shared.js + src/deepseek-rate.js).
import assert from 'node:assert/strict'
import { gen, property } from '@anomaly/tear/pbt'
import { propTest } from '@anomaly/tear/pbt/node'
import { loadSrc, msAtMinute, MIN_PER_WEEK } from './_load.mjs'

const m = await loadSrc(['deer-overlay.js', 'shared.js', 'deepseek-rate.js'], [
  'isPeak', 'isWeekend', 'nextChangeAt', 'rateSnapshot', 'PEAK_BLOCKS', 'MAX_SCAN_HOURS'
])

// Spec oracle, written from the documented rule (not imported from the source):
// peak = 01:00-04:00 and 06:00-10:00 UTC, Monday-Friday; start incl / end excl.
const SPEC_BLOCKS = [[1, 4], [6, 10]]
function specPeak(ms) {
  const d = new Date(ms)
  const day = d.getUTCDay()
  return day >= 1 && day <= 5 && SPEC_BLOCKS.some(([a, b]) => d.getUTCHours() >= a && d.getUTCHours() < b)
}
function specWeekend(ms) {
  const day = new Date(ms).getUTCDay()
  return day === 0 || day === 6
}

const minute = gen.int({ min: 0, max: MIN_PER_WEEK - 1 })
const subMinute = gen.int({ min: 0, max: 59999 })

propTest(
  'tier matches documented rule',
  property(minute, subMinute, (min, sub, cx) => {
    const ms = msAtMinute(min) + sub
    const wantPeak = specPeak(ms)
    cx.collect(wantPeak ? 'peak' : 'off-peak')
    assert.equal(m.isPeak(ms), wantPeak, 'tier-matches-rule')
    assert.equal(m.isWeekend(ms), specWeekend(ms), 'weekend-matches-rule')
    const s = m.rateSnapshot(ms)
    assert.equal(s.peak, wantPeak, 'snapshot-peak-agrees')
    assert.equal(s.weekend, specWeekend(ms), 'snapshot-weekend-agrees')
    assert.equal(s.at, ms, 'snapshot-at-agrees')
  })
)

propTest(
  'weekend is never peak',
  property(minute, subMinute, (min, sub) => {
    const ms = msAtMinute(min) + sub
    if (m.isWeekend(ms)) assert.equal(m.isPeak(ms), false, 'weekend-never-peak')
  })
)

propTest(
  'next transition is after now, flips the tier, and nothing flips before it',
  property(minute, subMinute, (min, sub, cx) => {
    const ms = msAtMinute(min) + sub
    const t = m.nextChangeAt(ms)
    assert.ok(t !== null, 'transition-exists')
    assert.ok(t > ms, 'transition-strictly-after-now')
    assert.equal((t - Date.UTC(1970, 0, 1)) % 3600000, 0, 'transition-on-utc-hour-boundary')
    const before = m.isPeak(ms)
    assert.notEqual(m.isPeak(t), before, 'tier-flips-at-transition')
    for (let s = ms + 60000; s < t; s += 60000) {
      assert.equal(m.isPeak(s), before, 'no-flip-before-transition')
    }
    cx.collect(before ? 'was-peak' : 'was-off-peak')
  })
)
