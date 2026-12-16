// Lightweight offline CJS-to-ESM bridge for real React 19 in verify/preview.html.
// Loads the local React 19 production bundles from verify/react-tier/node_modules.

const BASE = new URL('./react-tier/node_modules/', import.meta.url)

async function loadCjs(relPath, deps) {
  const res = await fetch(new URL(relPath, BASE))
  if (!res.ok) throw new Error('Failed to load ' + relPath + ': HTTP ' + res.status)
  const code = await res.text()
  const mod = { exports: {} }
  const req = id => {
    if (deps && Object.prototype.hasOwnProperty.call(deps, id)) return deps[id]
    throw new Error('Unexpected require(' + id + ') in ' + relPath)
  }
  const proc = { env: { NODE_ENV: 'production' } }
  const fn = new Function('exports', 'module', 'require', 'process', code)
  fn(mod.exports, mod, req, proc)
  return mod.exports
}

const scheduler = await loadCjs('scheduler/cjs/scheduler.production.js', {})
const React = await loadCjs('react/cjs/react.production.js', { scheduler })
const JsxRuntime = await loadCjs('react/cjs/react-jsx-runtime.production.js', { react: React })
const ReactDOM = await loadCjs('react-dom/cjs/react-dom.production.js', { react: React, scheduler })
const ReactDOMClient = await loadCjs('react-dom/cjs/react-dom-client.production.js', {
  react: React,
  'react-dom': ReactDOM,
  scheduler
})

export default React
export const createElement = React.createElement
export const Fragment = React.Fragment
export const createContext = React.createContext
export const useContext = React.useContext
export const useEffect = React.useEffect
export const useState = React.useState
export const useSyncExternalStore = React.useSyncExternalStore
export const jsx = JsxRuntime.jsx
export const jsxs = JsxRuntime.jsxs
export const createRoot = ReactDOMClient.createRoot
