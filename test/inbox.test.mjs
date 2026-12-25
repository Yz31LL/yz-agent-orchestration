// Tests for inbox.mjs: the one list of what waits for the user (spec docs/superpowers/specs/2026-12-25-inbox-design.md).
// Pure: every state is built here, no file and no clock.

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { inboxItems, undeliveredOf, NOW_KINDS, LATER_KINDS, SOURCE_WORDS } from '../inbox.mjs'

const T = h => `2026-12-25T${String(h).padStart(2, '0')}:00:00.000Z`
const human = (...items) => ({ items })
const ASK = { key: 'ask:pay:n3', kind: 'ask', flowId: 'pay', nodeId: 'n3', title: 'Retry a failed payment', agent: 'Agent 2', since: T(9), reason: 'Which errors count?', ask: { title: 'Which codes?', kind: 'yesno', yes: 'Only 5xx', no: '5xx and timeouts' }, tickets: ['ABC-101'] }
const SESSION = { key: 'session:s1', kind: 'session', sessionId: 's1', title: 'Checkout tidy-up', agent: 'Checkout tidy-up', since: T(10), reason: 'Asked you: which branch?', wait: 'question' }
const PERMIT = { ...SESSION, key: 'session:s2', sessionId: 's2', wait: 'permission', since: T(8) }
const BLOCKED = { key: 'blocked:exp', kind: 'blocked', flowId: 'exp', title: 'Order export', agent: 'Agent 1', since: T(7), reason: 'Blocked at: the export step', tickets: [] }
const HAND = { key: 'hand:ci', kind: 'hand', flowId: 'ci', title: 'Deploy secrets', agent: 'Agent 4', since: T(6), reason: '1 of 4 done.', progress: { done: 1, total: 4 }, tickets: ['ABC-104'] }
const TICKET = { key: 'ticket:ABC-110', kind: 'ticket', ticketId: 'ABC-110', title: 'Link the billing account', agent: '', since: T(1), reason: 'Marked not codebase work.' }
const EMPTY = { human: human(), undelivered: [], outputs: { waiting: [] }, alerts: { alerts: [] }, health: { checks: [] }, suggestions: { list: [] }, prs: [] }
const build = extra => inboxItems({ ...EMPTY, ...extra })
const keys = rows => rows.map(r => r.key)

test('nothing anywhere is an empty inbox with nothing missing', () => {
  assert.deepEqual(build(), { now: [], later: [], tickets: [], counts: { now: 0, later: 0, tickets: 0 }, missing: [] })
})

test('the rows of Human review hold an agent up, each with its action; a marked ticket is folded apart', () => {
  const r = build({ human: human(ASK, SESSION, PERMIT, BLOCKED, HAND, TICKET) })
  const by = Object.fromEntries(r.now.map(x => [x.key, x]))
  assert.equal(by['ask:pay:n3'].action, 'answer')
  assert.deepEqual(by['ask:pay:n3'].open, { to: 'flow', id: 'pay', node: 'n3' })
  assert.deepEqual(by['ask:pay:n3'].ask, ASK.ask)
  assert.equal(by['session:s1'].action, 'reply')
  assert.equal(by['session:s2'].action, 'open') // a permission prompt: only VS Code can press it
  assert.deepEqual(by['session:s1'].open, { to: 'session', id: 's1' })
  assert.equal(by['blocked:exp'].action, 'open')
  assert.deepEqual(by['hand:ci'].open, { to: 'hand', id: 'ci' })
  assert.deepEqual(by['hand:ci'].progress, { done: 1, total: 4 })
  assert.ok(r.now.every(x => x.group === 'now'))
  assert.deepEqual(keys(r.tickets), ['ticket:ABC-110'])
  assert.equal(r.tickets[0].group, 'tickets')
  assert.deepEqual(r.tickets[0].open, { to: 'ticket', id: 'ABC-110' })
  assert.equal(by['ask:pay:n3'].from, 'Agent 2')
  assert.equal(by['ask:pay:n3'].since, T(9))
  assert.equal(by['ask:pay:n3'].reason, 'Which errors count?')
})

test('a group is ordered by kind, then the longest waiting first', () => {
  const late = { ...ASK, key: 'ask:b:n1', flowId: 'b', nodeId: 'n1', since: T(11) }
  const r = build({ human: human(HAND, late, BLOCKED, ASK, SESSION, PERMIT) })
  assert.deepEqual(keys(r.now), ['session:s2', 'session:s1', 'ask:pay:n3', 'ask:b:n1', 'blocked:exp', 'hand:ci'])
  assert.deepEqual([...NOW_KINDS], ['session', 'ask', 'undelivered', 'blocked', 'hand'])
  assert.deepEqual([...LATER_KINDS], ['output', 'alert', 'held', 'suggestion', 'pr'])
})

