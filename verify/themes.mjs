#!/usr/bin/env node
/**
 * Extract every built-in desktop theme from the READ-ONLY host source and emit
 * the exact CSS variables `applyTheme()` paints on <html> for each theme/mode.
 *
 * The browser resolves the color-mix() ladder in styles.css; this script only
 * reproduces the SEED layer (skin.ts / install.ts conversion + context.tsx
 * applyTheme). Output: verify/themes.generated.mjs, imported by
 * preview-themes.html and contrast-check.mjs.
 *
 * Usage: node verify/themes.mjs [--out verify/themes.generated.mjs]
 *        HERMES_AGENT_DIR=/path/to/hermes-agent node verify/themes.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const AGENT = process.env.HERMES_AGENT_DIR || path.join(os.homedir(), '.hermes', 'hermes-agent')
const THEMES_DIR = path.join(AGENT, 'apps/desktop/src/themes')
const SHARED_DIR = path.join(AGENT, 'apps/shared/src')
const read = p => fs.readFileSync(p, 'utf8')

let outArg = path.join(HERE, 'themes.generated.mjs')
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i] === '--out' && process.argv[i + 1]) outArg = path.resolve(process.argv[++i])
}

// ── tiny TS object-literal extractor ────────────────────────────────────────
/** Return the balanced {...} block beginning at the first `{` after `marker`. */
function blockAfter(src, marker, from = 0) {
  const at = src.indexOf(marker, from)
  if (at < 0) throw new Error(`marker not found: ${marker}`)
  const start = src.indexOf('{', at + marker.length)
  if (start < 0) throw new Error(`no opening brace after: ${marker}`)
  let depth = 0
  for (let i = start; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1
    else if (src[i] === '}') {
      depth -= 1
      if (depth === 0) return { text: src.slice(start, i + 1), start: at, end: i + 1 }
    }
  }
  throw new Error(`unbalanced braces after: ${marker}`)
}

// The source is the trusted, read-only Hermes agent checkout on this machine —
// never user-supplied — so evaluating its object literals is intentional.
const evaluate = (block, prelude = '') => new Function(`${prelude}\nreturn (${block});`)()

const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

// ── sRGB primitives (byte-for-byte from apps/shared/src/color.ts) ──────────
const HEX6_RE = /^#?([0-9a-f]{6})$/i
const HEX3_RE = /^#?([0-9a-f]{3})$/i
const RGB_FN_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i
const clamp = v => Math.max(0, Math.min(255, Math.round(v)))
function parseColor(input) {
  const value = String(input).trim()
  let m = HEX6_RE.exec(value)
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff] }
  m = HEX3_RE.exec(value)
  if (m) return [parseInt(m[1][0] + m[1][0], 16), parseInt(m[1][1] + m[1][1], 16), parseInt(m[1][2] + m[1][2], 16)]
  m = RGB_FN_RE.exec(value)
  if (m) return [clamp(Number(m[1])), clamp(Number(m[2])), clamp(Number(m[3]))]
  return null
}
const toHex = rgb => '#' + rgb.map(c => clamp(c).toString(16).padStart(2, '0')).join('')
function mix(a, b, t) {
  const pa = parseColor(a); const pb = parseColor(b)
  if (!pa || !pb) return a
  return toHex([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t])
}
function channelLuminance(v) { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4 }
function relativeLuminance(color) {
  const rgb = parseColor(color)
  return rgb ? 0.2126 * channelLuminance(rgb[0]) + 0.7152 * channelLuminance(rgb[1]) + 0.0722 * channelLuminance(rgb[2]) : null
}
function contrastRatio(a, b) {
  const la = relativeLuminance(a); const lb = relativeLuminance(b)
  if (la === null || lb === null) return null
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}
function readableOn(bg, inks = ['#000000', '#ffffff']) {
  let best = inks[inks.length - 1]; let bestRatio = -1
  for (const ink of inks) { const r = contrastRatio(bg, ink); if (r !== null && r >= bestRatio) { best = ink; bestRatio = r } }
  return best
}
function ensureContrast(color, bg, min, step = 0.2) {
  const bgL = relativeLuminance(bg)
  if (bgL === null || parseColor(color) === null) return color
  const ratio = contrastRatio(color, bg)
  if (ratio === null || ratio >= min) return color
  const pole = bgL < 0.5 ? '#ffffff' : '#000000'
  let best = color
  const rung = Number.isFinite(step) && step >= 0.001 ? Math.min(step, 1) : 0.2
  for (let amount = rung; amount <= 1.0001; amount += rung) {
    best = mix(color, pole, Math.min(amount, 1))
    const r = contrastRatio(best, bg)
    if (r !== null && r >= min) return best
  }
  return best
}

