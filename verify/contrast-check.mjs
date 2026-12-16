#!/usr/bin/env node
/**
 * WCAG contrast audit of the REAL desktop/plugin.js under EVERY installed theme.
 *
 * Launches the pinned headless Chromium (CHROMIUM_PATH, or a common system path;
 * the script reads no secrets and writes to verify/out/ unless CONTRAST_OUT_DIR is set),
 * loads verify/preview-themes.html for each theme variant, walks every visible text
 * node inside the plugin DOM, composites its computed color over the effective
 * (alpha-flattened) background, and measures contrast.
 *
 * Rule the code applies:
 *  - Body text must reach 4.5:1 (large/bold text 3:1). A node below its bar that is
 *    fainter than the theme's own --ui-text-tertiary by more than 0.05 is a plugin
 *    choice failure: the plugin picked a weaker text token than the theme allows.
 *  - Hard floor: no plugin text under 3:1 on its actual surface. When a theme's own
 *    --ui-text-tertiary is under 3:1, the required baseline for plugin text is
 *    --ui-text-secondary instead; text fainter than that baseline is a plugin failure.
 *  - A failing node at or above the required baseline (tertiary normally, secondary
 *    when tertiary is under 3:1) is theme-owned when that theme token itself is under
 *    the bar. Failures are listed, not overridden.
 *  - Each variant must render the expected surfaces (page, chips, error page, error
 *    chips), the DeepSeek/Go/session chips, and at least MIN_NODES text nodes.
 *
 * Exit is non-zero when any plugin-chosen text fails the rule above or a required
 * surface/chip/node-count check fails.
 *
 * Usage: node verify/contrast-check.mjs [--no-screens]
 *        node verify/themes.mjs && node verify/contrast-check.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { THEMES } from './themes.generated.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = process.env.CONTRAST_OUT_DIR
  ? path.resolve(process.env.CONTRAST_OUT_DIR)
  : path.join(HERE, 'out')
fs.mkdirSync(OUT_DIR, { recursive: true })
const PREVIEW = pathToFileURL(path.join(HERE, 'preview-themes.html')).href
const makeScreens = !process.argv.includes('--no-screens')
const REQUIRED_SURFACES = ['page', 'chips', 'error/page', 'error/chips']
const MIN_NODES = 120

// Chromium path: environment (CHROMIUM_PATH, then AGENT_BROWSER_EXECUTABLE_PATH), then common paths.
let chromium = process.env.CHROMIUM_PATH || process.env.AGENT_BROWSER_EXECUTABLE_PATH || ''
if (!chromium || !fs.existsSync(chromium)) {
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(candidate)) { chromium = candidate; break }
  }
}
if (!chromium || !fs.existsSync(chromium)) throw new Error(`Chromium not found at ${chromium || '(unset)'}; set CHROMIUM_PATH`)

const sleep = ms => new Promise(r => setTimeout(r, ms))

// ── CDP mini-client (Node 22 global WebSocket; no npm, no network) ─────────
async function launchChromium() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdp-contrast-'))
  const args = [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-extensions',
    '--disable-sync', '--disable-default-apps', '--disable-features=Translate,MediaRouter',
    '--allow-file-access-from-files', '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`, 'about:blank'
  ]
  const child = spawn(chromium, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', d => { stderr += d.toString() })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const m = /DevTools listening on (wss?:\/\/\S+)/.exec(stderr)
    if (m) {
      const wsUrl = m[1]
      const port = new URL(wsUrl).port
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json())
      const page = targets.find(t => t.type === 'page') || targets[0]
      if (!page) throw new Error('no CDP page target')
      const ws = new WebSocket(page.webSocketDebuggerUrl)
      await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }) })
      let seq = 0
      const pending = new Map()
      const events = new Map()
      ws.addEventListener('message', ev => {
        const msg = JSON.parse(ev.data)
        if (msg.id && pending.has(msg.id)) {
          const { res, rej } = pending.get(msg.id)
          pending.delete(msg.id)
          if (msg.error) rej(new Error(msg.error.message)); else res(msg)
        } else if (msg.method) {
          const waiters = events.get(msg.method) || []
          for (const w of waiters) w(msg.params)
        }
      })
      const send = (method, params = {}) => new Promise((res, rej) => {
        const id = ++seq
        pending.set(id, { res, rej })
        ws.send(JSON.stringify({ id, method, params }))
      })
      const on = (method, fn) => {
        if (!events.has(method)) events.set(method, [])
        events.get(method).push(fn)
      }
      const close = () => {
        try { ws.close() } catch { /* already gone */ }
        try { child.kill('SIGKILL') } catch { /* already gone */ }
        // Chromium's profile dir is still being flushed at this instant; a
        // failed cleanup is harmless — scratch/ is pruned after 24h anyway.
        try { fs.rmSync(userDataDir, { recursive: true, force: true }) } catch { /* ignore */ }
      }
      return { child, ws, send, on, close }
    }
    if (child.exitCode !== null) throw new Error(`Chromium exited early (${child.exitCode}): ${stderr.slice(-800)}`)
    await sleep(100)
  }
  throw new Error(`Chromium did not open CDP: ${stderr.slice(-800)}`)
}

