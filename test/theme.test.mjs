// Tests for the theme in public/theme.js (spec 5). The file is a browser script
// loaded in <head>; it runs here in a vm context with a stub document, matchMedia
// and localStorage, so a throwing storage can be pinned. Since 2026-12-24 the
// choice is made on the Settings page (three buttons marked data-theme-choice)
// or in the Ctrl K palette; the rail no longer has a theme button.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = fs.readFileSync(path.join(HERE, '..', 'public', 'theme.js'), 'utf8')

/** One Settings button as theme.js sees it: its choice, and the pressed state it was last given. */
const choiceButton = choice => ({ dataset: { themeChoice: choice }, pressed: null, setAttribute(k, v) { if (k === 'aria-pressed') this.pressed = v } })

/** Loads theme.js against a fresh stub page. `systemDark` is the OS preference; `buttons` the Settings page's three. */
function load({ storage, systemDark = false, buttons = [] } = {}) {
  const documentElement = { dataset: {}, classList: { add() {}, remove() {} } }
  const handlers = {}
  const document = {
    documentElement,
    addEventListener(type, fn) { (handlers[type] ||= []).push(fn) },
    getElementById: () => null,
    querySelectorAll: sel => (sel === '[data-theme-choice]' ? buttons : []),
  }
  const window = { matchMedia: () => ({ matches: systemDark, addEventListener() {} }) }
  const ctx = { window, document, localStorage: storage, setTimeout: () => 0 }
  vm.runInNewContext(SRC, ctx)
  /** Run the page's listeners of one type, as the browser would. */
  const fire = (type, event) => { for (const fn of [...(handlers[type] || [])]) fn(event) }
  return { Theme: window.Theme, root: documentElement, fire }
}

const memory = (init = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }
}
const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }

// ═══ the three choices ═══

test('set takes light, dark and system, and refuses anything else', () => {
  const { Theme, root } = load({ storage: memory(), systemDark: true })
  Theme.set('light')
  assert.equal(Theme.get(), 'light')
  assert.equal(root.dataset.theme, 'light')
  for (const odd of ['sepia', '', null, undefined, 7]) Theme.set(odd)
  assert.equal(Theme.get(), 'light')
  Theme.set('system')
  assert.equal(root.dataset.theme, 'dark', 'system follows a dark computer')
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

// ═══ the three buttons on the Settings page ═══

test('the button of the current choice is pressed, and a change moves the mark', () => {
  const buttons = ['light', 'dark', 'system'].map(choiceButton)
  const { Theme } = load({ storage: memory({ theme: 'dark' }), buttons })
  assert.deepEqual(buttons.map(b => b.pressed), ['false', 'true', 'false'])
  Theme.set('system')
  assert.deepEqual(buttons.map(b => b.pressed), ['false', 'false', 'true'])
})

test('a click on one of the buttons sets that theme; a click anywhere else, or on an unknown choice, changes nothing', () => {
  const storage = memory()
  const { Theme, root, fire } = load({ storage })
  fire('DOMContentLoaded', {})
  const on = choice => ({ target: { closest: sel => (sel === '[data-theme-choice]' && choice !== null ? { dataset: { themeChoice: choice } } : null) } })
  fire('click', on('dark'))
  assert.equal(Theme.get(), 'dark')
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(storage.m.get('theme'), 'dark')
  fire('click', on(null))
  fire('click', on('sepia'))
  fire('click', { target: {} })
  assert.equal(Theme.get(), 'dark')
  fire('click', on('light'))
  assert.equal(Theme.get(), 'light')
})

test('theme.js no longer wires a rail button, and keeps no one-click cycle', () => {
  assert.doesNotMatch(SRC, /getElementById\('themeToggle'\)|#themeToggle/)
  const { Theme } = load({ storage: memory() })
  assert.deepEqual(Object.keys(Theme).sort(), ['get', 'set'])
})