// ── desktop color.ts: luminance / normalizeHex / OKLCH / harmonize ─────────
const luminance = hex => { const rgb = parseColor(hex); return rgb ? 0.2126 * (rgb[0] / 255) + 0.7152 * (rgb[1] / 255) + 0.0722 * (rgb[2] / 255) : 0 }
const readableInk = bg => readableOn(bg, ['#161616', '#ffffff'])
function normalizeHex(input, backdrop = '#000000') {
  if (typeof input !== 'string') return null
  let clean = input.trim().replace(/^#/, '')
  if (clean.length === 3 || clean.length === 4) clean = clean.split('').map(ch => ch + ch).join('')
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(clean)) return null
  const rgb = parseColor(`#${clean.slice(0, 6)}`)
  if (!rgb) return null
  if (clean.length === 6) return toHex(rgb)
  const alpha = parseInt(clean.slice(6, 8), 16) / 255
  const base = parseColor(backdrop) ?? [0, 0, 0]
  return toHex([base[0] + (rgb[0] - base[0]) * alpha, base[1] + (rgb[1] - base[1]) * alpha, base[2] + (rgb[2] - base[2]) * alpha])
}
const linearize01 = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const delinearize01 = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)
function rgbToOklab([r255, g255, b255]) {
  const [r, g, b] = [r255, g255, b255].map(v => linearize01(v / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function hexToOklch(hex) {
  const rgb = parseColor(hex)
  if (!rgb) return null
  const [okL, okA, okB] = rgbToOklab(rgb)
  return { l: okL, c: Math.hypot(okA, okB), h: ((Math.atan2(okB, okA) * 180) / Math.PI + 360) % 360 }
}
function oklchToRgbRaw({ l: okL, c, h }) {
  const rad = h * Math.PI / 180
  const okA = c * Math.cos(rad); const okB = c * Math.sin(rad)
  const l = (okL + 0.3963377774 * okA + 0.2158037573 * okB) ** 3
  const m = (okL - 0.1055613458 * okA - 0.0638541728 * okB) ** 3
  const s = (okL - 0.0894841775 * okA - 1.291485548 * okB) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
}
const inGamut = rgb => rgb.every(c => c >= -0.001 && c <= 1.001)
function oklchToHex(color) {
  const raw = oklchToRgbRaw(color)
  const fit = r => toHex(r.map(c => delinearize01(c) * 255))
  if (inGamut(raw)) return fit(raw)
  let lo = 0; let hi = color.c
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2
    if (inGamut(oklchToRgbRaw({ ...color, c: mid }))) lo = mid; else hi = mid
  }
  return fit(oklchToRgbRaw({ ...color, c: lo }))
}
function maxChroma(l, h) {
  let lo = 0; let hi = 0.4
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) / 2
    if (inGamut(oklchToRgbRaw({ l, c: mid, h }))) lo = mid; else hi = mid
  }
  return lo
}
const hueDelta = (from, to) => ((to - from + 540) % 360) - 180
function harmonize(hex, accent, strength) {
  const base = hexToOklch(hex); const target = hexToOklch(accent)
  if (!base || !target) return hex
  const h = (base.h + hueDelta(base.h, target.h) * Math.min(1, Math.max(0, strength)) + 360) % 360
  return oklchToHex({ ...base, c: Math.min(Math.max(base.c, target.c * 0.85), maxChroma(base.l, h)), h })
}

// ── skin.ts: CLI skin → DesktopTheme palette (Classic) ─────────────────────
function skinToTheme(colors) {
  const pick = (keys, backdrop) => {
    for (const key of keys) { const value = normalizeHex(colors[key], backdrop); if (value) return value }
    return null
  }
  const seededBg = pick(['background', 'status_bar_bg'], '#000000')
  const fgSeed = pick(['ui_text', 'banner_text', 'status_bar_text'], seededBg ?? '#000000')
  const background = seededBg ?? (fgSeed && luminance(fgSeed) > 0.5 ? '#141414' : '#f7f7f8')
  const dark = luminance(background) < 0.4
  const foreground = fgSeed ?? (dark ? '#e6e6e6' : '#161616')
  const accentSeed = pick(['ui_accent', 'banner_accent', 'banner_title'], background) ?? mix(foreground, background, 0.55)
  const sidebar = mix(background, foreground, dark ? 0.02 : 0.012)
  const accent = ensureContrast(accentSeed, sidebar, 4.5)
  const border = pick(['ui_border', 'banner_border'], background) ?? mix(background, foreground, dark ? 0.16 : 0.14)
  const mutedForeground = pick(['banner_dim', 'session_border'], background) ?? mix(foreground, background, 0.45)
  const destructive = pick(['ui_error'], background) ?? '#e25563'
  return {
    background, foreground,
    card: mix(background, foreground, dark ? 0.04 : 0.025),
    cardForeground: foreground,
    muted: mix(background, foreground, dark ? 0.06 : 0.04),
    mutedForeground,
    popover: mix(background, foreground, dark ? 0.08 : 0.05),
    popoverForeground: foreground,
    primary: accent, primaryForeground: readableInk(accent),
    secondary: mix(accent, background, dark ? 0.72 : 0.86),
    secondaryForeground: foreground,
    accent: mix(accent, background, dark ? 0.82 : 0.88),
    accentForeground: foreground,
    border,
    input: pick(['completion_menu_bg'], background) ?? mix(background, foreground, dark ? 0.1 : 0.06),
    ring: accent, midground: accent, midgroundForeground: readableInk(accent), composerRing: accent,
    destructive, destructiveForeground: readableInk(destructive),
    sidebarBackground: sidebar, sidebarBorder: border,
    userBubble: mix(background, accent, dark ? 0.18 : 0.12), userBubbleBorder: border
  }
}

