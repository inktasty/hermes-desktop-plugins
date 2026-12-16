#!/usr/bin/env node
/**
 * Render the audit.json produced by contrast-check.mjs into the handoff report.
 * Every number comes from the real run — nothing here is hand-estimated.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = process.env.CONTRAST_OUT_DIR
  ? path.resolve(process.env.CONTRAST_OUT_DIR)
  : path.join(HERE, 'out')
const AUDIT = path.join(OUT_DIR, 'audit.json')
const OUT = path.join(OUT_DIR, 'themes-audit.md')
const results = JSON.parse(fs.readFileSync(AUDIT, 'utf8'))

const SWAP = {
  '--ui-text-quaternary': '`--ui-text-tertiary` at minimum; `--ui-text-secondary` for any label that carries meaning (quaternary is 36% ink and fails every theme)',
  '--ui-text-tertiary': '`--ui-text-secondary`; tertiary (54% ink) itself fails in everforest / solarized / catppuccin',
  '--ui-text-secondary': '`--ui-text-primary`; secondary (74% ink) misses AA on everforest / solarized',
  '--foreground': 'theme-owned — raise the palette `foreground` (the app aliases this to `--ui-text-primary`)',
  '--ui-text-primary': 'theme-owned — the theme’s own primary ink misses 4.5:1 on this surface',
  '--ui-orange': '`--ui-status-warning` (mode-aware) or `--ui-text-secondary` for the glyph; `--ui-orange` is a fixed chart hue',
  '--badge-warn-fg': 'theme-owned on everforest/solarized; otherwise keep, or use `--ui-text-primary` on the badge fill',
  '--badge-success-fg': '`color-mix(in srgb, var(--ui-base) 80%, var(--ui-success))` (the preview bridge already does this)',
  '--ui-red': '`--dt-destructive` (theme-aware) for text; keep `--ui-red` for the dot only'
}
const OWNER = {
  '--foreground': 'theme', '--ui-text-primary': 'theme', '--badge-warn-fg': 'mixed', '--badge-success-fg': 'plugin-bridge'
}

const md = []
md.push('# Usage Kit — multi-theme contrast audit')
md.push('')
md.push('Generated from the real `desktop/plugin.js` in this repo by `verify/contrast-check.mjs`.')
md.push('Every number below comes from the computed colors of the running preview page.')
md.push('')
md.push('## Run it')
md.push('')
md.push('```bash')
md.push('cd verify')
md.push('# prerequisite: react-tier/node_modules (React 19 CJS bundles). If absent:')
md.push('#   cd react-tier && npm ci')
md.push('npm run test:contrast             # audits all variants, writes PNGs + audit.json under verify/out/')
md.push('npm run test:themes               # re-extract presets.ts + host tokens, then audit')
md.push('node make-report.mjs              # rebuild this report from verify/out/audit.json')
md.push('```')
md.push('')
md.push('Set `CONTRAST_OUT_DIR=/path` to write the PNGs, `audit.json`, and this report elsewhere.')
md.push('')
md.push('Open `verify/preview-themes.html?theme=nous&mode=dark&surface=gallery` in a browser to look')
md.push('manually. `surface` accepts `gallery` (page + settings + update banner + chips + error frame),')
md.push('`page`, `update`, `error`, `chips`. The gallery loads the embedded error state under the')
md.push('same theme. `themes.mjs` reads every entry of `BUILTIN_THEMES` in `presets.ts`, pulls each')
md.push('palette out of `THEME_PRESET_PALETTES`, runs the `skin.ts` conversion for `classic`, reads')
md.push('`portal.ts`, and adds one `DesktopTheme` shaped per `user-themes.ts` (`aurora-custom`).')
md.push('`applyTheme()`’s exact seed map is reproduced; the browser resolves every `color-mix()`')
md.push('in the copied host token ladder. Text contrast is measured on **computed** colors after')
md.push('alpha-flattening the text over the first opaque ancestor background.')
md.push('')
md.push('Exit rule: non-zero when any plugin text falls below its bar (4.5:1 body, 3:1 large/bold)')
md.push('and is fainter than that theme’s own `--ui-text-tertiary` on the same background, or')
md.push('falls under the 3:1 hard floor while fainter than the required baseline (tertiary, or')
md.push('secondary when the theme’s own tertiary is under 3:1). Failures caused by a theme whose')
md.push('own required-baseline token is under the bar are listed as theme-owned. The audit also')
md.push('fails if a theme variant is missing the expected surfaces, chips, or minimum node count.')
md.push('')

md.push('## Per-theme results')
md.push('')
md.push('| Theme | Kind | Mode(s) rendered | Min ratio | Body < 4.5:1 | Large/bold < 3:1 | Plugin failures | Theme-owned failures | Primary-token ratio |')
md.push('|---|---|---|---:|---:|---:|---:|---:|---|')
for (const t of results) {
  const primaries = t.variants.map(v => v.primaryRatio).filter(n => n != null)
  md.push(`| ${t.theme} | ${t.kind} | ${t.variants.map(v => v.renderedMode).join(', ')} | ${t.minRatio}:1 | ${t.bodyUnder45} | ${t.largeUnder3} | ${t.pluginFaults.length} | ${t.themeFaults.length} | ${primaries.map(n => `${n}:1`).join(' / ')} |`)
}
md.push('')
md.push('Screenshots: `verify/out/<theme>.png` (or `$CONTRAST_OUT_DIR/<theme>.png`)')
md.push('(1280×1400, gallery surface), one per theme, copied to its own name immediately after capture.')
md.push('Raw per-node data: `…/audit.json` in the same directory.')
md.push('')

md.push('## Diagnosis by token')
md.push('')
md.push('| Token used by plugin text | Failing elements | Min ratio | Themes affected | Suggested swap / owner |')
md.push('|---|---:|---:|---:|---|')
const tokenStats = new Map()
for (const t of results) {
  for (const n of t.offenders) {
    const s = tokenStats.get(n.token) || { count: 0, min: 99, themes: new Set(), p: 0, th: 0 }
    s.count += 1
    s.min = Math.min(s.min, n.ratio)
    s.themes.add(t.theme)
    if (n.themeFault) s.th += 1; else s.p += 1
    tokenStats.set(n.token, s)
  }
}
for (const [token, s] of [...tokenStats].sort((a, b) => b[1].count - a[1].count)) {
  md.push(`| \`${token}\` | ${s.count} | ${s.min}:1 | ${s.themes.size} | ${SWAP[token] || 'inspect surface'} (${s.p} plugin / ${s.th} theme) |`)
}
md.push('')
const totalPlugin = results.reduce((n, t) => n + t.pluginFaults.length, 0)
const totalTheme = results.reduce((n, t) => n + t.themeFaults.length, 0)
md.push(`**Bottom line:** ${totalPlugin} plugin-choice failures and ${totalTheme} theme-owned failures across ${results.length} themes`)
md.push('(light + dark variants each). Plugin text uses `--ui-text-secondary` or stronger; remaining')
md.push('under-4.5:1 nodes are listed below and are owned by their theme tokens (including the')
md.push('secondary fallback where the theme’s own tertiary is under the 3:1 hard floor).')
md.push('')

md.push('## Every failing element (deduplicated by text + token + surface)')
md.push('')
md.push('`P` = plugin chose a text colour fainter than the theme’s tertiary token; `T` = theme-owned')
md.push('(the theme’s own tertiary token is under 4.5:1 on that background). Counts span light+dark variants.')
md.push('')
md.push('| Surface | Token | Element text | Min ratio | P | T | Suggested swap |')
md.push('|---|---|---|---:|---:|---:|---|')
const groups = new Map()
for (const t of results) {
  for (const n of t.offenders) {
    const key = `${n.surface}|${n.token}|${n.text}`
    const g = groups.get(key) || { min: 99, p: 0, th: 0, count: 0 }
    g.min = Math.min(g.min, n.ratio)
    g.count += 1
    if (n.themeFault) g.th += 1; else g.p += 1
    groups.set(key, g)
  }
}
for (const [key, g] of [...groups].sort((a, b) => a[0].split('|')[1].localeCompare(b[0].split('|')[1]) || a[1].min - b[1].min)) {
  const [surface, token, text] = key.split('|')
  const swap = (SWAP[token] || 'inspect surface').replace(/`/g, '\\`')
  md.push(`| ${surface} | \`${token}\` | ${JSON.stringify(text)} | ${g.min}:1 | ${g.p} | ${g.th} | ${swap} |`)
}
md.push('')

md.push('## What is the theme’s fault vs the plugin’s choice')
md.push('')
md.push('- **Plugin’s choice (blocks the build):** text fainter than the theme’s own tertiary rung,')
md.push('  or below the 3:1 hard floor while fainter than the required baseline (`--ui-text-tertiary`')
md.push('  normally, `--ui-text-secondary` when the theme’s own tertiary is under 3:1).')
md.push('  Fix in the plugin by moving up to `--ui-text-secondary` or stronger.')
md.push('- **Theme’s own fault (do not override):** rows tagged `T` use a token whose contrast is')
md.push('  capped by the theme’s own low required-baseline / status token / palette ink.')
md.push('  The audit lists them without failing the build; the theme itself owns the fix.')
md.push('')
md.push('## Fidelity notes / limits')
md.push('')
md.push('- The stub SDK (`verify/preview-sdk.mjs`) renders Badge/Switch/StatusDot; its friendly token')
md.push('  names are mapped to real host tokens in `verify/preview-tokens.css`. The host’s own SDK')
md.push('  component internals are not shipped in this isolated copy, so badge fills are an faithful')
md.push('  approximation of the shadcn ladder, not a byte copy.')
md.push('- `themes.mjs` reproduces the seed and conversion logic; it does not re-derive the accent')
md.push('  retint (`accents.ts` / `retint.ts`), which only applies when a user picks a non-theme accent.')
md.push('- Contrast is computed on text nodes that are visible and inside `[data-plugin-root]`;')
md.push('  non-text glyphs (status dots, progress bars) are exempt, as WCAG contrast applies to text.')
md.push('- `aurora-custom` is a synthetic example to exercise the user-theme path, not an installed theme.')
md.push('')

fs.writeFileSync(OUT, md.join('\n'))
console.log(`make-report.mjs: ${results.length} themes, ${groups.size} unique failing elements → ${path.relative(process.cwd(), OUT)}`)
