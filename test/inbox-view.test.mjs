// Tests for public/inbox-view.js: how the Inbox is drawn (spec docs/superpowers/specs/2026-12-25-inbox-design.md).
// Browser scripts in a vm with a bare window: only the pure half runs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const window = { Shell: { ago: iso => (iso ? '3h' : '') }, FlowDrawer: { delivery: () => '' } }
for (const f of ['flow-board.js', 'completed-view.js', 'inbox-view.js']) vm.runInNewContext(read(f), { window })
const V = window.InboxView
const plain = v => JSON.parse(JSON.stringify(v))
const text = h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const count = (h, re) => (h.match(re) || []).length

const T = '2026-12-25T09:00:00.000Z'
const ASK = { key: 'ask:pay:n3', kind: 'ask', group: 'now', title: 'Retry a <b>failed</b> payment', from: 'Agent 2', since: T, reason: 'Which errors <i>count</i>?', flowId: 'pay', nodeId: 'n3', ask: { title: 'Which codes?', kind: 'yesno', yes: 'Only 5xx', no: '5xx and timeouts' }, action: 'answer', open: { to: 'flow', id: 'pay', node: 'n3' } }
const TEXT_ASK = { ...ASK, key: 'ask:pay:n4', nodeId: 'n4', ask: { title: 'Name the table', kind: 'text', yes: '', no: '' } }
const SESSION = { key: 'session:s1', kind: 'session', group: 'now', title: 'Checkout tidy-up', from: 'Checkout tidy-up', since: T, reason: 'Asked you: which branch?', sessionId: 's1', wait: 'question', action: 'reply', open: { to: 'session', id: 's1' } }
const PERMIT = { ...SESSION, key: 'session:s2', sessionId: 's2', wait: 'permission', action: 'open', open: { to: 'session', id: 's2' } }
const UNDELIVERED = { key: 'undelivered:pay:n3', kind: 'undelivered', group: 'now', title: 'Retry a failed payment', from: 'Agent 2', since: T, reason: 'Your answer did not reach the agent: no session', flowId: 'pay', nodeId: 'n3', action: 'retry', open: { to: 'flow', id: 'pay', node: 'n3' } }
const BLOCKED = { key: 'blocked:exp', kind: 'blocked', group: 'now', title: 'Order export', from: 'Agent 1', since: T, reason: 'Blocked at: the export step', flowId: 'exp', action: 'open', open: { to: 'flow', id: 'exp' } }
const HAND = { key: 'hand:ci', kind: 'hand', group: 'now', title: 'Deploy secrets', from: 'Agent 4', since: T, reason: '1 of 4 done.', flowId: 'ci', progress: { done: 1, total: 4 }, action: 'open', open: { to: 'hand', id: 'ci' } }
const OUTPUT = { key: 'output:inv', kind: 'output', group: 'later', title: 'Invoice PDF', from: 'Agent 3', since: T, reason: 'Finished: it waits for your sign-off.', flowId: 'inv', pr: { url: 'https://github.com/acme/shop/pull/12', label: '#12' }, action: 'complete', open: { to: 'flow', id: 'inv' } }
const ALERT = { key: 'alert:stuck:idx:build', kind: 'alert', group: 'later', title: 'Taking long', from: 'Agent 1', since: T, reason: 'Search index has stood at Build for 40 minutes.', alertKey: 'stuck:idx:build', snooze: true, action: 'dismiss', open: { to: 'flow', id: 'idx' } }
const SPIKE = { ...ALERT, key: 'alert:spike:s9', title: 'Token spike', alertKey: 'spike:s9', snooze: false, since: '' }
const PAUSED = { key: 'held:refresh:sb', kind: 'held', group: 'later', title: 'Ticket refresh paused: Switchboard', from: 'Health', since: '', reason: 'The dashboard paused it.', collection: 'sb', action: 'resume', open: { to: 'page', href: '#/health' } }
const HELD = { key: 'held:deliveries:Agent 2', kind: 'held', group: 'later', title: 'Deliveries held: Agent 2', from: 'Agent 2', since: '', reason: '3 deliveries kept.', agent: 'Agent 2', action: 'release', open: { to: 'page', href: '#/health' } }
const SUGGEST = { key: 'suggestion:sg1', kind: 'suggestion', group: 'later', title: 'Smaller flows', from: 'Master', since: T, reason: '5 flows over 2 days', suggestionId: 'sg1', rule: false, action: 'decide', open: { to: 'page', href: '#/suggestions?id=sg1' } }
const RULE = { ...SUGGEST, key: 'suggestion:sg2', suggestionId: 'sg2', rule: true }
const PR = { key: 'pr:acme/shop#13', kind: 'pr', group: 'later', title: '#13 Search index', from: 'Agent 1', since: T, reason: 'Open on GitHub.', action: 'open', open: { to: 'url', href: 'https://github.com/acme/shop/pull/13' } }
const TICKET = { key: 'ticket:ABC-110', kind: 'ticket', group: 'tickets', title: 'Link the billing account', from: '', since: T, reason: 'Marked not codebase work.', ticketId: 'ABC-110', action: 'open', open: { to: 'ticket', id: 'ABC-110' } }
const data = (extra = {}) => ({ at: T, now: [], later: [], tickets: [], news: [], counts: { now: 0, later: 0, tickets: 0, unread: 0 }, missing: [], readAt: T, ...extra })
const row = (r, o) => V.rowHtml(r, o)

