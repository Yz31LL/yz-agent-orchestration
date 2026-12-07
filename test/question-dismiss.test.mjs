// The × that dismisses a question (public/question-dismiss.js) on every open question: a Human review row, the
// opened flow's Story line and its Status row. Each place draws it, a click posts /dismiss, a failure shows plain
// words, Undo posts /undismiss, and the opened flow shows a dismissed ask as "Dismissed by you", never as answered.
// The files run in a vm with a bare window and a stub fetch: no browser, no real request.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = f => fs.readFileSync(path.join(HERE, '..', 'public', f), 'utf8')

/** The browser files in one context; `fetch` is the stub the dismiss path posts through. */
function load(files, { fetch = async () => ({ ok: true, status: 200, json: async () => ({}) }) } = {}) {
  const window = { Shell: { ago: () => '3m' } }
  const toasts = []
  const ctx = vm.createContext({ window, fetch, CSS: { escape: s => s }, setTimeout })
  for (const f of files) vm.runInContext(read(f), ctx)
  window.Notifier = { toast: (html, opts) => toasts.push({ html, opts }), poll() {} }
  return { window, toasts }
}

const ASK = {
  key: 'ask:checkout:n1', kind: 'ask', flowId: 'checkout', nodeId: 'n1', title: 'Fix the checkout page', agent: 'Builder', since: '2026-12-01T09:00:00Z',
  reason: 'Every step passed.', ask: { title: 'Ship it with two notes open?', kind: 'yesno', yes: 'Ship it now', no: 'Fix the notes first' },
}

/** The × button's attributes in some markup, or null. */
function xButton(html) {
  const m = /<button type="button" class="q-dismiss"([^>]*)>/.exec(html)
  if (!m) return null
  const attr = name => (new RegExp(`${name}="([^"]*)"`).exec(m[1]) || [])[1]
  return { flow: attr('data-dismiss'), node: attr('data-dismiss-node'), label: attr('aria-label'), title: attr('title'), busy: /aria-disabled="true"/.test(m[1]) }
}

/** A click on a × button, as handle() reads it. */
const clickOn = btn => ({ target: { closest: s => (s === '[data-dismiss]' ? btn : null) }, preventDefault() {}, stopPropagation() {} })
const fakeButton = (flow, node, title) => {
  const attrs = { 'aria-label': `Dismiss: ${title}` }
  return {
    dataset: { dismiss: flow, dismissNode: node }, isConnected: true, innerHTML: '', parentElement: null,
    getAttribute: k => attrs[k] ?? null, setAttribute: (k, v) => (attrs[k] = v), removeAttribute: k => delete attrs[k], attrs,
  }
}
const tick = () => new Promise(r => setTimeout(r, 0))

// ═══ each place draws the × ═══

test("Human review's question row has the × in its top right corner; other rows have none", () => {
  const { window } = load(['flow-board.js', 'question-dismiss.js', 'human-review.js'])
  const html = window.HumanReview.rowHtml(ASK)
  assert.deepEqual(xButton(html), { flow: 'checkout', node: 'n1', label: 'Dismiss: Ship it with two notes open?', title: 'Dismiss', busy: false })
  assert.match(html, /class="hr-row k-ask has-dismiss"/)
  assert.equal(xButton(window.HumanReview.rowHtml({ key: 'hand:x', kind: 'hand', flowId: 'x', title: 'Steps', reason: 'By hand' })), null)
})

const flowWith = nodes => ({ id: 'checkout', title: 'Fix the checkout page', agent: 'Builder', nodes })
const askNode = extra => ({ id: 'n1', type: 'ask', title: 'Ship it?', kind: 'yesno', yes: 'Go', no: 'Stop', answer: null, ...extra })
const FLOW_FILES = ['shell.js', 'terms.js', 'flow-chart.js', 'flow-drawer.js', 'flow-board.js', 'question-dismiss.js', 'flow-story.js', 'flow-status.js']
const DISMISSED = { dismissedAt: '2026-12-01T09:57:00Z', dismissedBy: 'you' }

test("the opened flow's Story line for an open question has the × in its corner", () => {
  const { window } = load(FLOW_FILES)
  const c = { flow: { id: 'checkout' }, keyed: () => '', m: { story: { lines: [], derived: true, asks: [{ id: 'n1', title: 'Ship it?', kind: 'yesno', yes: 'Go', no: 'Stop', why: { text: 'It is ready.', auto: true } }] } } }
  const html = window.FlowStory.html(c)
  assert.deepEqual(xButton(html), { flow: 'checkout', node: 'n1', label: 'Dismiss: Ship it?', title: 'Dismiss', busy: false })
  assert.match(html, /class="st-line st-ask has-dismiss"/)
})

test("the opened flow's Status row has the × on an open question, and Undo instead once it is dismissed", () => {
  const { window } = load(FLOW_FILES)
  window.Shell.ago = () => '3m'
  const open = window.FlowStatus.html(flowWith([askNode()]))
  assert.deepEqual(xButton(open), { flow: 'checkout', node: 'n1', label: 'Dismiss: Ship it?', title: 'Dismiss', busy: false })
  const closed = window.FlowStatus.html(flowWith([askNode(DISMISSED)]))
  assert.equal(xButton(closed), null)
  assert.match(closed, /data-undismiss="checkout" data-undismiss-node="n1">Undo</)
  assert.match(closed, /Dismissed by you/)
  assert.doesNotMatch(closed, /is-open|data-answer=/)
})

