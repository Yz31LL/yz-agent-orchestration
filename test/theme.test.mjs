// Tests for the one theme toggle in public/theme.js (spec 5). The file is a
// browser script loaded in <head>; it runs here in a vm context with a stub
// document, matchMedia and localStorage, so a throwing storage can be pinned.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, '..', 'public', 'theme.js'), 'utf8')

/** Loads theme.js against a fresh stub page. `systemDark` is the OS preference, `reduced` its reduced-motion setting, `vt` adds document.startViewTransition. */
function load({ storage, systemDark = false, reduced = false, vt = false } = {}) {
  const documentElement = { dataset: {}, classList: { add() {}, remove() {} } }
  const transitions = []
  const document = { documentElement, addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] }
  if (vt) document.startViewTransition = fn => { transitions.push(fn); fn(); return { finished: Promise.resolve() } }
  const matchMedia = q => ({ matches: q.includes('reduced-motion') ? reduced : systemDark, addEventListener() {} })
  const window = { matchMedia }
  const ctx = { window, document, localStorage: storage, setTimeout: () => 0 }
  vm.runInNewContext(SRC, ctx)
  return { Theme: window.Theme, root: documentElement, transitions }
}

const memory = (init = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }
}
const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }

// ═══ the rail button: one click, the other theme ═══

// Regression: the button stepped light, dark, system. On "system" with a light computer the first click went to
// "light", which looked the same, so going from light to dark took two clicks.
test('regression: one click always shows the other theme, from system on a light computer straight to dark', () => {
  const storage = memory()
  const { Theme, root } = load({ storage, systemDark: false })
  assert.equal(Theme.get(), 'system')
  Theme.flip()
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(Theme.get(), 'dark')
  Theme.flip()
  assert.equal(root.dataset.theme, 'light')
  assert.equal(Theme.get(), 'light')
})

test('from system on a dark computer, one click goes to light', () => {
  const { Theme, root } = load({ storage: memory(), systemDark: true })
  Theme.flip()
  assert.equal(root.dataset.theme, 'light')
})

// ═══ the switch: one cross-fade of the whole page ═══

// Regression: every element faded its own colours, so SVG lines, shadows and mixed colours snapped while the rest faded.
test('regression: a switch is one view transition of the whole page when the browser has it', () => {
  const { Theme, root, transitions } = load({ storage: memory(), vt: true })
  Theme.set('dark')
  assert.equal(transitions.length, 1)
  assert.equal(root.dataset.theme, 'dark')
})

test('with reduced motion, or no view transitions, the theme switches at once', () => {
  const calm = load({ storage: memory(), vt: true, reduced: true })
  calm.Theme.set('dark')
  assert.equal(calm.transitions.length, 0)
  assert.equal(calm.root.dataset.theme, 'dark')
  const old = load({ storage: memory() })
  old.Theme.set('dark')
  assert.equal(old.root.dataset.theme, 'dark')
})

test('the old per-element colour fade is gone', () => {
  assert.doesNotMatch(SRC, /theme-fade/)
  const css = fs.readFileSync(path.join(HERE, '..', 'public', 'styles.css'), 'utf8')
  assert.doesNotMatch(css, /theme-fade/)
})

// ═══ storage ═══

test('set dark still applies the theme when setItem throws', () => {
  const { Theme, root } = load({ storage: { ...memory(), setItem() { throw new Error('quota') } } })
  Theme.set('dark')
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(Theme.get(), 'dark')
})

test('a storage that throws on read leaves the system default', () => {
  const { Theme, root } = load({ storage: throwing, systemDark: true })
  assert.equal(Theme.get(), 'system')
  assert.equal(root.dataset.theme, 'dark')
})

test('the choice is kept under the theme key, and system removes it', () => {
  const storage = memory()
  const { Theme } = load({ storage })
  Theme.set('light')
  assert.equal(storage.m.get('theme'), 'light')
  Theme.set('system')
  assert.equal(storage.m.has('theme'), false)
})

test('system follows the OS: a light OS gives light', () => {
  const { root } = load({ storage: memory(), systemDark: false })
  assert.equal(root.dataset.theme, 'light')
})
