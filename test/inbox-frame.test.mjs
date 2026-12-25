// Tests for the Inbox's place in the dashboard: the server mounts its route, and (Task 7) the page has its button,
// its section, its scripts and its command. Most tests read the source text; the routing and page-object tests run
// shell.js and inbox-page.js in a vm with a fake window. Nothing is started: no server, no browser, no network.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')

test('the server makes the inbox route once, on the real sources, and answers it', () => {
  const server = read('server.mjs')
  assert.match(server, /import \{ makeInboxServer \} from '\.\/inbox-wiring\.mjs'/)
  assert.equal(server.split('makeInboxServer(').length, 2, 'made once')
  assert.match(server, /const inboxServer = makeInboxServer\(\{ port: PORT, git, getStatus, predictRoute, prListRoute, health: \(\) => insightServer\.health\(\) \}\)/)
  assert.match(server, /if \(await inboxServer\.handle\(req, res, url\)\) return/)
  assert.ok(server.indexOf('const insightServer = makeInsightServer(') < server.indexOf('const inboxServer = makeInboxServer('), 'after the insight server it reads the watchdog from')
})

test('the insight server hands out the watchdog view the inbox reads', () => {
  // the RETURN line itself: the digest's providers already hold `health: () => runner.view(),` for another reason
  assert.match(read('insight-wiring.mjs'), /return \{ route, [^\n]*health: \(\) => runner\.view\(\) \}/)
})