// Regression: a dismissed ask has no answer, so every place that read `answer == null` as "open" kept asking it.
test('the opened flow shows a dismissed ask as "Dismissed by you" with its time, never as answered or open', () => {
  const { window } = load(FLOW_FILES)
  window.Shell.ago = () => '3m'
  const drawer = window.FlowDrawer.ask(askNode(DISMISSED))
  assert.match(drawer, /Dismissed by you/)
  assert.match(drawer, /· 3m/)
  assert.doesNotMatch(drawer, /data-answer=/)
  const m = window.FlowStatus.model(flowWith([askNode(DISMISSED)]))
  assert.equal(m.decisions[0].open, false)
  assert.equal(m.decisions[0].answer, null)
})

// ═══ the click ═══

test('a click on the × posts /dismiss for that question, shows a spinner while sending, then a toast with Undo', async () => {
  const posts = []
  let release
  const fetch = (url, init) => (posts.push([url, init.method, JSON.parse(init.body)]), new Promise(r => (release = () => r({ ok: true, status: 200, json: async () => ({}) }))))
  const { window, toasts } = load(['question-dismiss.js'], { fetch })
  const btn = fakeButton('checkout', 'n1', 'Ship it?')
  assert.equal(window.QuestionDismiss.handle(clickOn(btn)), true)
  assert.deepEqual(posts, [['/api/flows/checkout/dismiss', 'POST', { node: 'n1' }]])
  assert.equal(btn.attrs['aria-disabled'], 'true')
  assert.match(btn.innerHTML, /class="spin"/)
  assert.ok(xButton(window.QuestionDismiss.button('checkout', 'n1', 'Ship it?')).busy, 'a redraw while sending keeps the spinner')
  window.QuestionDismiss.handle(clickOn(btn)) // a second press while sending posts nothing more
  assert.equal(posts.length, 1)
  release()
  await tick()
  await tick()
  assert.equal(toasts.length, 1)
  assert.match(toasts[0].html, /Dismissed: Ship it\?/)
  assert.equal(toasts[0].opts.action.label, 'Undo')
  assert.equal(toasts[0].opts.action.kind, 'undismiss')
})

test('a failed dismiss shows plain words: the server sentence for a refusal, a generic one otherwise, never raw error text', async () => {
  const P = load(['question-dismiss.js']).window.QuestionDismiss
  assert.equal(P.problem(409, { error: 'This question is already answered, so there is nothing to dismiss.' }), 'This question is already answered, so there is nothing to dismiss.')
  assert.match(P.problem(500, { error: 'EPERM: open C:\\data\\flows\\x.json' }), /^Could not dismiss this question\. .*try again\.$/)
  assert.match(P.problem(0, null), /try again/)

  const fetch = async () => ({ ok: false, status: 409, json: async () => ({ error: 'This question is already dismissed. Refresh the page to see it as it is now.' }) })
  const { window, toasts } = load(['question-dismiss.js'], { fetch })
  const btn = fakeButton('checkout', 'n1', 'Ship it?')
  window.QuestionDismiss.handle(clickOn(btn))
  await tick()
  await tick()
  assert.equal(toasts.length, 0)
  assert.equal(btn.attrs['aria-disabled'], undefined, 'the × can be pressed again')
  assert.match(window.QuestionDismiss.error('checkout', 'n1'), /role="alert">This question is already dismissed\./)
})

test("Undo posts /undismiss, and the toast's Undo is wired in notify.js", async () => {
  const posts = []
  const fetch = async (url, init) => (posts.push([url, JSON.parse(init.body)]), { ok: true, status: 200, json: async () => ({}) })
  const { window } = load(['question-dismiss.js'], { fetch })
  assert.equal(await window.QuestionDismiss.undo('checkout', 'n1'), true)
  assert.deepEqual(posts, [['/api/flows/checkout/undismiss', { node: 'n1' }]])
  const notify = read('notify.js')
  assert.match(notify, /const KINDS = \[[^\]]*'undismiss'/)
  assert.match(notify, /case 'undismiss': return window\.QuestionDismiss\?\.undo\(a\.flowId, a\.nodeId\)/)
})

test('every question listener hands its clicks to QuestionDismiss first, and the page loads it before the views that draw it', () => {
  assert.match(read('human-review.js'), /e\.stopPropagation\(\)\r?\n\s*if \(window\.QuestionDismiss\?\.handle\(e\)\) return/)
  assert.match(read('flows.js'), /function onBoardClick\(e\) \{\r?\n\s*if \(window\.QuestionDismiss\?\.handle\(e\)\) return/)
  const html = read('index.html')
  const at = s => html.indexOf(`<script src="${s}"></script>`)
  assert.ok(at('question-dismiss.js') > 0)
  for (const f of ['flow-story.js', 'flow-status.js', 'human-review.js']) assert.ok(at('question-dismiss.js') < at(f), f)
})