// ── the in-page audit. Serialized into Runtime.evaluate; keeps ALL contrast
//    logic in this file so the preview page stays a plain renderer. ─────────
function auditInPage() {
  const TOKENS = [
    '--ui-text-primary', '--ui-text-secondary', '--ui-text-tertiary', '--ui-text-quaternary',
    '--conversation-scaffold-text', '--conversation-scaffold-meta', '--foreground',
    '--dt-foreground', '--dt-muted-foreground', '--dt-secondary-foreground', '--dt-accent-foreground',
    '--ui-red', '--ui-orange', '--ui-yellow', '--ui-green', '--ui-cyan', '--ui-blue', '--ui-purple',
    '--ui-accent', '--ui-accent-secondary', '--ui-success', '--ui-status-warning',
    '--badge-success-fg', '--badge-warn-fg', '--badge-bad-fg',
    '--dt-primary', '--dt-primary-foreground', '--dt-primary-solid-foreground', '--dt-destructive', '--dt-destructive-foreground', '--dt-muted-foreground'
  ]

  /** Parse rgb()/rgba()/color(srgb ...)/hex into {r,g,b,a} with r,g,b in 0..255. */
  function parseColor(input) {
    if (!input) return null
    const s = String(input).trim().toLowerCase()
    if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
    let m = /^#([0-9a-f]{6})$/.exec(s)
    if (m) { const n = parseInt(m[1], 16); return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, a: 1 } }
    m = /^#([0-9a-f]{3})$/.exec(s)
    if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16), a: 1 }
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/.exec(s)
    if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] }
    m = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/.exec(s)
    if (m) return { r: +m[1] * 255, g: +m[2] * 255, b: +m[3] * 255, a: m[4] === undefined ? 1 : +m[4] }
    return null
  }
  const over = (top, base) => ({
    r: top.r * top.a + base.r * (1 - top.a),
    g: top.g * top.a + base.g * (1 - top.a),
    b: top.b * top.a + base.b * (1 - top.a),
    a: 1
  })
  const lum = c => {
    const f = v => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }
  const ratio = (a, b) => { const la = lum(a); const lb = lum(b); const hi = Math.max(la, lb); const lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05) }
  const dist = (a, b) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b)

  /** First opaque ancestor background, with every translucent layer composited. */
  function effectiveBg(el) {
    const layers = []
    let node = el
    while (node && node.nodeType === 1) {
      const c = parseColor(getComputedStyle(node).backgroundColor)
      if (c && c.a > 0) {
        layers.push(c)
        if (c.a >= 0.999) break
      }
      node = node.parentElement
    }
    let base = layers.length && layers[layers.length - 1].a >= 0.999
      ? layers.pop()
      : (parseColor(getComputedStyle(document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 })
    while (layers.length) base = over(layers.pop(), base)
    return base
  }

  // Resolve every candidate token in THIS page (inline seeds + host ladder).
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;left:-9999px;top:0;'
  document.body.appendChild(probe)
  const tokenColors = {}
  for (const name of TOKENS) {
    probe.style.color = `var(${name})`
    const c = parseColor(getComputedStyle(probe).color)
    if (c) tokenColors[name] = c
  }
  probe.remove()

  const docs = [document]
  for (const frame of document.querySelectorAll('iframe')) {
    try {
      const d = frame.contentDocument
      if (d && d.querySelector('[data-plugin-root]')) docs.push(d)
    } catch { /* cross-origin frame: not part of the plugin */ }
  }

  const nodes = []
  const surfaceCounts = {}
  for (const doc of docs) {
    const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
    let textNode
    while ((textNode = walker.nextNode())) {
      const raw = textNode.nodeValue || ''
      if (!raw.trim()) continue
      const el = textNode.parentElement
      if (!el || !el.closest('[data-plugin-root]')) continue
      if (el.closest('script,style,template,[aria-hidden="true"]')) continue
      const cs = doc.defaultView.getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue
      if (el.getClientRects().length === 0) continue

      const fg = parseColor(cs.color)
      if (!fg) continue
      const bg = effectiveBg(el)
      const fgOn = over(fg, bg)
      const r = ratio(fgOn, bg)
      const size = parseFloat(cs.fontSize)
      const weight = parseInt(cs.fontWeight, 10) || 400
      const large = size >= 24 || (size >= 18.66 && weight >= 700)
      const bar = large ? 3 : 4.5

      // Attribute the color to the token the plugin asked for.
      const hints = `${el.className || ''} ${el.getAttribute('style') || ''}`
      const candidates = [...new Set((hints.match(/--[a-z][a-z0-9-]+/gi) || []).map(s => s.toLowerCase()))]
      let token = null; let best = 4
      for (const name of candidates.concat(TOKENS)) {
        const tc = tokenColors[name]
        if (!tc) continue
        const d = dist(over(fg, bg), over(tc, bg))
        if (d < best) { best = d; token = name }
      }
      if (!token) token = candidates[0] || 'computed/inherited'

      const primary = tokenColors['--ui-text-primary']
      const tertiary = tokenColors['--ui-text-tertiary']
      const secondary = tokenColors['--ui-text-secondary']
      const baseline = primary ? ratio(over(primary, bg), bg) : null
      const tertiaryRatio = tertiary ? ratio(over(tertiary, bg), bg) : null
      const secondaryRatio = secondary ? ratio(over(secondary, bg), bg) : null
      const FLOOR = 3
      const underTertiaryFloor = tertiaryRatio !== null && tertiaryRatio < FLOOR
      const floorBaselineRatio = underTertiaryFloor ? secondaryRatio : tertiaryRatio
      const fail = r < bar
      const fainterThanTertiary = tertiaryRatio !== null && r < tertiaryRatio - 0.05
      const belowFloor = r < FLOOR
      const fainterThanFloorBaseline = floorBaselineRatio !== null && r < floorBaselineRatio - 0.05
      const floorFault = belowFloor && fainterThanFloorBaseline
      const themeFault = fail && !fainterThanTertiary && !floorFault && tertiaryRatio !== null && tertiaryRatio < 4.5
      const root = el.closest('[data-plugin-root]')
      const surface = `${doc === document ? '' : 'error/'}${root ? root.getAttribute('data-plugin-root') : '?'}`
      surfaceCounts[surface] = (surfaceCounts[surface] || 0) + 1

      nodes.push({
        text: raw.trim().replace(/\s+/g, ' ').slice(0, 110),
        surface, token, ratio: +r.toFixed(2), bar, large,
        baseline: baseline === null ? null : +baseline.toFixed(2),
        tertiaryRatio: tertiaryRatio === null ? null : +tertiaryRatio.toFixed(2),
        floorBaselineRatio: floorBaselineRatio === null ? null : +floorBaselineRatio.toFixed(2),
        fail, fainterThanTertiary, belowFloor, floorFault, themeFault,
        className: String(el.className || '').slice(0, 100),
        fontSize: size, weight
      })
    }
  }
  const chipText = docs.map(doc => [...doc.querySelectorAll('[data-plugin-root="chips"]')].map(el => el.textContent || '').join(' ')).join(' ')
  const body = parseColor(getComputedStyle(document.body).color)
  const bodyBg = effectiveBg(document.body)
  const primary = tokenColors['--ui-text-primary']
  const primaryRatio = (body && primary) ? +ratio(over(primary, bodyBg), bodyBg).toFixed(2) : null
  return {
    variant: document.documentElement.dataset.previewVariant || null,
    renderedMode: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    primaryRatio,
    surfaceCounts,
    chips: {
      deepseek: /DeepSeek/.test(chipText),
      go: /Go/.test(chipText),
      session: /[—$~]/.test(chipText)
    },
    nodes
  }
}

