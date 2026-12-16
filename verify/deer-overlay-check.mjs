// deer-overlay-check.mjs — verify every DEER_KEYS path exists in the English catalog.
// Usage: node verify/deer-overlay-check.mjs [path/to/i18n/en.ts]
// Node >=22 strips TS types natively; the catalog copy below only needs the
// '@/...' alias import stubbed and '.ts' appended to extensionless relatives.

import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DEER_OVERLAY, DEER_KEYS } from '../src/deer-overlay.js'

const defaultEn = process.env.DESKTOP_SRC
  ? join(process.env.DESKTOP_SRC, 'i18n', 'en.ts')
  : join(process.env.HOME || process.env.USERPROFILE || '', '.hermes', 'hermes-agent', 'apps', 'desktop', 'src', 'i18n', 'en.ts')
const enPath = resolve(process.argv[2] || defaultEn)
const srcDir = dirname(enPath)
const tmp = mkdtempSync(join(tmpdir(), 'deer-overlay-check-'))

try {
  // 1. Copy the catalog's .ts sources into a scratch dir and make them Node-importable.
  for (const f of readdirSync(srcDir)) {
    if (!f.endsWith('.ts')) continue
    let s = readFileSync(join(srcDir, f), 'utf8')
    // Stub non-relative ('@/...') imports as empty objects.
    s = s.replace(/import\s*\{([^}]*)\}\s*from\s*'@\/[^']+'/g, (_m, names) =>
      names.split(',').map(n => `const ${n.trim()} = {}`).join('; '))
    // ESM needs explicit extensions on relative imports.
    s = s.replace(/from\s*'(\.{1,2}\/[^']+)'/g, (m, p) =>
      p.endsWith('.ts') || p.endsWith('.js') ? m : `from '${p}.ts'`)
    writeFileSync(join(tmp, f), s)
  }
  const { en } = await import(pathToFileURL(join(tmp, 'en.ts')).href)

  // 2. Flatten the English catalog into dotted paths.
  const flat = new Map()
  const walk = (o, prefix) => {
    if (typeof o === 'function' || typeof o === 'string') {
      if (/sub-?agent/i.test(typeof o === 'function' ? o.toString() : o)) flat.set(prefix.join('.'), o)
      return
    }
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) walk(v, [...prefix, k])
    }
  }
  walk(en, [])

  // 3. Assert every DEER_KEYS path exists in English with the same value kind,
  //    and that no deer value still contains the old word.
  const get = (o, path) => path.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), o)
  const errors = []
  let checked = 0
  for (const key of DEER_KEYS) {
    const original = get(en, key)
    const deer = get(DEER_OVERLAY, key)
    if (original === undefined) { errors.push(`MISSING in en.ts: ${key}`); continue }
    if (deer === undefined) { errors.push(`MISSING in DEER_OVERLAY: ${key}`); continue }
    if (typeof original !== typeof deer) errors.push(`TYPE MISMATCH ${key}: en=${typeof original} overlay=${typeof deer}`)
    if (/sub-?agent/i.test(typeof deer === 'function' ? deer.toString() : String(deer))) errors.push(`OLD WORD REMAINS: ${key}`)
    checked++
  }

  // 4. Catch any subagent-bearing English leaf the overlay forgot.
  for (const key of flat.keys()) {
    if (!DEER_KEYS.includes(key)) errors.push(`NOT OVERRIDDEN: ${key}`)
  }

  console.log(`en.ts: ${enPath}`)
  console.log(`English subagent-bearing leaves found: ${flat.size}`)
  console.log(`DEER_KEYS declared: ${DEER_KEYS.length}`)
  console.log(`Paths checked against en.ts: ${checked}`)
  if (errors.length) {
    console.log('FAILURES:\n  ' + errors.join('\n  '))
    process.exitCode = 1
  } else {
    console.log('OK: all DEER_KEYS exist in English with matching kinds; no old word remains; no leaves missed.')
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