test('the button: the one count is what holds an agent up; the rest is a dot with no number', () => {
  assert.deepEqual(plain(V.badge({ now: 3, later: 2, unread: 5 })), { count: 3, dot: false, label: 'Inbox, 3 waiting for you' })
  assert.deepEqual(plain(V.badge({ now: 0, later: 2, unread: 0 })), { count: 0, dot: true, label: 'Inbox, nothing holds an agent up, something is new' })
  assert.equal(V.badge({ now: 0, later: 0, unread: 1 }).dot, true)
  assert.deepEqual(plain(V.badge({ now: 0, later: 0, unread: 0 })), { count: 0, dot: false, label: 'Inbox, nothing waits for you' })
  assert.deepEqual(plain(V.badge(undefined)), { count: 0, dot: false, label: 'Inbox, nothing waits for you' })
  assert.match(V.buttonHtml({ now: 3, later: 2, unread: 5 }), /<span class="ib-btn-label">Inbox<\/span><span class="ib-count">3<\/span>$/)
  assert.match(V.buttonHtml({ now: 0, later: 1 }), /<i class="ib-dot" aria-hidden="true"><\/i>$/)
  assert.doesNotMatch(V.buttonHtml({ now: 0, later: 1 }), /ib-count/)
  assert.doesNotMatch(V.buttonHtml({}), /ib-count|ib-dot/)
})

test('every row says its kind, who it is from and how long it has waited, and carries its key', () => {
  const h = row(BLOCKED)
  assert.match(h, /^<li class="ib-row k-blocked" data-ib-row="blocked:exp">/)
  assert.equal(text(h), 'Order export Blocked · Agent 1 · waiting 3h Blocked at: the export step Open')
  assert.match(row(SESSION), /Needs your reply/)
  assert.match(row(PERMIT), /Needs your OK/)
  assert.match(row(HAND), /By hand · 1 of 4/)
  assert.match(row(TICKET), /Ticket ABC-110/)
  assert.doesNotMatch(row(PAUSED), /waiting/) // no time: nothing is said about how long
  assert.match(row(BLOCKED), /<button type="button" class="link ib-title" data-ib-open="blocked:exp">Order export<\/button>/)
})

test('a question shows its answer buttons, or a text box, and says what sending costs', () => {
  const h = row(ASK)
  assert.match(h, /<div class="ib-ask" data-flow="pay"><p class="ib-q">Which codes\?<\/p>/)
  assert.match(h, /data-answer="yes" data-node="n3"/)
  assert.match(h, /data-answer="no" data-node="n3"/)
  assert.match(h, /Your answer goes to the agent in one paid turn\./)
  const t = row(TEXT_ASK)
  assert.match(t, /<form class="fl-text" data-text="n4">/)
  assert.match(t, /data-key="ib:pay:n4"/)
})