test('the wiring gives the route every source it reads, and never a write', () => {
  const wiring = read('inbox-wiring.mjs')
  for (const name of ['human', 'outputs', 'flows', 'alerts', 'health', 'suggestions', 'prs', 'digest', 'chat', 'agents']) assert.match(wiring, new RegExp(`\\b${name}:`), name)
  assert.doesNotMatch(wiring, /writeFlow|writeAtomic|decide\(|claudeRun/)
})

const plain = v => JSON.parse(JSON.stringify(v))

test('#/inbox is a page the shell routes, with its tab and row in the query, and it has no sidebar entry', () => {
  const w = {}
  vm.runInNewContext(read('public/shell.js'), { window: w })
  const { Shell } = w
  assert.deepEqual(plain(Shell.resolve('#/inbox')), { view: 'inbox', params: {}, redirect: null })
  assert.deepEqual(plain(Shell.resolve('#/inbox?tab=news')), { view: 'inbox', params: { query: { tab: 'news' } }, redirect: null })
  assert.equal(plain(Shell.resolve('#/inbox?row=ask%3Apay%3An3')).params.query.row, 'ask:pay:n3')
  assert.ok(!Shell.views.includes('inbox'), 'the Inbox is opened from the header: it is not one of the sidebar pages')
  assert.equal(Shell.resolve('#/inboxes').view, 'flows') // an unknown page still goes to the landing page
})

test('the shell knows the page: its title, its section and its page object', () => {
  assert.match(read('public/shell.js'), /Object\.assign\(TITLE, \{ inbox: 'Inbox' \}\), Object\.assign\(SECTION, \{ inbox: 'inboxView' \}\), Object\.assign\(PAGE, \{ inbox: 'InboxPage' \}\)/)
})

test('index.html has the Inbox button in the header, its section, its styles and its three scripts in order', () => {
  const html = read('public/index.html')
  assert.match(html, /<button type="button" id="pageWaiting" hidden><\/button>\r?\n\s*<button type="button" id="pageInbox" aria-haspopup="dialog" aria-controls="inboxPanel" aria-expanded="false" aria-label="Inbox" title="Inbox"><\/button>/)
  assert.match(html, /<section id="inboxView" aria-label="Inbox" hidden><\/section>/)
  assert.match(html, /<link rel="stylesheet" href="inbox\.css">/)
  assert.match(html, /<script src="inbox-view\.js"><\/script>\r?\n<script src="inbox\.js"><\/script>\r?\n<script src="inbox-page\.js"><\/script>/)
  const at = s => html.indexOf(`src="${s}"`)
  for (const first of ['shell.js', 'flow-board.js', 'flows.js', 'completed-view.js']) assert.ok(at(first) > -1 && at(first) < at('inbox-view.js'), `${first} loads before the inbox`)
})

test('the command palette opens the inbox', () => {
  assert.match(read('public/palette.js'), /items\.push\(\{ kind: 'action', label: 'Open inbox', hint: 'What waits for you, and the news', run: \(\) => w\.Inbox\?\.open\(\) \}\)/)
})

test('the page object opens onto the inbox surface, shows the tab or the row it was asked for, and lets go when left', () => {
  const calls = []
  const section = { id: 'inboxView' }
  const w = {
    document: { getElementById: id => (id === 'inboxView' ? section : null) },
    Inbox: {
      data: { counts: { now: 2 } },
      mount: (el, o) => calls.push(['mount', el.id, o.full]),
      unmount: el => calls.push(['unmount', el.id]),
      show: (o, el) => calls.push(['show', o.tab, o.row, el.id]),
      refresh: () => calls.push(['refresh']),
      onChange: () => (calls.push(['onChange']), () => calls.push(['off'])),
    },
    Shell: { setTitle: (t, term, n) => calls.push(['title', t, term, n]) },
  }
  vm.runInNewContext(read('public/inbox-page.js'), { window: w })
  w.InboxPage.open({ tab: 'news' })
  assert.deepEqual(calls, [['mount', 'inboxView', true], ['onChange'], ['title', 'Inbox', 'inbox', 2], ['show', 'news', undefined, 'inboxView'], ['refresh']])
  calls.length = 0
  w.InboxPage.open({ row: 'ask:pay:n3' }) // opened again: it does not listen twice
  assert.deepEqual(calls, [['mount', 'inboxView', true], ['title', 'Inbox', 'inbox', 2], ['show', undefined, 'ask:pay:n3', 'inboxView'], ['refresh']])
  calls.length = 0
  w.InboxPage.close()
  assert.deepEqual(calls, [['unmount', 'inboxView'], ['off']])
  calls.length = 0
  w.InboxPage.close() // the shell closes every page it is not showing, on every route: nothing is left to stop
  assert.deepEqual(calls, [['unmount', 'inboxView']])
})

/**
 * The page object on a fake Inbox whose refresh() returns a promise this test settles by hand (`settle()`), as on a
 * fresh load where the list is not there yet. `shows` is every show() call; `closes` every close() of the panel.
 */
function pageHarness({ panelOpen = false, rejects = false } = {}) {
  const section = { id: 'inboxView' }
  const shows = []
  const closes = []
  const pending = []
  let listener = null
  const titles = []
  const w = {
    document: { getElementById: id => (id === 'inboxView' ? section : null) },
    Inbox: {
      data: null,
      isOpen: panelOpen,
      close: refocus => closes.push(refocus),
      mount() {},
      unmount() {},
      show: (o, el) => shows.push([o.tab, o.row, el.id]),
      refresh: () => new Promise((resolve, reject) => pending.push(rejects ? () => reject(new Error('offline')) : resolve)),
      onChange: fn => ((listener = fn), () => (listener = null)),
    },
    Shell: { setTitle: (t, term, n) => titles.push([t, term, n]) },
  }
  vm.runInNewContext(read('public/inbox-page.js'), { window: w })
  const flush = () => new Promise(r => setImmediate(r))
  const settle = async (i = 0) => (pending[i](), flush())
  return { w, shows, closes, titles, settle, flush, emit: d => listener?.(d) }
}

test('a link to one row, opened before the list is there, brings that row into view once the refresh has landed', async () => {
  const h = pageHarness()
  h.w.InboxPage.open({ row: 'ask:pay:n3' })
  assert.deepEqual(h.shows, [[undefined, 'ask:pay:n3', 'inboxView']], 'shown at once: the tab is set, and it works when the data is already there')
  await h.flush()
  assert.equal(h.shows.length, 1, 'nothing more until the refresh settles')
  await h.settle()
  assert.deepEqual(h.shows, [[undefined, 'ask:pay:n3', 'inboxView'], [undefined, 'ask:pay:n3', 'inboxView']])
})

test('a refresh that fails still brings the row into view from the last list, and leaves no unhandled rejection', async () => {
  const h = pageHarness({ rejects: true })
  h.w.InboxPage.open({ row: 'ask:pay:n3' })
  await h.settle()
  assert.equal(h.shows.length, 2)
})

test('the page left before the refresh settles: the row is not shown again', async () => {
  const h = pageHarness()
  h.w.InboxPage.open({ row: 'ask:pay:n3' })
  h.w.InboxPage.close()
  await h.settle()
  assert.equal(h.shows.length, 1)
})

test('opened again with another row before the first refresh settles: the first row is never shown again', async () => {
  const h = pageHarness()
  h.w.InboxPage.open({ row: 'a' })
  h.w.InboxPage.open({ row: 'b' })
  await h.settle(0) // the refresh of the first open settles
  assert.deepEqual(h.shows.map(s => s[1]), ['a', 'b'], 'row a does not come back')
  await h.settle(1)
  assert.deepEqual(h.shows.map(s => s[1]), ['a', 'b', 'b'])
})

test('a tab with no row: show is called once, and not again when the refresh settles', async () => {
  const h = pageHarness()
  h.w.InboxPage.open({ tab: 'news' })
  await h.settle()
  assert.deepEqual(h.shows, [['news', undefined, 'inboxView']])
})

test('going to #/inbox closes an open panel without moving the focus, and leaves a closed one alone', () => {
  const open = pageHarness({ panelOpen: true })
  open.w.InboxPage.open({})
  assert.deepEqual(open.closes, [false], 'close(false): the focus does not jump to the header button')
  const shut = pageHarness({ panelOpen: false })
  shut.w.InboxPage.open({})
  assert.deepEqual(shut.closes, [])
})

test('the page title follows the count the inbox announces: a number, then none when there is no list', () => {
  const h = pageHarness()
  h.w.InboxPage.open({})
  h.titles.length = 0
  h.emit({ counts: { now: 3 } })
  h.emit(null)
  assert.deepEqual(h.titles, [['Inbox', 'inbox', 3], ['Inbox', 'inbox', undefined]])
})
