// Browser stub for @hermes/plugin-sdk used by verify/preview.html.
import React, { createContext, useContext, useSyncExternalStore } from 'react'

export function atom(initial) {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value,
    set(next) {
      value = next
      listeners.forEach(fn => fn(next))
    },
    listen(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    }
  }
}

export const computed = (source, fn) => {
  const out = atom(fn(source ? source.get() : undefined))
  if (source && source.listen) source.listen(() => out.set(fn(source.get())))
  return out
}

export const useValue = store => useSyncExternalStore(store.listen, store.get, store.get)

let rpcImpl = async () => ({})
export const setRpc = fn => { rpcImpl = fn }

export const host = {
  state: {
    activeSessionId: atom('demo-session-1'),
    focusedSessionId: atom('demo-session-1'),
    focusedStoredSessionId: atom('demo-session-1'),
    focusedUsage: atom(null),
    model: atom('deepseek/deepseek-v4'),
    gateway: atom('open'),
    profile: atom('default'),
    cwd: atom('/workspace'),
    viewport: atom({ width: 1280, height: 800, narrow: false })
  },
  request: (method, params) => rpcImpl(method, params),
  navigate: path => {
    window.__lastNav = path
  },
  notify: () => {},
  onEvent: () => () => {}
}

export const cn = (...parts) => parts.filter(Boolean).join(' ')
export const haptic = () => {}

export const PALETTE_AREA = 'palette'
export const ROUTES_AREA = 'routes'
export const SIDEBAR_NAV_AREA = 'sidebar.nav'
export const STATUSBAR_AREAS = { left: 'statusBar.left', right: 'statusBar.right' }

const h = React.createElement

export function Badge({ variant = 'default', size = 'xs', title, children }) {
  const styles = {
    success: { background: 'var(--badge-success-bg)', color: 'var(--badge-success-fg)', border: '1px solid var(--badge-success-bd)' },
    warn: { background: 'var(--badge-warn-bg)', color: 'var(--badge-warn-fg)', border: '1px solid var(--badge-warn-bd)' },
    destructive: { background: 'var(--badge-bad-bg)', color: 'var(--badge-bad-fg)', border: '1px solid var(--badge-bad-bd)' },
    outline: { background: 'transparent', color: 'var(--ui-text-secondary)', border: '1px solid var(--ui-stroke-secondary)' },
    none: { background: 'transparent', color: 'var(--ui-text-secondary)', border: '1px solid var(--ui-stroke-tertiary)' }
  }
  const st = styles[variant] || styles.none
  return h('span', {
    title,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      padding: size === 'xs' ? '1px 6px' : '2px 8px',
      borderRadius: '9999px',
      fontSize: '0.6875rem',
      fontWeight: 500,
      lineHeight: 1.3,
      whiteSpace: 'nowrap',
      ...st
    }
  }, children)
}

export function Button({ variant = 'outline', size = 'xs', loading, className, title, onClick, children, ...rest }) {
  const styles = {
    default: { background: 'var(--dt-primary)', color: 'var(--dt-primary-foreground)', border: '0' },
    secondary: { background: 'var(--ui-bg-quaternary)', color: 'var(--ui-text-primary)', border: '0' },
    outline: { background: 'transparent', color: 'var(--ui-text-primary)', border: '1px solid color-mix(in srgb, var(--ui-stroke-secondary) 50%, transparent)' },
    ghost: { background: 'transparent', color: 'var(--ui-text-secondary)', border: '0' },
    link: { background: 'transparent', color: 'var(--dt-primary)', border: '0', padding: 0, textDecoration: 'underline', textUnderlineOffset: '0.15em', textDecorationColor: 'color-mix(in srgb, currentColor 20%, transparent)' },
    text: { background: 'transparent', color: 'var(--dt-muted-foreground)', border: '0', padding: 0 }
  }
  const st = styles[variant] || styles.outline
  const compact = size === 'xs' || size === 'micro' || size === 'inline'
  return h('button', {
    type: 'button',
    title,
    onClick,
    className,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      padding: compact ? (size === 'xs' ? '3px 8px' : '0') : '5px 10px',
      borderRadius: '6px',
      fontSize: '0.72rem',
      fontWeight: 500,
      cursor: 'pointer',
      ...st
    },
    ...rest
  }, loading ? '...' : children)
}

const ICONS = {
  pulse: '◉',
  warning: '▲',
  check: '✓',
  'chevron-down': '▾',
  'chevron-right': '▸'
}

export function Codicon({ name, className, ...rest }) {
  return h('span', {
    className,
    ...rest,
    style: { display: 'inline-block', fontSize: '0.75rem', lineHeight: 1 }
  }, ICONS[name] || '•')
}

export function StatusDot({ tone = 'muted' }) {
  const colors = {
    good: 'var(--dot-good)',
    warn: 'var(--ui-orange)',
    bad: 'var(--ui-red)',
    muted: 'var(--ui-text-quaternary)'
  }
  return h('span', {
    style: {
      display: 'inline-block',
      width: '7px',
      height: '7px',
      borderRadius: '9999px',
      background: colors[tone] || colors.muted,
      flexShrink: 0
    }
  })
}