test('a session waiting on a question has a reply box; one waiting on a permission only opens', () => {
  const h = row(SESSION)
  assert.match(h, /<form class="ib-reply" data-ib-reply="s1"><textarea name="reply" rows="2" maxlength="2000" data-key="ibreply:s1"/)
  assert.match(h, /<button type="submit" class="primary">Send<\/button>/)
  assert.match(h, /Your reply goes to the session as one paid message\./)
  const p = row(PERMIT)
  assert.doesNotMatch(p, /<form/)
  assert.match(p, /Approve or deny it in VS Code: a message cannot press the button\./)
  assert.match(p, /<button type="button" class="ib-open" data-ib-open="session:s2">Open<\/button>/)
})

test('a reply shows how it went: sending, sent, or not delivered with Retry', () => {
  const sending = row({ ...SESSION, reply: { status: 'sending' } })
  assert.match(sending, /Sending your reply…/)
  assert.equal(count(sending, / disabled/g), 2) // the box and Send
  assert.match(row({ ...SESSION, reply: { status: 'sent', sentAt: T } }), /Sent 3h\. This clears once the session picks it up\./)
  const failed = row({ ...SESSION, reply: { status: 'failed', error: 'the <session> closed' } })
  assert.match(failed, /Not delivered: the &lt;session&gt; closed\. <button type="button" class="link" data-ib-act="reply-retry">Retry<\/button>/)
})

test('each quick action is a button of its own kind', () => {
  assert.match(row(UNDELIVERED), /<button type="button" class="primary" data-ib-act="retry">Retry<\/button>/)
  assert.match(row(UNDELIVERED), /Retry sends it again: one paid turn\./)
  const out = row(OUTPUT)
  assert.match(out, /data-cv-ask/) // the Completed tick, with its own question (completed-view.js)
  assert.match(out, /data-cv-ids="inv"/)
  assert.match(out, /<a class="link" href="https:\/\/github\.com\/acme\/shop\/pull\/12" target="_blank" rel="noopener noreferrer">#12<\/a>/)
  assert.match(row(ALERT), /data-ib-act="dismiss">Dismiss for today<\/button><button type="button" data-ib-act="snooze">Snooze a week<\/button>/)
  assert.doesNotMatch(row(SPIKE), /snooze/)
  assert.match(row(PAUSED), /data-ib-act="resume">Resume<\/button>/)
  assert.match(row(HELD), /data-ib-act="release">Release<\/button>/)
  assert.match(row(SUGGEST), /data-ib-act="accept">Accept<\/button><button type="button" data-ib-act="reject">Reject<\/button>/)
  assert.match(row(RULE), /data-ib-act="accept">Accept as a note<\/button>/)
  for (const r of [UNDELIVERED, OUTPUT, ALERT, PAUSED, HELD, SUGGEST]) assert.match(row(r), new RegExp(`class="ib-open" data-ib-open="${r.key.replace(/[#/]/g, '\\$&')}"`), r.key)
})

test('a pull request opens on GitHub in a new tab, and only an https address is ever a link', () => {
  const h = row(PR)
  assert.match(h, /<a class="ib-open" href="https:\/\/github\.com\/acme\/shop\/pull\/13" target="_blank" rel="noopener noreferrer">Open<\/a>/)
  assert.match(h, /<span class="ib-title">#13 Search index<\/span>/)
  for (const href of ['javascript:alert(1)', 'http://github.com/x', '', undefined]) {
    assert.doesNotMatch(row({ ...PR, open: { to: 'url', href } }), /<a /, String(href))
    assert.doesNotMatch(row({ ...OUTPUT, pr: { url: href, label: '#1' } }), /<a /, String(href))
  }
})

test('everything an agent or a file wrote is escaped; a busy row is switched off; a failure is said on the row', () => {
  const h = row(ASK)
  assert.doesNotMatch(h, /<b>failed<\/b>|<i>count<\/i>/)
  assert.match(h, /Retry a &lt;b&gt;failed&lt;\/b&gt; payment/)
  assert.match(h, /Which errors &lt;i&gt;count&lt;\/i&gt;\?/)
  const nasty = row({ ...BLOCKED, key: 'blocked:"x', from: '<img src=x>', title: '<script>' })
  assert.doesNotMatch(nasty, /<img|<script>/)
  assert.match(nasty, /data-ib-row="blocked:&quot;x"/)
  const busy = row(ALERT, { ui: { busy: new Set(['alert:stuck:idx:build']), errors: {} } })
  assert.match(busy, /<fieldset class="ib-do" disabled><div class="ib-acts"><button type="button" data-ib-act="dismiss">Dismiss for today<\/button><button type="button" data-ib-act="snooze">Snooze a week<\/button><button type="button" class="ib-open" data-ib-open="alert:stuck:idx:build">Open<\/button><\/div><\/fieldset>/) // Dismiss, Snooze, Open
  assert.equal(count(busy, / disabled/g), 1, 'switched off once, by the fieldset')
  const failed = row(ALERT, { ui: { busy: new Set(), errors: { 'alert:stuck:idx:build': 'That alert no longer <stands>.' } } })
  assert.match(failed, /<p class="ib-error" role="alert">That alert no longer &lt;stands&gt;\.<\/p><\/li>$/)
})

test('Waiting for you: two groups with their counts, in the panel at most 20 rows a group, then See all', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ ...BLOCKED, key: `blocked:f${i}`, title: `Flow ${i}` }))
  const d = data({ now: many, later: [OUTPUT], tickets: [TICKET], counts: { now: 25, later: 1, tickets: 1, unread: 0 } })
  const panel = V.waitingHtml(d, {})
  assert.match(panel, /<h3 class="ib-h">Holding an agent up now <span class="ib-n">25<\/span><\/h3>/)
  assert.match(panel, /<h3 class="ib-h">When you have time <span class="ib-n">1<\/span><\/h3>/)
  assert.equal(count(panel, /data-ib-row="blocked:/g), 20)
  assert.match(panel, /<a class="link" href="#\/inbox" data-ib-all>See all 25<\/a>/)
  assert.match(panel, /<a class="link" href="#\/inbox" data-ib-all>1 ticket marked as needing a person<\/a>/)
  assert.doesNotMatch(panel, /data-ib-chip|<details/)
  assert.ok(panel.indexOf('Holding an agent up now') < panel.indexOf('When you have time'))
  assert.equal(V.PANEL_MAX, 20)
})