function summarize(theme, audits) {
  const nodes = audits.flatMap(a => a.nodes)
  const offenders = []
  const seen = new Set()
  for (const n of nodes) {
    if (n.ratio >= n.bar) continue
    const key = `${n.surface}|${n.text}|${n.token}|${n.ratio}|${n.bar}`
    if (seen.has(key)) continue
    seen.add(key)
    offenders.push(n)
  }
  offenders.sort((a, b) => a.ratio - b.ratio)
  const minRatio = nodes.length ? Math.min(...nodes.map(n => n.ratio)) : null
  return {
    theme: theme.name, label: theme.label, kind: theme.kind,
    variants: audits.map(a => ({
      key: a.variant, renderedMode: a.renderedMode, primaryRatio: a.primaryRatio,
      nodeCount: a.nodes.length, surfaceCounts: a.surfaceCounts, chips: a.chips
    })),
    nodeCount: nodes.length,
    minRatio,
    bodyUnder45: nodes.filter(n => !n.large && n.ratio < 4.5).length,
    largeUnder3: nodes.filter(n => n.large && n.ratio < 3).length,
    under45: nodes.filter(n => n.ratio < 4.5).length,
    under3: nodes.filter(n => n.ratio < 3).length,
    floorFaults: offenders.filter(n => n.floorFault),
    pluginFaults: offenders.filter(n => !n.themeFault),
    themeFaults: offenders.filter(n => n.themeFault),
    offenders
  }
}