// ── context.tsx applyTheme(): exact seed map ───────────────────────────────
function renderedModeFor(c, mode) {
  const rgb = parseColor(c.background)
  if (!rgb) return mode
  const [r, g, b] = rgb.map(v => v / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? 'light' : 'dark'
}
function applyThemeSeeds(c, rendered) {
  const isDark = rendered === 'dark'
  const midground = c.midground ?? c.ring
  const seeds = {
    '--theme-foreground': c.foreground,
    '--theme-primary': c.primary,
    '--theme-secondary': c.secondary,
    '--theme-accent-soft': c.accent,
    '--theme-midground': midground,
    '--theme-warm': c.primary,
    '--theme-background-seed': c.background,
    '--theme-sidebar-seed': c.sidebarBackground ?? c.background,
    '--theme-card-seed': c.card,
    '--theme-elevated-seed': c.popover,
    '--theme-bubble-seed': c.userBubble ?? c.popover
  }
  const mixes = {
    '--theme-mix-chrome': isDark ? '74%' : '92%',
    '--theme-mix-sidebar': '100%',
    '--theme-mix-card': isDark ? '38%' : '22%',
    '--theme-mix-elevated': isDark ? '46%' : '28%',
    '--theme-mix-bubble': isDark ? '46%' : '0%'
  }
  const palette = {
    '--dt-primary-foreground': c.primaryForeground,
    '--dt-secondary-foreground': c.secondaryForeground,
    '--dt-accent-foreground': c.accentForeground,
    '--dt-border': c.border,
    '--dt-input': c.input,
    '--dt-ring': c.ring,
    '--dt-muted': c.muted,
    '--dt-midground-foreground': c.midgroundForeground ?? readableInk(midground),
    '--dt-primary-solid': ensureContrast(c.primary, '#fcfcfc', 4.5),
    '--dt-primary-solid-foreground': '#fcfcfc',
    '--dt-composer-ring': c.composerRing ?? midground,
    '--dt-destructive': c.destructive,
    '--dt-destructive-foreground': c.destructiveForeground,
    '--dt-sidebar-border': c.sidebarBorder ?? c.border,
    '--dt-user-bubble-border': c.userBubbleBorder ?? c.border,
    '--ui-success': harmonize('#10b981', midground, 0.25),
    '--noise-opacity-mul': isDark ? 'calc(0.04 / 0.21)' : 'calc(0.34 / 0.21)'
  }
  return { ...seeds, ...mixes, ...palette }
}

// ── parse the host source ──────────────────────────────────────────────────
const presetsSrc = read(path.join(THEMES_DIR, 'presets.ts'))
const portalSrc = read(path.join(THEMES_DIR, 'portal.ts'))
const sharedSrc = read(path.join(SHARED_DIR, 'theme-presets.ts'))

const palettePrelude = sharedSrc.split('\n')
  .filter(l => /^const (NOUS_ALT_|nousAltTint)/.test(l))
  .map(l => l.replace(/:\s*number/g, '')).join('\n')
const palettes = evaluate(blockAfter(sharedSrc, 'export const THEME_PRESET_PALETTES').text, palettePrelude)

const registryBlock = stripComments(blockAfter(presetsSrc, 'export const BUILTIN_THEMES').text)
const entries = [...registryBlock.matchAll(/['"]?([A-Za-z0-9_-]+)['"]?\s*:\s*([A-Za-z][A-Za-z0-9_]*)/g)]
  .map(m => [m[1], m[2]])

const classicLight = evaluate(blockAfter(presetsSrc, 'const CLASSIC_LIGHT_SKIN_COLORS').text)
const classicDark = evaluate(blockAfter(presetsSrc, 'const CLASSIC_DARK_SKIN_COLORS').text)

const inlinePrelude = [
  "const EMOJI_FALLBACK = ''",
  "const THAI_SANS_FALLBACK = ''",
  "const SYSTEM_SANS = 'sans-serif'",
  "const SYSTEM_MONO = 'monospace'"
].join('\n')

const seen = new Set()
const themes = []
for (const [name, varName] of entries) {
  if (seen.has(name)) continue
  seen.add(name)
  let source = 'presets.ts'
  let text = presetsSrc
  let def = null
  try { def = blockAfter(text, `export const ${varName}`) } catch { /* portal lives elsewhere */ }
  if (!def) { source = 'portal.ts'; text = portalSrc; def = blockAfter(text, `export const ${varName}`) }
  const defText = text.slice(def.start, def.end)
  let colors; let darkColors; let customCSS
  if (name === 'classic') {
    colors = skinToTheme(classicLight)
    darkColors = skinToTheme(classicDark)
    source = 'presets.ts → skin.ts'
  } else {
    const spread = /THEME_PRESET_PALETTES(?:\.([A-Za-z0-9_]+)|\['([^']+)'\])/.exec(defText)
    if (spread) {
      const palette = palettes[spread[1] || spread[2]]
      if (!palette) throw new Error(`missing palette for ${name}`)
      colors = palette.colors
      darkColors = palette.darkColors
    } else {
      const obj = evaluate(def.text, inlinePrelude)
      colors = obj.colors
      darkColors = obj.darkColors
      customCSS = obj.customCSS
    }
  }
  const variants = []
  const seenPalettes = new Set()
  for (const requestedMode of ['light', 'dark']) {
    const c = requestedMode === 'dark' && darkColors ? darkColors : colors
    const fingerprint = JSON.stringify(c) + (customCSS || '')
    if (seenPalettes.has(fingerprint)) continue // single-palette theme: no duplicate variant
    seenPalettes.add(fingerprint)
    const renderedMode = renderedModeFor(c, requestedMode)
    variants.push({
      key: `${name}:${requestedMode}`,
      requestedMode,
      renderedMode,
      seeds: applyThemeSeeds(c, renderedMode),
      customCSS: (customCSS || '').trim() || null
    })
  }
  themes.push({
    name, label: name.replace(/(^|-)(\w)/g, (_, p, ch) => `${p}${ch.toUpperCase()}`),
    kind: 'builtin', source, variants
  })
}

// ── one custom user-theme example, shaped exactly as installUserTheme input ─
// (a DesktopTheme record in localStorage `hermes-desktop-user-themes-v1`; user-themes.ts)
const customColors = {
  background: '#0b1020', foreground: '#e8ecff', card: '#121a30', cardForeground: '#e8ecff',
  muted: '#1b2440', mutedForeground: '#a8b4d8', popover: '#16203a', popoverForeground: '#e8ecff',
  primary: '#7dd3fc', primaryForeground: '#08101f', secondary: '#1e3a52', secondaryForeground: '#dbeafe',
  accent: '#163049', accentForeground: '#dbeafe', border: '#2a3961', input: '#1b2a4a', ring: '#7dd3fc',
  midground: '#7dd3fc', midgroundForeground: '#08101f', destructive: '#fb7185', destructiveForeground: '#08101f',
  sidebarBackground: '#090e1c', sidebarBorder: '#1b2644', userBubble: '#152746', userBubbleBorder: '#24345a'
}
const customDark = { ...customColors, background: '#050915', foreground: '#dbeafe', card: '#0b1226', muted: '#111a30' }
themes.push({
  name: 'aurora-custom', label: 'Aurora (custom)', kind: 'user-theme',
  source: 'verify/themes.mjs (DesktopTheme shaped per user-themes.ts)',
  variants: ['light', 'dark'].map(requestedMode => {
    const c = requestedMode === 'dark' ? customDark : customColors
    const renderedMode = renderedModeFor(c, requestedMode)
    return { key: `aurora-custom:${requestedMode}`, requestedMode, renderedMode, seeds: applyThemeSeeds(c, renderedMode), customCSS: null }
  })
})

const body = `// GENERATED by verify/themes.mjs — do not edit by hand.\n` +
  `// Host source: hermes-agent (read-only). Browser resolves the color-mix() ladder.\n` +
  `export const THEMES = ${JSON.stringify(themes, null, 2)}\n` +
  `export const THEME_BY_NAME = Object.fromEntries(THEMES.map(t => [t.name, t]))\n` +
  `export const VARIANTS = THEMES.flatMap(t => t.variants.map(v => ({ theme: t.name, label: t.label, ...v })))\n`
fs.writeFileSync(outArg, body)
console.log(`themes.mjs: extracted ${themes.length} themes (${themes.reduce((n, t) => n + t.variants.length, 0)} variants) → ${path.relative(process.cwd(), outArg)}`)
for (const t of themes) console.log(`  ${t.name.padEnd(16)} ${t.kind.padEnd(11)} ${t.variants.map(v => v.renderedMode).join('/')}`)
