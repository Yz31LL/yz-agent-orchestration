// Tests for the space above Home's first zone (public/styles.css and public/index.html).
// Regression, 2026-12-24: the line `Nothing needs you right now.` touched the Agents heading under it. The 32 px
// before the first zone was given by rules of the shape `#homeHuman:not([hidden]) + .home-zone`, each needing its
// strip to be the zone's DIRECT neighbour. Every feature that put another strip between them (finished outputs,
// alerts, pull requests, Master's insight) broke the rule of the one before it, so only the last strip still worked.
// Now ONE rule gives the space after any strip that shows, wherever it sits.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = f => fs.readFileSync(path.join(HERE, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n')

/** The strips index.html puts above Home's first zone, but for Since you were away (it keeps its own space below). */
function strips() {
  const html = read('index.html')
  const head = html.slice(html.indexOf('<section id="home"'), html.indexOf('<div class="home-zone">'))
  return [...head.matchAll(/<div id="(home[A-Za-z]+)"/g)].map(m => m[1]).filter(id => id !== 'homeSince')
}

test('a strip that shows above the first zone keeps 32 px before it, whichever strips sit between', () => {
  const ids = strips()
  assert.ok(ids.length >= 5, ids.join(' '))
  const rule = read('styles.css').match(/#home > :is\(([^)]*)\):not\(\[hidden\]\) ~ \.home-zone \{ margin-top: 32px; \}/)
  assert.ok(rule, 'one rule, by a general sibling, so a hidden strip between them changes nothing')
  // a strip added to index.html later must be named in the rule, or it would touch the heading as the banner did
  assert.deepEqual(rule[1].split(',').map(s => s.trim()).sort(), ids.map(id => `#${id}`).sort())
})

test('no rule left that needs a strip to be the direct neighbour of the zone', () => {
  for (const f of ['styles.css', 'completed.css', 'insight.css', 'predict.css', 'prlist.css', 'human.css']) {
    assert.doesNotMatch(read(f), /#home[A-Za-z]+[^{},]*\+ \.home-zone/, f)
  }
})

test('the zones keep 32 px between each other, and Since you were away its own 32 px below', () => {
  const css = read('styles.css')
  assert.match(css, /\.home-zone \+ \.home-zone,/)
  assert.match(css, /#homeSince:not\(:empty\) \{ margin-bottom: 32px; \}/)
})