async function main() {
  const browser = await launchChromium()
  const { send } = browser
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false })

  const results = []
  try {
    for (const theme of THEMES) {
      const audits = []
      for (const variant of theme.variants) {
        const q = new URLSearchParams({ theme: theme.name, mode: variant.requestedMode, surface: 'gallery' })
        await send('Page.navigate', { url: `${PREVIEW}?${q}` })
        const deadline = Date.now() + 20000
        let ready = false
        while (Date.now() < deadline) {
          const check = await send('Runtime.evaluate', {
            expression: `window.__PREVIEW_READY === true && !!document.querySelector('[data-plugin-root]') && !!document.querySelector('#page-host').firstChild`,
            returnByValue: true
          })
          if (check.result?.result?.value === true) { ready = true; break }
          await sleep(120)
        }
        if (!ready) throw new Error(`preview never became ready: ${theme.name}/${variant.key}`)
        await sleep(250) // let React effects and the error iframe settle

        const res = await send('Runtime.evaluate', {
          expression: `(${auditInPage.toString()})()`, returnByValue: true, awaitPromise: true
        })
        if (res.result?.exceptionDetails) {
          throw new Error(`audit failed for ${theme.name}: ${JSON.stringify(res.result.exceptionDetails)}`)
        }
        const audit = res.result.result.value
        const missingSurfaces = REQUIRED_SURFACES.filter(s => !(audit.surfaceCounts?.[s] > 0))
        if (missingSurfaces.length) {
          throw new Error(`coverage check failed for ${variant.key}: missing surfaces ${missingSurfaces.join(', ')}`)
        }
        if (!audit.chips?.deepseek || !audit.chips?.go || !audit.chips?.session) {
          throw new Error(`coverage check failed for ${variant.key}: missing chips ${JSON.stringify(audit.chips)}`)
        }
        if (audit.nodes.length < MIN_NODES) {
          throw new Error(`coverage check failed for ${variant.key}: only ${audit.nodes.length} text nodes (min ${MIN_NODES})`)
        }
        audits.push(audit)

        if (makeScreens && variant === theme.variants[theme.variants.length - 1]) {
          const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: false })
          const tmp = path.join(OUT_DIR, '__current.png')
          fs.writeFileSync(tmp, Buffer.from(shot.result.data, 'base64'))
          fs.copyFileSync(tmp, path.join(OUT_DIR, `${theme.name}.png`)) // own name, right away
          fs.rmSync(tmp)
        }
      }
      const summary = summarize(theme, audits)
      results.push(summary)
      console.log(
        `${theme.name.padEnd(16)} min ${String(summary.minRatio).padStart(5)}:1  ` +
        `body<4.5 ${String(summary.bodyUnder45).padStart(3)}  large<3 ${String(summary.largeUnder3).padStart(3)}  ` +
        `plugin-fail ${String(summary.pluginFaults.length).padStart(3)}  theme-fail ${String(summary.themeFaults.length).padStart(3)}`
      )
      for (const n of summary.offenders.slice(0, 12)) {
        console.log(`    ${n.ratio.toFixed(2)}:1 ${n.large ? 'L' : 'B'} ${n.token.padEnd(28)} ${JSON.stringify(n.text)} [${n.surface}]${n.themeFault ? ' THEME' : ' PLUGIN'}`)
      }
      if (summary.offenders.length > 12) console.log(`    … ${summary.offenders.length - 12} more (see audit.json)`)
    }
  } finally {
    browser.close()
  }

  fs.writeFileSync(path.join(OUT_DIR, 'audit.json'), JSON.stringify(results, null, 2))
  const pluginFails = results.reduce((n, r) => n + r.pluginFaults.length, 0)
  const themeFails = results.reduce((n, r) => n + r.themeFaults.length, 0)
  console.log(`\n${results.length} themes · ${pluginFails} plugin-choice failures · ${themeFails} theme-owned failures`)
  console.log(`report: ${OUT_DIR}`)
  process.exitCode = pluginFails > 0 ? 1 : 0
}

main().catch(err => { console.error(err); process.exitCode = 1 })
