// Tests for lens-cost.mjs: what a project's agents spent, from the token index (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 1, The cost counter). The index itself is
// token-index.mjs, tested on its own; here it is a fake, so no transcript is read.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-cost-test-'))
process.env.FACTORY_DATA_DIR = ROOT
const C = await import('../lens-cost.mjs')
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const NOW = new Date(2026, 11, 23, 12).getTime()
// a vector is [input, output, 5 minute cache writes, 1 hour cache writes, cache reads, replies] (token-usage.mjs)
const M = 1_000_000
const PRICES = { 'model-a': { input: 1, output: 10, cacheWrite: 2, cacheRead: 0.5 }, 'model-free': null }
const files = [
  { sessionId: 's1', days: { '2026-12-23': { 'model-a': [M, M, 0, 0, 0, 1] }, '2026-12-20': { 'model-a-mini': [2 * M, 0, 0, 0, 0, 1] }, '2026-12-16': { 'model-a': [M, 0, 0, 0, 0, 1] } } },
  { sessionId: 's2', days: { '2026-12-23': { 'model-free': [M, M, 0, 0, 0, 1], 'unknown-model': [M, 0, 0, 0, 0, 1] } } },
  { sessionId: 's3' }, null,
]

test('the cache is kept under the data root, apart from every project folder', () => {
  assert.equal(C.CACHE_DIR, path.join(ROOT, 'lens-cache'))
  assert.equal(C.RECOUNT_MS, 60_000)
})

test('agent cost: priced per model over the 7 local days; a model with no price and a day outside the week add nothing', () => {
  const got = C.agentCost(files, PRICES, NOW)
  assert.equal(got.today, 11) // 1 M input at 1 and 1 M output at 10
  assert.equal(got.week, 13) // plus 2 M input on the 20th, priced by the longest id it starts with
  assert.deepEqual(C.agentCost([], PRICES, NOW), { today: 0, week: 0 })
  assert.deepEqual(C.agentCost(null, PRICES, NOW), { today: 0, week: 0 })
})

function fakeIndex(log) {
  return opts => {
    const index = { opts, refreshes: 0, building: true, files: [], refresh: async () => { index.refreshes++; log.push(`refresh ${path.basename(opts.file)}`) }, snapshot: () => ({ files: index.files, building: index.building }) }
    log.made.push(index)
    return index
  }
}

test('a project gets ONE index, in the cache folder, recounted at most once a minute', async () => {
  const log = Object.assign([], { made: [] })
  let now = NOW
  const cost = C.makeLensCost({ claudeDirs: ['c:/claude'], now: () => now, makeIndex: fakeIndex(log) })
  const P = { id: 'side', name: 'Side' }
  const first = cost.cost(P, { match: 'side', tokens: { prices: PRICES } })
  assert.deepEqual(first, { today: 0, week: 0, counting: true }) // never waits on a read
  assert.equal(log.made.length, 1)
  assert.deepEqual(log.made[0].opts, { claudeDirs: ['c:/claude'], match: 'side', file: path.join(ROOT, 'lens-cache', 'side-tokens.json') })
  await new Promise(r => setImmediate(r))
  assert.equal(log.made[0].refreshes, 1)
  now += 59_000
  cost.cost(P, { match: 'side', tokens: { prices: PRICES } })
  await new Promise(r => setImmediate(r))
  assert.equal(log.made[0].refreshes, 1) // under a minute: no recount
  now += 1_000
  log.made[0].building = false
  log.made[0].files = files
  assert.deepEqual(cost.cost(P, { match: 'side', tokens: { prices: PRICES } }), { today: 11, week: 13, counting: false })
  await new Promise(r => setImmediate(r))
  assert.equal(log.made[0].refreshes, 2)
  assert.equal(log.made.length, 1)
})

test('recounts run one project at a time', async () => {
  const order = []
  let release
  const gate = new Promise(r => { release = r })
  const makeIndex = opts => ({
    refresh: async () => { order.push(`start ${path.basename(opts.file)}`); if (opts.match === 'one') await gate; order.push(`end ${path.basename(opts.file)}`) },
    snapshot: () => ({ files: [], building: true }),
  })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex })
  cost.cost({ id: 'one', name: 'One' }, { match: 'one' })
  cost.cost({ id: 'two', name: 'Two' }, { match: 'two' })
  await new Promise(r => setImmediate(r))
  assert.deepEqual(order, ['start one-tokens.json'])
  release()
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(order, ['start one-tokens.json', 'end one-tokens.json', 'start two-tokens.json', 'end two-tokens.json'])
})

test('a recount that fails does not stop the next one, and the card keeps its last figures', async () => {
  let calls = 0
  let now = NOW
  const makeIndex = () => ({ refresh: async () => { calls++; throw new Error('disk') }, snapshot: () => ({ files, building: false }) })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => now, makeIndex })
  const P = { id: 'side', name: 'Side' }
  assert.equal(cost.cost(P, { match: 'side', tokens: { prices: PRICES } }).week, 13)
  await new Promise(r => setImmediate(r))
  now += 60_000
  assert.equal(cost.cost(P, { match: 'side', tokens: { prices: PRICES } }).week, 13)
  await new Promise(r => setImmediate(r))
  assert.equal(calls, 2)
})

test('the watched project uses the index the server already keeps: no second index, no second read', () => {
  const log = Object.assign([], { made: [] })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex: fakeIndex(log), watched: () => ({ files, building: false }) })
  assert.deepEqual(cost.cost({ id: 'main', name: 'Main' }, { match: 'main', tokens: { prices: PRICES }, isWatched: true }), { today: 11, week: 13, counting: false })
  assert.equal(log.made.length, 0)
})

test('a project with no way to find its sessions costs nothing, and a bad id is refused: never a match on every folder', () => {
  const log = Object.assign([], { made: [] })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex: fakeIndex(log) })
  assert.deepEqual(cost.cost({ id: 'side', name: 'Side' }, { match: '' }), { today: 0, week: 0, counting: false })
  assert.equal(cost.cost({ id: '../x', name: 'X' }, { match: 'x' }), null)
  assert.equal(log.made.length, 0)
})

test('a changed match makes a fresh index, and forget drops a removed project', () => {
  const log = Object.assign([], { made: [] })
  const cost = C.makeLensCost({ claudeDirs: [], now: () => NOW, makeIndex: fakeIndex(log) })
  const P = { id: 'side', name: 'Side' }
  cost.cost(P, { match: 'side' })
  cost.cost(P, { match: 'side-renamed' })
  assert.equal(log.made.length, 2)
  cost.forget('side')
  cost.cost(P, { match: 'side-renamed' })
  assert.equal(log.made.length, 3)
})