test('undeliveredOf finds the question steps whose answer has a delivery error, on flows still in play', () => {
  const flows = [
    { id: 'pay', title: 'Retry a failed payment', agent: 'Agent 2', status: 'open', updatedAt: T(9), nodes: [{ id: 'n1', type: 'step' }, { id: 'n3', type: 'ask', title: 'Which codes?', answer: 'yes', deliveryError: 'no session' }, { id: 'n4', type: 'ask', title: 'Fine', answer: 'yes' }] },
    { id: 'old', title: 'Old', agent: 'Agent 1', status: 'dropped', nodes: [{ id: 'n1', type: 'ask', deliveryError: 'x' }] },
    { id: 'arc', title: 'Archived', agent: 'Agent 1', status: 'done', archivedAt: T(1), nodes: [{ id: 'n1', type: 'ask', deliveryError: 'x' }] },
    null,
  ]
  assert.deepEqual(undeliveredOf(flows), [{ flowId: 'pay', nodeId: 'n3', title: 'Retry a failed payment', agent: 'Agent 2', question: 'Which codes?', error: 'no session', since: T(9) }])
  assert.deepEqual(undeliveredOf(null), [])
})

test('an answer that was not delivered is a row with Retry, and stands in for the question it answered', () => {
  const u = { flowId: 'pay', nodeId: 'n3', title: 'Retry a failed payment', agent: 'Agent 2', question: 'Which codes?', error: 'no session', since: T(9) }
  const r = build({ human: human(ASK, BLOCKED), undelivered: [u] })
  assert.deepEqual(keys(r.now), ['undelivered:pay:n3', 'blocked:exp'])
  const row = r.now[0]
  assert.equal(row.action, 'retry')
  assert.equal(row.reason, 'Your answer did not reach the agent: no session')
  assert.equal(row.flowId, 'pay')
  assert.equal(row.nodeId, 'n3')
  assert.deepEqual(row.open, { to: 'flow', id: 'pay', node: 'n3' })
})

test('an output waits for sign-off; its own pull request is a link on the row, another one is a row', () => {
  const prs = [
    { key: 'acme/shop#12', url: 'https://github.com/acme/shop/pull/12', number: 12, label: '#12', title: 'Invoice PDF', flow: { id: 'inv' }, agent: 'Agent 3', openedAt: T(4) },
    { key: 'acme/shop#13', url: 'https://github.com/acme/shop/pull/13', number: 13, label: '#13', title: 'Search index', flow: { id: 'idx' }, agent: 'Agent 1', openedAt: T(5), draft: true },
  ]
  const r = build({ outputs: { waiting: [{ id: 'inv', title: 'Invoice PDF', agent: 'Agent 3', finishedAt: T(3), overdue: false }, { id: 'tax', title: 'Tax table', agent: 'Agent 1', finishedAt: T(2), overdue: true }] }, prs })
  assert.deepEqual(keys(r.later), ['output:tax', 'output:inv', 'pr:acme/shop#13'])
  const inv = r.later[1]
  assert.equal(inv.action, 'complete')
  assert.deepEqual(inv.pr, { url: 'https://github.com/acme/shop/pull/12', label: '#12' })
  assert.equal(inv.reason, 'Finished: it waits for your sign-off.')
  assert.equal(r.later[0].reason, 'Finished a while ago and still waiting for your sign-off.')
  assert.equal(r.later[0].pr, undefined)
  const pr = r.later[2]
  assert.equal(pr.action, 'open')
  assert.deepEqual(pr.open, { to: 'url', href: 'https://github.com/acme/shop/pull/13' })
  assert.equal(pr.title, '#13 Search index')
  assert.equal(pr.reason, 'A draft pull request, open on GitHub.')
})

test('an alert is a row to dismiss; only a flow alert can be snoozed; a flow already holding an agent up gets no alert too', () => {
  const alerts = { alerts: [
    { key: 'stuck:idx:build', kind: 'stuck', text: 'Search index has stood at Build for 40 minutes.', flow: 'idx', agent: 'Agent 1', figures: { since: T(5) } },
    { key: 'stuck:pay:ask', kind: 'stuck', text: 'Retry a failed payment waited on you.', flow: 'pay', figures: { since: T(9) } },
    { key: 'spike:s9', kind: 'spike', text: 'Agent 3 used a lot.', session: 's9', agent: 'Agent 3', figures: {} },
    { key: 'daily:usd:2026-12-25', kind: 'daily', text: 'Today is past your limit.', figures: {} },
    { key: 'context:s8', kind: 'context', text: 'Agent 2 re-reads a long history.', session: 's8', agent: 'Agent 2', figures: {} },
  ] }
  const r = build({ human: human(ASK), alerts })
  // the one with a time first, then the rest by key
  assert.deepEqual(keys(r.later), ['alert:stuck:idx:build', 'alert:context:s8', 'alert:daily:usd:2026-12-25', 'alert:spike:s9'])
  const [stuck, context, daily, spike] = r.later
  assert.deepEqual([stuck.title, spike.title, daily.title, context.title], ['Taking long', 'Token spike', 'Daily limit', 'Long history'])
  assert.equal(stuck.action, 'dismiss')
  assert.equal(stuck.alertKey, 'stuck:idx:build')
  assert.equal(stuck.snooze, true)
  assert.equal(spike.snooze, false)
  assert.equal(stuck.reason, 'Search index has stood at Build for 40 minutes.')
  assert.deepEqual(stuck.open, { to: 'flow', id: 'idx' })
  assert.deepEqual(spike.open, { to: 'session', id: 's9' })
  assert.deepEqual(daily.open, { to: 'page', href: '#/agents' })
})