export function Separator() {
  return h('hr', {
    style: { border: 0, borderTop: '1px solid var(--ui-stroke-tertiary)', margin: 0, width: '100%' }
  })
}

export function Switch({ checked, onCheckedChange, ...rest }) {
  return h('button', {
    type: 'button',
    role: 'switch',
    'aria-checked': Boolean(checked),
    'aria-label': rest['aria-label'],
    onClick: () => onCheckedChange && onCheckedChange(!checked),
    style: {
      position: 'relative',
      width: '28px',
      height: '16px',
      borderRadius: '9999px',
      border: '1px solid var(--ui-stroke-secondary)',
      background: checked ? 'var(--ui-accent)' : 'var(--ui-bg-quaternary)',
      cursor: 'pointer',
      padding: 0,
      flexShrink: 0
    }
  }, h('span', {
    style: {
      position: 'absolute',
      top: '1px',
      left: checked ? '13px' : '1px',
      width: '12px',
      height: '12px',
      borderRadius: '9999px',
      background: '#ffffff',
      transition: 'left 120ms ease'
    }
  }))
}

export function SegmentedControl({ options = [], value, onChange }) {
  return h('div', {
    style: {
      display: 'inline-flex',
      padding: '2px',
      borderRadius: '6px',
      background: 'var(--ui-bg-quaternary)',
      border: '1px solid var(--ui-stroke-tertiary)',
      gap: '2px'
    }
  }, options.map(opt => h('button', {
    key: opt.id,
    type: 'button',
    onClick: () => onChange && onChange(opt.id),
    style: {
      border: 0,
      borderRadius: '4px',
      padding: '2px 7px',
      fontSize: '0.6875rem',
      cursor: 'pointer',
      background: String(opt.id) === String(value) ? 'var(--ui-bg-primary)' : 'transparent',
      color: String(opt.id) === String(value) ? 'var(--foreground)' : 'var(--ui-text-secondary)',
      fontWeight: String(opt.id) === String(value) ? 600 : 400
    }
  }, opt.label)))
}

export function SearchField({ value, onChange, placeholder, ...rest }) {
  return h('input', {
    type: 'search',
    value: value || '',
    placeholder,
    'aria-label': rest['aria-label'],
    onChange: e => onChange && onChange(e.target.value),
    style: {
      padding: '3px 8px',
      borderRadius: '6px',
      border: '1px solid var(--ui-stroke-secondary)',
      background: 'var(--ui-bg-secondary)',
      color: 'var(--foreground)',
      fontSize: '0.72rem',
      width: '150px'
    }
  })
}

export function ToggleRow({ label, description, checked, onChange }) {
  return h('label', {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
      padding: '6px 0',
      cursor: 'pointer'
    }
  },
  h('span', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
    h('span', { style: { fontSize: '0.75rem', color: 'var(--foreground)' } }, label),
    description ? h('span', { style: { fontSize: '0.6875rem', color: 'var(--ui-text-secondary)' } }, description) : null),
  h(Switch, { checked: Boolean(checked), onCheckedChange: on => onChange && onChange(on), 'aria-label': label }))
}

export function ListRow({ title, description, action }) {
  return h('div', {
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
      padding: '6px 0'
    }
  },
  h('span', { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
    h('span', { style: { fontSize: '0.75rem', color: 'var(--foreground)' } }, title),
    description ? h('span', { style: { fontSize: '0.6875rem', color: 'var(--ui-text-secondary)' } }, description) : null),
  action || null)
}

export function EmptyState({ title, description, action }) {
  return h('div', {
    style: {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '8px',
      padding: '24px 0',
      textAlign: 'center'
    }
  },
  title ? h('div', { style: { fontSize: '0.8125rem', fontWeight: 500, color: 'var(--foreground)' } }, title) : null,
  description ? h('div', { style: { fontSize: '0.6875rem', color: 'var(--ui-text-secondary)' } }, description) : null,
  action || null)
}

export function Tip({ label, children }) {
  return h('span', {
    className: 'hdp-tip-wrap',
    'data-tip': label,
    title: label,
    style: { display: 'inline-flex', alignItems: 'center', height: '100%' }
  }, children)
}

const PopCtx = createContext(false)

export function Popover({ open, children }) {
  const forceOpen = typeof window !== 'undefined' && window.__FORCE_POPOVER === true
  return h(PopCtx.Provider, { value: Boolean(open || forceOpen) },
    h('div', { style: { position: 'relative', display: 'inline-flex', alignItems: 'center', height: '100%' } }, children)
  )
}

export function PopoverTrigger({ children }) {
  return children
}

export function PopoverContent({ children, className }) {
  const isOpen = useContext(PopCtx)
  if (!isOpen) return null
  return h('div', {
    className,
    style: {
      position: 'absolute',
      bottom: 'calc(100% + 8px)',
      right: 0,
      width: '19rem',
      padding: '12px',
      borderRadius: '8px',
      background: 'var(--ui-bg-secondary)',
      border: '1px solid var(--ui-stroke-secondary)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
      zIndex: 50,
      fontSize: '0.75rem'
    }
  }, children)
}
