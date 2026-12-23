// Tests for `flow page` (tools/page-cli.mjs, behind tools/flow-cli.mjs): storing, replacing and clearing a flow's
// page, each refusal with its line, and the warning for web addresses. FACTORY_DATA_DIR points at a fresh temp
// folder BEFORE the imports, so no test ever touches the real data/ folder.

import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.FACTORY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'page-cli-test-'))
const F = await import('../flows.mjs')
const P = await import('../flow-page.mjs')
const T = await import('../trash.mjs')
const { runFlow, USAGE, NO_NAME, TRASHED, SOLO_FLOW } = await import('../tools/flow-cli.mjs')
after(() => fs.rmSync(F.DATA_DIR, { recursive: true, force: true }))

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'page-cli-work-'))
after(() => fs.rmSync(WORK, { recursive: true, force: true }))
const file = (name, data) => {
  fs.writeFileSync(path.join(WORK, name), data)
  return name // relative: the command resolves it against cwd
}
const run = (...argv) => runFlow(argv, { by: 'Agent 1', cwd: WORK })
const page = id => F.readFlow(id).output?.page
const GOOD = '<!doctype html><title>x</title><p>Hello</p>'
before(() => assert.equal(run('new', 'paged', 'A flow with a page', '--type', 'build').code, 0))

test('page stores the file and sets the record: title, bytes, when and who', () => {
  const r = run('page', 'paged', '--file', file('a.html', GOOD), '--title', '  How it works  ')
  assert.deepEqual(r, { out: `paged: page stored, ${Buffer.byteLength(GOOD)} bytes`, code: 0 })
  const p = page('paged')
  assert.deepEqual({ title: p.title, bytes: p.bytes, by: p.by }, { title: 'How it works', bytes: Buffer.byteLength(GOOD), by: 'Agent 1' })
  assert.ok(!Number.isNaN(Date.parse(p.at)))
  assert.equal(String(P.readPage('paged')), GOOD)
  assert.equal(JSON.stringify(F.readFlow('paged')).includes('Hello'), false, 'the HTML is never in the flow file')
})

test('page again replaces the file and the record', () => {
  const next = '<!doctype html><p>Second</p>'
  assert.equal(run('page', 'paged', '--file', file('b.html', next), '--title', 'Second').code, 0)
  assert.equal(page('paged').title, 'Second')
  assert.equal(String(P.readPage('paged')), next)
  assert.deepEqual(fs.readdirSync(P.PAGES_DIR), ['paged.html'])
})

test('a page that names web addresses is stored, with a warning on stderr that lists them', () => {
  const html = '<!doctype html><script src="https://cdn.example/c.js"></script><img src="//img.example/p.png">'
  const r = run('page', 'paged', '--file', file('web.html', html), '--title', 'With the web')
  assert.equal(r.code, 0)
  assert.equal(r.err, 'Warning: this page names web addresses, and nothing loads from the web in a page: https://cdn.example/c.js, //img.example/p.png. Embed what it needs and run flow page again.')
  assert.equal(String(P.readPage('paged')), html, 'still stored')
})

test('each refusal is one plain line, and nothing is stored', () => {
  const before = String(P.readPage('paged'))
  const at = page('paged').at
  const refused = (argv, line) => {
    const r = run('page', 'paged', ...argv)
    assert.equal(r.code, 1, argv.join(' '))
    if (line instanceof RegExp) assert.match(r.out, line)
    else assert.equal(r.out, line)
  }
  refused([], 'page needs --file <path.html> and --title "<short title>", or --clear')
  refused(['--file', file('c.html', GOOD)], 'page needs --title "<short title>"')
  refused(['--file', 'c.html', '--title', 'x'.repeat(71)], 'the title must be one line of at most 70 characters')
  refused(['--file', 'nope.html', '--title', 'T'], 'page needs --file <path to one existing .html file>')
  refused(['--file', file('empty.html', ''), '--title', 'T'], 'the page file is empty')
  refused(['--file', file('big.html', Buffer.alloc(1_048_577, 0x61)), '--title', 'T'], /^the page file is 1048577 bytes, at most 1048576/)
  refused(['--file', file('bin.html', Buffer.from([0x3c, 0xff, 0x3e])), '--title', 'T'], 'the page file must be UTF-8 text')
  refused(['--clear', '--title', 'T'], 'page takes --file and --title, or --clear, not both')
  refused(['--clear', '--file', 'c.html'], 'page takes --file and --title, or --clear, not both')
  assert.deepEqual(run('page', 'nope', '--file', 'c.html', '--title', 'T'), { out: 'No flow nope', code: 1 })
  assert.deepEqual(run('page', 'nope', '--clear'), { out: 'No flow nope', code: 1 })
  assert.equal(String(P.readPage('paged')), before)
  assert.equal(page('paged').at, at)
  assert.equal(runFlow(['page', 'paged', '--file', 'c.html', '--title', 'T'], { cwd: WORK }).out, NO_NAME, 'no --by: refused')
})

test('flow show says what the page is, and that one was asked for', () => {
  assert.match(run('show', 'paged').err, /\n {2}page: "With the web", \d+ bytes, by Agent 1 at /)
  const flow = F.readFlow('paged')
  flow.output = { ...flow.output, pageRequestedAt: '2099-01-01T00:00:00.000Z' }
  F.writeFlow(flow)
  assert.match(run('show', 'paged').err, /\n {2}the user asked for a page at 2099-01-01T00:00:00\.000Z: write it and store it with flow page/)
  flow.output.pageRequestError = 'FAILED: busy'
  F.writeFlow(flow)
  assert.match(run('show', 'paged').err, /\n {2}the request for a page at 2099-01-01T00:00:00\.000Z was not sent \(FAILED: busy\)/)
})

test('page --clear removes the record and the file; clearing nothing is not an error', () => {
  assert.deepEqual(run('page', 'paged', '--clear'), { out: 'paged: page cleared', code: 0 })
  assert.equal(page('paged'), undefined)
  assert.equal(P.readPage('paged'), null)
  assert.deepEqual(run('page', 'paged', '--clear'), { out: 'paged: no page to clear', code: 0 })
  assert.match(run('show', 'paged').err, /\n {2}page: none \(written only when the user asks for one\)/)
})

test('a deleted flow and a solo walkthrough refuse it with their own lines', () => {
  assert.equal(run('new', 'gone', 'To delete', '--type', 'build').code, 0)
  T.moveToTrash('gone')
  assert.deepEqual(run('page', 'gone', '--file', file('d.html', GOOD), '--title', 'T'), { out: TRASHED('gone'), code: 1 })
  const AT = new Date().toISOString()
  F.writeFlow({ id: 'solo-ask-1', title: 'A task', agent: 'Solo', tickets: [], status: 'open', why: '', createdAt: AT, updatedAt: AT,
    nodes: [{ id: 'n1', type: 'step', title: 'Explored', status: 'doing' }],
    solo: { task: 'none', sessions: { 's-1': { readTo: AT } }, lastAt: AT, folded: 0, seq: 1, live: 'working' } })
  assert.deepEqual(run('page', 'solo-ask-1', '--file', 'd.html', '--title', 'T'), { out: SOLO_FLOW('solo-ask-1'), code: 1 })
  assert.deepEqual(fs.readdirSync(P.PAGES_DIR), [], 'nothing was stored for either')
})

test('the help lists the command and its rules', () => {
  assert.match(USAGE, /\n {2}page <flow> --file <path\.html> --title "<short title>" \| --clear {3}ONE self-contained HTML page, ONLY when the user asked for one:/)
  assert.match(USAGE, /nothing loads from the web/)
})
