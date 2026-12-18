// Tests for the solo half of flows.mjs: a flow with a `solo` field is one the dashboard's watcher wrote for a
// session working alone (solo-flow.mjs). The store validates the field, listFlows skips such a flow unless asked
// (so no orchestration reader ever sees one), and a solo flow's status change is not noted for Home.
// FACTORY_DATA_DIR points at a fresh temp folder BEFORE the import.

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.dirname(HERE)
process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'flows-solo-test-'))
const F = await import('../flows.mjs')
const { readFlowsPrev } = await import('../since-store.mjs')
after(() => fs.rmSync(F.DATA_DIR, { recursive: true, force: true }))

const T = '2026-12-18T07:00:00.000Z'
const soloField = (extra = {}) => ({ task: 'FLIN-1', sessions: { 's-1': { readTo: T } }, lastAt: T, folded: 0, seq: 1, live: 'working', ...extra })
const flow = (id, extra = {}) => ({
  id, title: 'A task', agent: 'Solo', tickets: [], status: 'open', why: '', createdAt: T, updatedAt: T,
  nodes: [{ id: 'n1', type: 'step', title: 'Explored', status: 'doing' }], ...extra,
})

test('a good solo field is valid', () => {
  assert.deepEqual(F.validateFlow(flow('solo-a', { solo: soloField() })), [])
})

test('each bad part of a solo field is named', () => {
  const bad = extra => F.validateFlow(flow('solo-a', { solo: soloField(extra) })).join('\n')
  assert.match(bad({ task: '' }), /solo\.task must be non-empty text/)
  assert.match(bad({ sessions: [] }), /solo\.sessions must be a JSON object/)
  assert.match(bad({ sessions: { 's-1': { readTo: 'soon' } } }), /solo\.sessions\.s-1\.readTo must be a time/)
  assert.match(bad({ lastAt: 5 }), /solo\.lastAt must be a time/)
  assert.match(bad({ folded: -1 }), /solo\.folded must be a whole number, 0 or more/)
  assert.match(bad({ seq: 1.5 }), /solo\.seq must be a whole number, 0 or more/)
  assert.match(bad({ live: 'busy' }), /solo\.live must be one of working, quiet, waiting, idle/)
  assert.match(F.validateFlow(flow('solo-a', { solo: 'yes' })).join('\n'), /solo must be a JSON object/)
})

test('listFlows skips solo flows by default, lists only them with solo: true, and both with any', () => {
  F.writeFlow(flow('orchestrated-one'))
  F.writeFlow(flow('solo-one', { solo: soloField() }))
  const ids = opts => F.listFlows(opts).flows.map(f => f.id).sort()
  assert.deepEqual(ids(), ['orchestrated-one'])
  assert.deepEqual(ids({ solo: true }), ['solo-one'])
  assert.deepEqual(ids({ solo: 'any' }), ['orchestrated-one', 'solo-one'])
})

test('an archived solo flow follows both filters', () => {
  F.writeFlow(flow('solo-put-away', { solo: soloField(), archivedAt: T }))
  const ids = opts => F.listFlows(opts).flows.map(f => f.id).sort()
  assert.deepEqual(ids({ archived: true }), [])
  assert.deepEqual(ids({ archived: true, solo: true }), ['solo-put-away'])
})

test('the Archived count follows the solo selection, so it never counts a flow the list will not show', () => {
  // measured as the difference before and after, so flows earlier tests wrote do not matter
  const count = opts => { const tally = {}; F.listFlows(opts, tally); return tally.archived }
  const before = { mine: count({}), solo: count({ solo: true }), any: count({ solo: 'any' }) }
  F.writeFlow(flow('solo-tally-away', { solo: soloField(), archivedAt: T }))
  F.writeFlow(flow('orchestrated-tally-away', { archivedAt: T }))
  assert.equal(count({}) - before.mine, 1)
  assert.equal(count({ solo: true }) - before.solo, 1)
  assert.equal(count({ solo: 'any' }) - before.any, 2)
})

test('a solo flow that changes status is not noted for the Since you were away card', () => {
  F.writeFlow(flow('solo-two', { solo: soloField() }))
  F.writeFlow(flow('solo-two', { solo: soloField(), status: 'done' }))
  assert.equal(Object.hasOwn(readFlowsPrev(), 'solo-two'), false)
  F.writeFlow(flow('orchestrated-two'))
  F.writeFlow(flow('orchestrated-two', { status: 'done' }))
  assert.equal(Object.hasOwn(readFlowsPrev(), 'orchestrated-two'), true)
})