test('what Health paused or holds is a row with Resume or Release', () => {
  const health = { checks: [
    { id: 'refresh', extra: { collections: [{ id: 'sb', name: 'Switchboard', paused: true }, { id: 'gh', name: 'GitHub', paused: false }] } },
    { id: 'deliveries', extra: { held: [{ agent: 'Agent 2', items: 3 }, { agent: 'Agent 4', items: 1 }] } },
    { id: 'disk', extra: null },
  ] }
  const r = build({ health })
  assert.deepEqual(keys(r.later), ['held:deliveries:Agent 2', 'held:deliveries:Agent 4', 'held:refresh:sb'])
  const [two, four, sb] = r.later
  assert.equal(two.action, 'release')
  assert.equal(two.agent, 'Agent 2')
  assert.equal(two.reason, '3 deliveries kept. Release sends them in one paid turn.')
  assert.equal(four.reason, '1 delivery kept. Release sends it in one paid turn.')
  assert.equal(sb.action, 'resume')
  assert.equal(sb.collection, 'sb')
  assert.equal(sb.title, 'Ticket refresh paused: Switchboard')
  assert.deepEqual(sb.open, { to: 'page', href: '#/health' })
})

test('only an open suggestion is a row; a rule is marked so its Accept is a note', () => {
  const suggestions = { list: [
    { id: 'sg1', at: T(2), by: 'Master', kind: 'rule', target: 'Agent 2', text: 'Ask before a migration', why: '3 flows failed QA on one', state: 'open' },
    { id: 'sg2', at: T(3), by: 'Master', kind: 'process', text: 'Smaller flows', why: '5 flows over 2 days', state: 'open' },
    { id: 'sg3', at: T(4), by: 'Master', kind: 'fix', text: 'Done one', why: '1 flow', state: 'accepted' },
  ] }
  const r = build({ suggestions })
  assert.deepEqual(keys(r.later), ['suggestion:sg1', 'suggestion:sg2'])
  assert.equal(r.later[0].action, 'decide')
  assert.equal(r.later[0].rule, true)
  assert.equal(r.later[1].rule, false)
  assert.equal(r.later[0].title, 'Ask before a migration')
  assert.equal(r.later[0].reason, '3 flows failed QA on one')
  assert.equal(r.later[0].from, 'Master')
  assert.deepEqual(r.later[0].open, { to: 'page', href: '#/suggestions?id=sg1' })
})

test('a ticket a row already carries is not repeated in the folded tickets', () => {
  const carried = { ...TICKET, key: 'ticket:ABC-104', ticketId: 'ABC-104' }
  const r = build({ human: human(HAND, TICKET, carried) })
  assert.deepEqual(keys(r.tickets), ['ticket:ABC-110'])
})

test('the counts: the first group is the one number', () => {
  const r = build({ human: human(ASK, SESSION, TICKET), outputs: { waiting: [{ id: 'inv', title: 'Invoice PDF', agent: 'Agent 3', finishedAt: T(3) }] } })
  assert.deepEqual(r.counts, { now: 2, later: 1, tickets: 1 })
})

test('a source that could not be read is named and the rest still builds', () => {
  const r = inboxItems({ ...EMPTY, human: human(ASK), prs: null, alerts: null })
  assert.deepEqual(keys(r.now), ['ask:pay:n3'])
  assert.deepEqual(r.missing, [SOURCE_WORDS.alerts, SOURCE_WORDS.prs])
  assert.deepEqual(inboxItems().missing, Object.values(SOURCE_WORDS))
  assert.deepEqual(inboxItems().counts, { now: 0, later: 0, tickets: 0 })
})

test('a row of an unknown kind, or with no key, is left out, never a broken row', () => {
  const r = build({ human: human({ key: 'x:1', kind: 'mystery', title: 'What' }, null, ASK), alerts: { alerts: [{ kind: 'stuck', text: 'no key' }] }, prs: [{ title: 'no key' }] })
  assert.deepEqual(keys(r.now), ['ask:pay:n3'])
  assert.deepEqual(r.later, [])
})
