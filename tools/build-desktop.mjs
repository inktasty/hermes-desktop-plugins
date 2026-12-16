#!/usr/bin/env node
/**
 * Concatenate src/*.js into the single generated desktop/plugin.js file.
 *
 * Usage:
 *   node tools/build-desktop.mjs          # write desktop/plugin.js
 *   node tools/build-desktop.mjs --check  # exit 1 if desktop/plugin.js is stale
 *
 * Stdlib only (node:fs, node:path, node:url).
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const SRC_DIR = path.join(ROOT, 'src')
const OUT_FILE = path.join(ROOT, 'desktop', 'plugin.js')
const MANIFEST_YAML = path.join(ROOT, 'plugin.yaml')
const DASHBOARD_MANIFEST = path.join(ROOT, 'dashboard', 'manifest.json')

const SOURCES = [
  'deer-overlay.js',
  'shared.js',
  'deepseek-rate.js',
  'session-usage.js',
  'opencode-usage.js',
  'index.js'
]

function readVersion() {
  const raw = fs.readFileSync(MANIFEST_YAML, 'utf8')
  const match = raw.match(/^version:\s*['"]?([^'"\s#]+)['"]?/m)
  if (!match) throw new Error('Could not read version in plugin.yaml')
  return match[1].trim()
}

function checkDashboardManifestVersion(version) {
  if (!fs.existsSync(DASHBOARD_MANIFEST)) return
  const data = JSON.parse(fs.readFileSync(DASHBOARD_MANIFEST, 'utf8'))
  if (data.version !== version) {
    throw new Error(
      `Version mismatch: plugin.yaml has ${version}, dashboard/manifest.json has ${data.version}`
    )
  }
}

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]\s*;?\s*$/gm

function build() {
  const version = readVersion()
  checkDashboardManifestVersion(version)

  const importsBySpec = new Map()
  const bodies = []

  for (const file of SOURCES) {
    const full = path.join(SRC_DIR, file)
    let text = fs.readFileSync(full, 'utf8')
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
    text = text.replace(/__USAGE_KIT_VERSION__/g, version).trim()
    bodies.push('// === src/' + file + ' ===\n\n' + text)
  }

  const specOrder = ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime']
  const sortedSpecs = [
    ...specOrder.filter(s => importsBySpec.has(s)),
    ...[...importsBySpec.keys()].filter(s => !specOrder.includes(s)).sort()
  ]

  const importLines = sortedSpecs.map(spec => {
    const names = [...importsBySpec.get(spec)].sort((a, b) => a.localeCompare(b, 'en'))
    if (names.length <= 5) {
      return `import { ${names.join(', ')} } from '${spec}'`
    }
    return `import {\n  ${names.join(',\n  ')}\n} from '${spec}'`
  })

  const header = [
    '/**',
    ` * Hermes desktop plugin: Usage Kit (v${version}).`,
    ' *',
    ' * GENERATED FILE — edit src/*.js and run `node tools/build-desktop.mjs`.',
    ' * Plain ESM, loaded uncompiled by Hermes Desktop: UI is jsx() calls, not JSX.',
    ' */',
    ''
  ].join('\n')

  const output = header + importLines.join('\n') + '\n\n' + bodies.join('\n\n') + '\n'

  // Guard: refuse any string literal containing an import-specifier pattern
  // (`from '...'`, `import('...')`, `import '...'`) that would trip a naive
  // regex import scanner. Plain English like "Install from Git" is safe.
  const naiveImportRe = /(?:from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\1/g
  const stringLitRe = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
  let m
  while ((m = stringLitRe.exec(output)) !== null) {
    if (naiveImportRe.test(m[2])) {
      const line = output.slice(0, m.index).split('\n').length
      throw new Error(`Forbidden import-like syntax inside string literal at desktop/plugin.js:${line}`)
    }
    naiveImportRe.lastIndex = 0
  }

  return output
}

const checkMode = process.argv.includes('--check')
const generated = build()

if (checkMode) {
  if (!fs.existsSync(OUT_FILE)) {
    console.error('build-desktop --check: desktop/plugin.js does not exist. Run `node tools/build-desktop.mjs`.')
    process.exit(1)
  }
  const existing = fs.readFileSync(OUT_FILE, 'utf8')
  if (existing !== generated) {
    console.error('build-desktop --check: desktop/plugin.js is out of date. Run `node tools/build-desktop.mjs`.')
    process.exit(1)
  }
  console.log('build-desktop --check: OK (desktop/plugin.js is up to date)')
} else {
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })
  fs.writeFileSync(OUT_FILE, generated, 'utf8')
  console.log('build-desktop: wrote desktop/plugin.js (' + generated.length + ' bytes)')
}
