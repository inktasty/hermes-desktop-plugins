import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const STUBS = path.resolve(HERE, '../../verify/node_modules')

const MAP = {
  '@hermes/plugin-sdk': pathToFileURL(path.join(STUBS, '@hermes/plugin-sdk/index.js')).href,
  react: pathToFileURL(path.join(STUBS, 'react/index.js')).href,
  'react/jsx-runtime': pathToFileURL(path.join(STUBS, 'react/jsx-runtime.js')).href
}

export async function resolve(specifier, context, nextResolve) {
  if (Object.prototype.hasOwnProperty.call(MAP, specifier)) {
    return { url: MAP[specifier], shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