test('GUARD: only the allow list asks listFlows for solo flows', () => {
  // ⚠️ About 50 modules read the flow store. One that asks for solo flows would treat a session working alone as
  // orchestration work (a box on the Agents diagram, a QA round, a model call per flow). Add a file here only when
  // it is a page or route that SHOWS solo flows, or the watcher that writes them.
  const ALLOWED = new Set(['solo-watch.mjs', 'factory-routes.mjs', 'trash-routes.mjs'])
  const asks = /(?<!function )listFlows\(\s*\{[^}]*\bsolo\b/ // a call that passes solo; never the definition in flows.mjs
  const files = [...fs.readdirSync(ROOT).filter(f => f.endsWith('.mjs')), ...fs.readdirSync(path.join(ROOT, 'tools')).filter(f => f.endsWith('.mjs')).map(f => `tools/${f}`)]
  const offenders = files.filter(f => asks.test(fs.readFileSync(path.join(ROOT, f), 'utf8')) && !ALLOWED.has(f))
  assert.deepEqual(offenders, [])
})

test('GUARD: only the allow list reads flow files around listFlows, and each one skips solo flows', () => {
  // listFlowIds + readFlow reaches every file, solo flows too, without the one rule in listFlows. A new caller must
  // skip a flow with a solo field (a one-line check, naming the solo spec) or never read a flow body, then go here.
  const ALLOWED = new Map([
    ['flows.mjs', 'defines it; listFlows, its one reader there, applies the solo rule itself'],
    ['predict-routes.mjs', 'storedFlows skips a flow with a solo field (no stuck alerts, history or tokens for one)'],
    ['relay.mjs', 'the startup sweep skips a flow with a solo field'],
    ['qa-rework.mjs', 'noticeReworks skips a flow with a solo field'],
    ['tools/insight-cli.mjs', 'reads ids only, to check a suggestion names a flow that exists; never a flow body'],
  ])
  const calls = /(?<!function )listFlowIds\(/
  const files = [...fs.readdirSync(ROOT).filter(f => f.endsWith('.mjs')), ...fs.readdirSync(path.join(ROOT, 'tools')).filter(f => f.endsWith('.mjs')).map(f => `tools/${f}`)]
  const offenders = files.filter(f => calls.test(fs.readFileSync(path.join(ROOT, f), 'utf8')) && !ALLOWED.has(f))
  assert.deepEqual(offenders, [])
})

const { runFlow, SOLO_FLOW, SOLO_ID } = await import('../tools/flow-cli.mjs')

test('every flow command that names a solo flow is refused in one line, and the file is untouched', () => {
  F.writeFlow(flow('solo-three', { solo: soloField() }))
  const before = fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-three.json'), 'utf8')
  for (const argv of [['step', 'solo-three', 'Do a thing'], ['say', 'solo-three', 'Did a thing'], ['status', 'solo-three', 'done'], ['show', 'solo-three']]) {
    const res = runFlow(argv, { by: 'Agent 3', cwd: os.tmpdir() })
    assert.equal(res.code, 1, argv.join(' '))
    assert.equal(res.out, SOLO_FLOW('solo-three'), argv.join(' '))
  }
  assert.equal(fs.readFileSync(path.join(F.FLOWS_DIR, 'solo-three.json'), 'utf8'), before)
})

test('flow write cannot replace a solo flow either', () => {
  const file = path.join(os.tmpdir(), `solo-write-${process.pid}.json`)
  fs.writeFileSync(file, JSON.stringify(flow('solo-three', { title: 'Taken over' })))
  const res = runFlow(['write', file], { by: 'Agent 3', cwd: os.tmpdir() })
  fs.rmSync(file, { force: true })
  assert.equal(res.code, 1)
  assert.equal(res.out, SOLO_FLOW('solo-three'))
  assert.equal(F.readFlow('solo-three').title, 'A task')
})

/** Write `content` to a temp file and run `flow write` on it. */
const writeVia = (name, content) => {
  const file = path.join(os.tmpdir(), `${name}-${process.pid}.json`)
  fs.writeFileSync(file, JSON.stringify(content))
  try {
    return runFlow(['write', file], { by: 'Agent 3', cwd: os.tmpdir() })
  } finally {
    fs.rmSync(file, { force: true })
  }
}

test('flow write cannot turn an ordinary flow into a solo one: it stays as it was and stays on the board', () => {
  F.writeFlow(flow('orchestrated-four'))
  const before = fs.readFileSync(path.join(F.FLOWS_DIR, 'orchestrated-four.json'), 'utf8')
  const res = writeVia('orchestrated-four', flow('orchestrated-four', { solo: soloField() }))
  assert.equal(res.code, 1)
  assert.equal(res.out, SOLO_FLOW('orchestrated-four'))
  assert.equal(fs.readFileSync(path.join(F.FLOWS_DIR, 'orchestrated-four.json'), 'utf8'), before)
  assert.ok(F.listFlows().flows.some(f => f.id === 'orchestrated-four'))
})

test('flow write cannot make a new flow that carries a solo field', () => {
  const res = writeVia('brand-new-solo', flow('brand-new-solo', { solo: soloField(), route: { type: 'build' } }))
  assert.equal(res.code, 1)
  assert.equal(res.out, SOLO_FLOW('brand-new-solo'))
  assert.equal(fs.existsSync(path.join(F.FLOWS_DIR, 'brand-new-solo.json')), false)
})

test('flow new cannot take an id from the solo- space the dashboard keeps for its walkthroughs', () => {
  const res = runFlow(['new', 'solo-x', 'Real work', '--type', 'build'], { by: 'Agent 3', cwd: os.tmpdir() })
  assert.equal(res.code, 1)
  assert.equal(res.out, SOLO_ID('solo-x'))
  assert.equal(fs.existsSync(path.join(F.FLOWS_DIR, 'solo-x.json')), false)
})

test('flow write cannot make a new flow in the solo- space either', () => {
  const res = writeVia('solo-y', flow('solo-y', { route: { type: 'build' } }))
  assert.equal(res.code, 1)
  assert.equal(res.out, SOLO_ID('solo-y'))
  assert.equal(fs.existsSync(path.join(F.FLOWS_DIR, 'solo-y.json')), false)
})

test('an ordinary flow that already lives under a solo- id keeps working', () => {
  F.writeFlow(flow('solo-old'))
  const res = writeVia('solo-old', flow('solo-old', { title: 'Still mine' }))
  assert.equal(res.code, 0, res.out)
  assert.equal(F.readFlow('solo-old').title, 'Still mine')
  assert.equal(runFlow(['show', 'solo-old'], { by: 'Agent 3', cwd: os.tmpdir() }).code, 0)
})

test('a command on an orchestrated flow is not refused as solo', () => {
  F.writeFlow(flow('orchestrated-three'))
  assert.notEqual(runFlow(['show', 'orchestrated-three'], { by: 'Agent 3', cwd: os.tmpdir() }).out, SOLO_FLOW('orchestrated-three'))
})
