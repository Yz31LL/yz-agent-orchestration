// Tests for public/all-projects.js (the All projects page, spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3) and its place in the shell. Browser scripts
// in a vm with a bare window: only the pure half runs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')
const w = {}
vm.runInNewContext(read('all-projects.js'), { window: w })
const A = w.AllProjects

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const card = (extra = {}) => ({
  id: 'flinki-v2', name: 'Flinki <v2>', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
  latest: { agent: 'Agent <2>', text: 'Bash npm <test>', at: NOW - 200_000 },
  done: { today: 2, week: 3, prs: 1, open: 2, solo: 1 },
  cost: { today: 2.3, week: 11.3, counting: false, parts: { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: 2, agentsWeek: 10 } },
  problems: [], broken: false, asOf: null, ...extra,
})
const noticed = (extra = {}) => ({ key: 'd:/odyssey', name: 'Odyssey <app>', folder: 'D:/Odyssey', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null, ...extra })

test('the five states have their exact words', () => {
  assert.deepEqual({ ...A.WORDS }, { waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' })
})

test('an age is said in whole units, and under a minute is just now (so a card does not change every round)', () => {
  assert.equal(A.ageText(NOW - 40_000, NOW), 'just now')
  assert.equal(A.ageText(NOW - 60_000, NOW), '1 min ago')
  assert.equal(A.ageText(NOW - 59 * 60_000, NOW), '59 min ago')
  assert.equal(A.ageText(NOW - 3 * 3_600_000, NOW), '3 h ago')
  assert.equal(A.ageText(NOW - 2 * 86_400_000, NOW), '2 d ago')
  assert.equal(A.ageText(NOW + 5000, NOW), 'just now') // a clock a little ahead is not a negative age
  assert.equal(A.ageText(null, NOW), '')
  assert.equal(A.ageText(NaN, NOW), '')
})

test('money is dollars and cents; a time is the local hour and minute', () => {
  assert.equal(A.money(2.3), '$2.30')
  assert.equal(A.money(0), '$0.00')
  assert.equal(A.money(undefined), '$0.00')
  assert.equal(A.clock(new Date(2026, 11, 23, 9, 5).toISOString()), '09:05')
  assert.equal(A.clock('never'), '')
})

test('a full card: name, tag, state in words, right now, latest step, done and cost, all escaped', () => {
  const h = A.cardHtml(card(), NOW)
  assert.match(h, /data-ap-card="flinki-v2"/)
  assert.match(h, /class="card ap-card is-working"/)
  assert.match(h, /Flinki &lt;v2&gt;/)
  assert.match(h, /<span class="ap-tag">watched<\/span>/)
  assert.match(h, /<p class="ap-state ap-working">.*Working<\/p>/)
  assert.match(h, /2 agents online, 1 working/)
  assert.match(h, /Agent &lt;2&gt;: Bash npm &lt;test&gt;.*3 min ago/)
  assert.match(h, /2 today · 3 in 7 days · 1 pull request · 2 open/)
  assert.match(h, /1 solo walkthrough running/)
  assert.match(h, /Cost \(estimate\)/)
  assert.match(h, /\$2\.30 today · \$11\.30 in 7 days/)
  assert.match(h, /title="Today: \$0\.30 the dashboard, \$2\.00 the agents\. 7 days: \$1\.30 the dashboard, \$10\.00 the agents\."/)
  assert.match(h, /<span class="ap-sr">Today: \$0\.30 the dashboard, \$2\.00 the agents\. 7 days: \$1\.30 the dashboard, \$10\.00 the agents\.<\/span><\/dd>/) // the split is read out, never hover only
  assert.ok(!h.includes('<v2>') && !h.includes('<test>') && !h.includes('<2>'))
})

test('the watched card opens its own pages; any other offers Switch to this project', () => {
  assert.match(A.cardHtml(card(), NOW), /<a class="link" href="#\/agents">Open<\/a>/)
  assert.ok(!A.cardHtml(card(), NOW).includes('data-ap-switch'))
  const other = A.cardHtml(card({ id: 'side', watched: false }), NOW)
  assert.match(other, /<span class="ap-tag">not watched<\/span>/)
  assert.match(other, /<button type="button" class="ap-btn" data-ap-switch="side">Switch to this project<\/button>/)
})

test('each state says itself in words; waiting says how many', () => {
  assert.match(A.cardHtml(card({ state: 'waiting', waiting: 3 }), NOW), /Waiting on you: 3/)
  for (const [state, word] of [['stuck', 'Stuck'], ['idle', 'Idle'], ['offline', 'Offline']]) {
    const h = A.cardHtml(card({ state }), NOW)
    assert.ok(h.includes(`ap-state ap-${state}`), state)
    assert.ok(h.includes(word), word)
  }
  assert.match(A.cardHtml(card({ state: 'nonsense' }), NOW), /ap-state ap-idle/) // an unknown state is drawn as idle, never as markup
})

test('one agent and one of each figure are said in the singular; nothing online says so', () => {
  const h = A.cardHtml(card({ online: 1, busy: 0, done: { today: 1, week: 1, prs: 2, open: 1, solo: 0 } }), NOW)
  assert.match(h, /1 agent online, none working/)
  assert.match(h, /1 today · 1 in 7 days · 2 pull requests · 1 open/)
  assert.ok(!h.includes('solo walkthrough'))
  assert.match(A.cardHtml(card({ online: 0, busy: 0, latest: null }), NOW), /No agent online/)
})

test('cost still being counted says counting where the figure goes', () => {
  const h = A.cardHtml(card({ cost: { today: 0.3, week: 1.3, counting: true, parts: { turnsToday: 0.3, turnsWeek: 1.3, agentsToday: null, agentsWeek: null } } }), NOW)
  assert.match(h, /<dd[^>]*>counting<\/dd>/)
  assert.ok(!h.includes('$0.30 today'))
  assert.ok(!h.includes('ap-sr'))
})

test('a card read earlier says as of and the time; a broken card shows its lines instead of figures', () => {
  const old = A.cardHtml(card({ asOf: new Date(2026, 11, 23, 13, 50).toISOString() }), NOW)
  assert.match(old, /<p class="ap-asof">as of 13:50<\/p>/)
  const broken = A.cardHtml(card({ broken: true, problems: ['The data folder of <Side> is missing.'] }), NOW)
  assert.match(broken, /<p class="ap-problem">The data folder of &lt;Side&gt; is missing\.<\/p>/)
  assert.ok(!broken.includes('ap-figs') && !broken.includes('agents online'))
  const noted = A.cardHtml(card({ problems: ['2 flow files could not be read and are left out.'] }), NOW)
  assert.match(noted, /ap-problem/)
  assert.match(noted, /ap-figs/) // a card that is not broken keeps its figures under the line
})

test('a noticed folder: its name, online with the IDE and agents, what waits, and Add as project', () => {
  const h = A.noticedHtml(noticed())
  assert.match(h, /data-ap-noticed="d:\/odyssey"/)
  assert.match(h, /Odyssey &lt;app&gt;/)
  assert.match(h, /Online · Cursor · 2 agents, 1 working · 1 waiting on you/)
  assert.match(h, /<button type="button" class="ap-btn" data-ap-add="d:\/odyssey">Add as project<\/button>/)
  const off = A.noticedHtml(noticed({ online: 0, busy: 0, waiting: 0, ide: null, lastSeen: new Date(2026, 11, 22, 9).toISOString() }))
  assert.match(off, /Offline · last seen 22 Dec/)
  assert.ok(!off.includes('waiting on you'))
  assert.match(A.noticedHtml(noticed({ ide: null, busy: 0, waiting: 0, online: 1 })), /Online · 1 agent, none working/)
})

test('the strip sums what waits, who works and today cost; a failed read says as of', () => {
  const h = A.stripHtml({ waiting: 2, working: 4, costToday: 3.5, counting: false }, null)
  assert.match(h, /data-ap-strip/)
  assert.match(h, /<b>2<\/b> waiting on you/)
  assert.match(h, /<b>4<\/b> agents working/)
  assert.match(h, /<b>\$3\.50<\/b> today \(estimate\)/)
  assert.match(A.stripHtml({ waiting: 1, working: 1, costToday: 1, counting: true }, null), /<b>counting<\/b> today/)
  assert.match(A.stripHtml({ waiting: 1, working: 1, costToday: 1, counting: false }, '13:50'), /as of 13:50/)
})

test('the page: the strip, the cards in the order given, then the noticed folders under their own heading', () => {
  const data = { builtAt: new Date(NOW).toISOString(), totals: { waiting: 0, working: 1, costToday: 2.3, counting: false }, projects: [card({ id: 'b' }), card({ id: 'a', watched: false })], noticed: [noticed()] }
  const h = A.pageHtml(data, NOW, null)
  assert.ok(h.indexOf('data-ap-strip') < h.indexOf('data-ap-grid'))
  assert.ok(h.indexOf('data-ap-card="b"') < h.indexOf('data-ap-card="a"'))
  assert.match(h, /<h2 class="ap-h">Also running on this machine<\/h2>/)
  assert.ok(h.indexOf('data-ap-card="a"') < h.indexOf('data-ap-noticed-grid'))
  assert.ok(!A.pageHtml({ ...data, noticed: [] }, NOW, null).includes('Also running on this machine'))
  const p = A.parts(data, NOW, null)
  assert.deepEqual(p.cards.map(c => c[0]), ['b', 'a'])
  assert.deepEqual(p.noticed.map(c => c[0]), ['d:/odyssey'])
  assert.equal(p.cards[0][1], A.cardHtml(data.projects[0], NOW))
})

test('before the first answer the page says it is reading; a read that failed says so with the time it last worked', () => {
  assert.match(A.pageHtml(null, NOW, null), /role="status">Reading the projects…/)
  assert.match(A.pageHtml({ builtAt: null, totals: {}, projects: [], noticed: [] }, NOW, null), /Reading the projects…/)
  assert.match(A.pageHtml(null, NOW, NOW), /The dashboard is not answering\./)
  const data = { builtAt: new Date(2026, 11, 23, 13, 50).toISOString(), totals: { waiting: 0, working: 0, costToday: 0, counting: false }, projects: [card()], noticed: [] }
  assert.match(A.pageHtml(data, NOW, NOW), /as of 13:50/)
})

test('sameOrder compares the ids of two lists of parts', () => {
  assert.equal(A.sameOrder([['a', 'x'], ['b', 'y']], [['a', 'z'], ['b', 'y']]), true)
  assert.equal(A.sameOrder([['a', 'x'], ['b', 'y']], [['b', 'y'], ['a', 'x']]), false)
  assert.equal(A.sameOrder([['a', 'x']], [['a', 'x'], ['b', 'y']]), false)
  assert.equal(A.sameOrder([], []), true)
})