test('the page shows every row, the filter chips and the folded tickets', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ ...BLOCKED, key: `blocked:f${i}`, title: `Flow ${i}` }))
  const d = data({ now: [ASK, ...many], later: [OUTPUT, ALERT], tickets: [TICKET] })
  const page = V.waitingHtml(d, { full: true })
  assert.equal(count(page, /data-ib-row="blocked:/g), 25)
  assert.doesNotMatch(page, /See all/)
  assert.match(page, /<button type="button" data-ib-chip="all" aria-pressed="true">All <span class="ib-n">28<\/span><\/button>/)
  assert.match(page, /data-ib-chip="blocked" aria-pressed="false">Blocked <span class="ib-n">25<\/span>/)
  assert.doesNotMatch(page, /data-ib-chip="pr"/) // a kind with nothing in it has no chip
  assert.match(page, /<details class="ib-fold"><summary>Tickets marked as needing a person <span class="ib-n">1<\/span><\/summary>/)
  assert.match(page, /data-ib-row="ticket:ABC-110"/)
  const only = V.waitingHtml(d, { full: true, filter: 'alert' })
  assert.equal(count(only, /data-ib-row="/g), 2) // the alert, and the ticket in its fold
  assert.match(only, /data-ib-chip="alert" aria-pressed="true"/)
  assert.doesNotMatch(only, /Holding an agent up now/)
  assert.match(V.waitingHtml(d, { full: true, filter: 'pr' }), /Nothing of this kind waits for you\./)
})

test('nothing waits, loading, a kind that could not be read and a refresh that failed each say so in one line', () => {
  assert.match(V.waitingHtml(data(), {}), /<p class="ib-empty">Nothing waits for you\. The agents can go on by themselves\.<\/p>/)
  assert.match(V.waitingHtml(null, {}), /<p class="ib-empty">Loading…<\/p>/)
  const missing = V.waitingHtml(data({ now: [BLOCKED], missing: ['alerts', 'pull requests'] }), {})
  assert.match(missing, /<p class="ib-missing">Could not read alerts, pull requests\. The rest is up to date\.<\/p>/)
  assert.match(missing, /data-ib-row="blocked:exp"/)
  const stale = V.waitingHtml(data({ now: [BLOCKED], stale: 'the dashboard could <not> be reached.' }), {})
  assert.match(stale, /<p class="ib-stale warn">Could not refresh the inbox: the dashboard could &lt;not&gt; be reached\. This is the last list\.<\/p>/)
  assert.match(stale, /data-ib-row="blocked:exp"/)
})

test('News: newest first as given, the new ones marked, Mark read only while something is new', () => {
  const news = [
    { key: 'flow:inv:x', kind: 'flow', text: 'Invoice <PDF> is done', at: T, new: true, open: { to: 'flow', id: 'inv' } },
    { key: 'commit:ABC-102:y', kind: 'commit', text: 'Agent 1 committed 3 times on ABC-102', at: T, new: false, open: { to: 'ticket', id: 'ABC-102' } },
  ]
  const h = V.newsHtml(data({ news, counts: { unread: 1 } }), {})
  assert.match(h, /<div class="ib-news-head"><span>1 new<\/span><button type="button" data-ib-read>Mark read<\/button><\/div>/)
  assert.match(h, /<li class="ib-line is-new"><button type="button" class="link ib-line-t" data-ib-open="flow:inv:x">Invoice &lt;PDF&gt; is done<\/button><span class="ib-meta">Flow · 3h · <b>new<\/b><\/span><\/li>/)
  assert.match(h, /<li class="ib-line"><button type="button" class="link ib-line-t" data-ib-open="commit:ABC-102:y">Agent 1 committed 3 times on ABC-102<\/button><span class="ib-meta">Commits · 3h<\/span><\/li>/)
  assert.ok(h.indexOf('Invoice') < h.indexOf('committed'))
  const read = V.newsHtml(data({ news: [news[1]] }), {})
  assert.match(read, /<span>Nothing new<\/span><button type="button" data-ib-read disabled>Mark read<\/button>/)
  assert.match(V.newsHtml(data(), {}), /<p class="ib-empty">Nothing happened in the last 7 days\.<\/p>/)
  assert.match(V.newsHtml(null, {}), /Loading…/)
})

test('the tabs are real tabs: the count on Waiting for you, a dot on News while something is new', () => {
  const h = V.tabsHtml({ now: 3, unread: 2 }, 'waiting', 'ib')
  assert.match(h, /^<div class="ib-tabs" role="tablist" aria-label="Inbox">/)
  assert.match(h, /<button type="button" role="tab" id="ibTab-waiting" data-ib-tab="waiting" aria-selected="true" aria-controls="ibPane" tabindex="0">Waiting for you · 3<\/button>/)
  assert.match(h, /<button type="button" role="tab" id="ibTab-news" data-ib-tab="news" aria-selected="false" aria-controls="ibPane" tabindex="-1">News <i class="ib-dot" aria-label="new"><\/i><\/button>/)
  const quiet = V.tabsHtml({ now: 0, unread: 0 }, 'news', 'ibp')
  assert.match(quiet, /id="ibpTab-waiting" data-ib-tab="waiting" aria-selected="false" aria-controls="ibpPane" tabindex="-1">Waiting for you<\/button>/)
  assert.match(quiet, /id="ibpTab-news" data-ib-tab="news" aria-selected="true" aria-controls="ibpPane" tabindex="0">News<\/button>/)
})

test('the panel has a head with Close and a foot with See all; the page is the same tabs with no head, and other ids', () => {
  const d = data({ now: [BLOCKED], counts: { now: 1, later: 0, tickets: 0, unread: 0 } })
  const panel = V.panelHtml(d, { tab: 'waiting' })
  assert.match(panel, /^<div class="ib-head"><h2 id="ibHead">Inbox<\/h2><button type="button" class="ib-x" data-ib-close aria-label="Close the inbox">×<\/button><\/div>/)
  assert.match(panel, /<div class="ib-pane" id="ibPane" role="tabpanel" aria-labelledby="ibTab-waiting">/)
  assert.match(panel, /<div class="ib-foot"><a class="link" href="#\/inbox" data-ib-all>See all →<\/a><\/div>$/)
  assert.doesNotMatch(panel, /data-ib-chip/) // the panel never filters, whatever the page chose
  assert.doesNotMatch(V.panelHtml(d, { tab: 'waiting', filter: 'alert' }), /Nothing of this kind/)
  const news = V.panelHtml(d, { tab: 'news' })
  assert.match(news, /aria-labelledby="ibTab-news"/)
  assert.match(news, /Nothing happened in the last 7 days\./)
  const page = V.pageHtml(d, { tab: 'waiting', filter: 'all' })
  assert.doesNotMatch(page, /ib-head|ib-foot/)
  assert.match(page, /id="ibpPane"/)
  assert.match(page, /data-ib-chip="all"/)
})

// ═══ a busy or sent row is switched off as a whole, and a sent row says so ═══

const SENT_LINE = '<p class="ib-state is-sent">Sent. The list has not refreshed yet.</p>'
const ui = (busy = [], sent = []) => ({ busy: new Set(busy), sent: new Map(sent.map(k => [k, 1])), errors: {} })
/** The controls of a row: everything between its fieldset tags, and whether that fieldset is switched off. */
const fieldset = h => /<fieldset class="ib-do"( disabled)?>(.*)<\/fieldset>/s.exec(h)

test('a busy row has every control switched off: a question, its own answer field, a reply and an act row', () => {
  for (const r of [ASK, TEXT_ASK, SESSION, UNDELIVERED, ALERT]) {
    const h = row(r, { now: 0, ui: ui([r.key]) })
    const f = fieldset(h)
    assert.ok(f, r.key)
    assert.equal(f[1], ' disabled', r.key)
    assert.ok(f[2].includes(r.action === 'answer' ? (r.ask.kind === 'text' ? 'data-text=' : 'data-answer="yes"') : r.action === 'reply' ? 'data-ib-reply=' : 'data-ib-act='), `${r.key}: its controls sit inside`)
    assert.doesNotMatch(h, /Sent\. The list has not refreshed yet\./, `${r.key}: busy alone says nothing`)
  }
  const ask = fieldset(row(ASK, { ui: ui([ASK.key]) }))[2]
  assert.match(ask, /data-answer="yes"[\s\S]*data-answer="no"[\s\S]*data-text=/, 'both answer buttons and the write-your-own field')
})

test('a sent row is switched off and carries one short line saying so', () => {
  for (const r of [ASK, SESSION, UNDELIVERED]) {
    const h = row(r, { ui: ui([], [r.key]) })
    assert.equal(fieldset(h)[1], ' disabled', r.key)
    assert.equal(count(h, /Sent\. The list has not refreshed yet\./g), 1, r.key)
    assert.ok(h.indexOf('</fieldset>') < h.indexOf(SENT_LINE), `${r.key}: the line sits after its controls`)
  }
  assert.equal(count(row(ASK, { ui: ui([ASK.key], [ASK.key]) }), /Sent\. The list/g), 1, 'busy and sent: still one line')
})

test('a free row has neither, and a caller with no sent at all is taken as nothing sent', () => {
  for (const o of [{ ui: ui() }, { ui: { busy: new Set(), errors: {} } }, { ui: undefined }, {}]) {
    for (const r of [ASK, SESSION, ALERT]) {
      const h = row(r, o)
      assert.equal(fieldset(h)?.[1], undefined, `${r.key}: not switched off`)
      assert.doesNotMatch(h, /Sent\. The list has not refreshed yet\./)
    }
  }
  assert.equal(fieldset(row(ALERT, { ui: ui(['other']) }))[1], undefined, 'another row being busy does not switch this one off')
})

test('the fieldset draws nothing of its own, and the row title takes the ink colour over button.link', () => {
  const css = read('inbox.css')
  const rule = /\.ib-do \{([^}]*)\}/.exec(css)?.[1] || ''
  for (const p of [/border: 0/, /padding: 0/, /margin: 0/, /min-width: 0/]) assert.match(rule, p)
  // two classes beat button.link (a tag and a class) in styles.css; one class alone loses its colour to it
  assert.match(css, /\.ib-row \.ib-title \{[^}]*color: var\(--ink\)/)
  assert.doesNotMatch(css, /(^|\n)\.ib-title \{/, 'no single-class rule left to lose')
})
