// Tests for the Inbox's place in the dashboard: the server mounts its route, and (Task 7) the page has its button,
// its section, its scripts and its command. Source text only: nothing is started.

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
