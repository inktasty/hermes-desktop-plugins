// Target 3: number formatting helpers from src/session-usage.js and src/opencode-usage.js.
import assert from 'node:assert/strict'
import { gen, property } from '@anomaly/tear/pbt'
import { propTest } from '@anomaly/tear/pbt/node'
import { loadSrc } from './_load.mjs'

const m = await loadSrc(['deer-overlay.js', 'shared.js', 'session-usage.js', 'opencode-usage.js'], [
  'fmtTokens', 'fmtCents', 'fmtSessionUsd', 'pctText', 'fmtInt'
])

const noBad = s => !/NaN|Infinity|-/.test(s)

const tokenN = gen.oneOf(
  gen.constantFrom(0, 1, 999, 1000, 1001, 99999, 100000, 100001,
    999999, 1000000, 1000001, 9999999, 10000000),
  gen.int({ min: 0, max: 20000000 })
)

propTest(
  'token counts abbreviate above 1000, stay exact below, and never print a bad number',
  property(tokenN, (n, cx) => {
    const s = m.fmtTokens(n)
    assert.ok(typeof s === 'string' && s.length > 0, 'tokens-nonempty')
    assert.ok(noBad(s), 'tokens-no-bad-number')
    if (n < 1000) {
      assert.equal(s, String(n), 'tokens-exact-below-1000')
    } else {
      assert.ok(/[KM]$/.test(s), 'tokens-abbreviated-at-or-above-1000')
      const unit = s.endsWith('M') ? 1e6 : 1e3
      assert.ok(Math.abs(parseFloat(s) * unit - n) <= unit, 'tokens-roundtrip-within-unit')
    }
    cx.collect(n < 1000 ? 'raw' : n < 1000000 ? 'K' : 'M')
  })
)

propTest(
  'money formatters round-trip in range and never print NaN/Infinity/negative zero',
  property(gen.int({ min: 0, max: 1000000 }), cents => {
    const d = cents / 100
    const s = m.fmtSessionUsd(d)
    assert.ok(typeof s === 'string' && s.startsWith('$'), 'usd-has-dollar-sign')
    assert.ok(noBad(s), 'usd-no-bad-number')
    const tol = d < 0.01 ? 0.0001 : d < 1 ? 0.001 : 0.01
    assert.ok(Math.abs(parseFloat(s.slice(1)) - d) <= tol, 'usd-roundtrip')
  })
)

propTest(
  'micro-dollar formatter never prints NaN/Infinity/negative zero',
  property(gen.int({ min: 0, max: 10000000 }), micros => {
    const s = m.fmtCents(micros)
    assert.ok(s.startsWith('$'), 'cents-has-dollar-sign')
    assert.ok(noBad(s), 'cents-no-bad-number')
    const d = micros / 1000000
    const tol = d < 0.01 ? 0.0001 : d < 1 ? 0.001 : 0.01
    assert.ok(Math.abs(parseFloat(s.slice(1)) - d) <= tol, 'cents-roundtrip')
  })
)

propTest(
  'percent formatting rounds to one decimal and never prints a bad number',
  property(gen.int({ min: 0, max: 1000 }), k => {
    const value = k / 100
    const s = m.pctText(value)
    assert.ok(s.endsWith('%'), 'pct-has-percent-sign')
    assert.ok(noBad(s), 'pct-no-bad-number')
    assert.ok(Math.abs(parseFloat(s) - value) <= 0.051, 'pct-roundtrip')
  })
)

propTest(
  'integer formatting round-trips and out-of-range values yield null',
  property(gen.int({ min: 0, max: 10000000 }), gen.int({ min: 0, max: 3 }), (n, special) => {
    const s = m.fmtInt(n)
    assert.ok(noBad(s), 'int-no-bad-number')
    assert.equal(Number(s.replace(/,/g, '')), n, 'int-roundtrip')
    const bad = [NaN, Infinity, -Infinity, null][special]
    assert.equal(m.fmtInt(bad), null, 'int-out-of-range-null')
    assert.equal(m.fmtSessionUsd(bad), null, 'usd-out-of-range-null')
    assert.equal(m.fmtTokens(bad), null, 'tokens-out-of-range-null')
  })
)
