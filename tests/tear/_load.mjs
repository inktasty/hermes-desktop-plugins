// Loads the REAL plugin source directly from src/*.js (no shadow model) and
// appends `export { ... }` for internal pure functions so Tear property tests
// exercise the exact production function bodies.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { register } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

register('./resolve.mjs', import.meta.url)

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC_DIR = path.resolve(HERE, '../../src')
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-kit-tear-'))
process.on('exit', () => fs.rmSync(TMP_DIR, { recursive: true, force: true }))

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]\s*;?\s*$/gm
let counter = 0

export async function loadSrc(files, internalNames = []) {
  const importsBySpec = new Map()
  const bodies = []
  for (const file of files) {
    let text = fs.readFileSync(path.join(SRC_DIR, file), 'utf8')
    text = text.replace(IMPORT_RE, (_whole, names, spec) => {
      let set = importsBySpec.get(spec)
      if (!set) {
        set = new Set()
        importsBySpec.set(spec, set)
      }
      for (const token of names.split(',')) {
        const clean = token.trim()
        if (clean) set.add(clean)
      }
      return ''
    })
    bodies.push(text)
  }
  const importBlock = [...importsBySpec.entries()]
    .map(([spec, set]) => `import { ${[...set].sort().join(', ')} } from '${spec}'`)
    .join('\n')
  const names = [...new Set(internalNames)]
  const extra = names.length ? `\nexport { ${names.join(', ')} };\n` : '\n'
  const out = path.join(TMP_DIR, `loaded.${counter++}.mjs`)
  fs.writeFileSync(out, importBlock + '\n' + bodies.join('\n') + extra, 'utf8')
  return import(pathToFileURL(out).href)
}

// Fixed epoch: Monday 2026-01-05T00:00:00Z. A generated minute index 0..10079
// therefore spans exactly one Mon..Sun week in UTC.
export const WEEK_BASE_MS = Date.UTC(2026, 0, 5, 0, 0, 0)
export const MIN_PER_WEEK = 7 * 24 * 60

export function msAtMinute(minute) {
  return WEEK_BASE_MS + minute * 60000
}
