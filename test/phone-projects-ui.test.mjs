// Tests for the phone's Projects tab (public/phone-projects.js) and its place in the bottom bar (spec
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6). Browser scripts in a vm with a bare window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')
const ctx = vm.createContext({ window: {} })
for (const f of ['phone-state.js', 'phone-text.js', 'phone-chat.js', 'phone-view.js', 'phone-projects.js']) vm.runInContext(read(f), ctx)
const J = ctx.window.PhoneProjects
const V = ctx.window.PhoneView
const S = ctx.window.PhoneState

const NOW = new Date(2026, 11, 23, 14, 5).getTime()
const card = (extra = {}) => ({
  id: 'flinki-v2', name: 'Flinki <v2>', watched: true, state: 'working', waiting: 0, online: 2, busy: 1,
  latest: { agent: 'Agent <2>', text: 'Bash npm <test>', at: NOW - 200_000 },
  done: { today: 2, week: 3, prs: 1, open: 2 }, cost: { today: 2.3, week: 11.3, counting: false },
  broken: false, problems: [], asOf: null, ...extra,
})
const DATA = { builtAt: new Date(NOW).toISOString(), totals: { waiting: 1, working: 1, costToday: 2.3, counting: false }, projects: [card()], noticed: [{ name: 'Odyssey <app>', ide: 'Cursor', online: 2, busy: 1, waiting: 1, lastSeen: null }], more: { projects: 0, noticed: 0 } }

test('the bottom bar has five tabs, Projects second, and the address #projects opens it', () => {
  assert.deepEqual([...S.TABS], ['agents', 'projects', 'needs', 'outputs', 'talk'])
  assert.equal(S.routeOf('#projects').tab, 'projects')
  assert.equal(V.tabTitle('projects', 'Master'), 'Projects')
  const nav = V.nav('projects', null, 'Master')
  const keys = [...nav.matchAll(/data-ph-tab="([a-z]+)"/g)].map(m => m[1])
  assert.deepEqual(keys, [...S.TABS]) // the bar and the state list MUST CHANGE IN LOCKSTEP
  assert.match(nav, /data-ph-tab="projects" aria-current="page"/)
})

test('the bottom bar has one column per tab, so no tab wraps onto a second row under the content', () => {
  const rule = /\.ph-nav\s*\{([^}]*)\}/.exec(read('phone.css'))
  assert.ok(rule, 'phone.css has a .ph-nav rule')
  const cols = /grid-template-columns:\s*repeat\((\d+),/.exec(rule[1])
  assert.ok(cols, 'the .ph-nav rule sets its columns with repeat(N, ...)')
  assert.equal(Number(cols[1]), S.TABS.length) // MUST CHANGE IN LOCKSTEP with PhoneState.TABS
})

test('a card: name, tag, state in words, right now, the latest action, done and cost, all escaped', () => {
  const h = J.view(DATA, NOW)
  assert.match(h, /1 waiting on you · 1 agent working · \$2\.30 today \(estimate\)/)
  assert.match(h, /Flinki &lt;v2&gt;/)
  assert.match(h, /class="ph-proj-tag">watched</)
  assert.match(h, /class="ph-proj-state ph-proj-working">Working</)
  assert.match(h, /2 agents online, 1 working/)
  assert.match(h, /Agent &lt;2&gt;: Bash npm &lt;test&gt; · 14:01/)
  assert.match(h, /Done: 2 today, 3 in 7 days, 1 pull request, 2 open/)
  assert.match(h, /Cost \(estimate\): \$2\.30 today, \$11\.30 in 7 days/)
  assert.ok(!h.includes('<v2>') && !h.includes('<test>') && !h.includes('<app>'))
})

test('a latest step with no time shows the agent and the text, with nothing after them', () => {
  const h = J.view({ ...DATA, projects: [card({ latest: { agent: 'Agent 3', text: 'Read a file', at: null } })] }, NOW)
  assert.match(h, /Agent 3: Read a file<\/p>/)
  assert.ok(!h.includes('Read a file ·'))
})

test('the only thing to press on a card is Look inside, and only on a card that can be read and whose id is a project id', () => {
  const h = J.view({ ...DATA, projects: [card(), card({ id: 'side', watched: false }), card({ id: 'Not An Id' }), card({ id: 'gone', broken: true })] }, NOW)
  assert.ok(!/<a |<form|<input/.test(h))
  assert.deepEqual([...h.matchAll(/<button[^>]*>/g)].map(m => m[0]), ['<button type="button" class="ph-btn" data-ph-project="flinki-v2">', '<button type="button" class="ph-btn" data-ph-project="side">'])
  assert.equal([...h.matchAll(/>Look inside</g)].length, 2)
  assert.match(h, /class="ph-proj-tag">not watched</)
})

test('states, counting, as of, a broken card and what was left out', () => {
  assert.match(J.view({ ...DATA, projects: [card({ state: 'waiting', waiting: 3 })] }, NOW), /Waiting on you: 3/)
  for (const [state, word] of [['stuck', 'Stuck'], ['idle', 'Idle'], ['offline', 'Offline']]) assert.ok(J.view({ ...DATA, projects: [card({ state })] }, NOW).includes(`ph-proj-${state}">${word}<`), state)
  assert.match(J.view({ ...DATA, projects: [card({ cost: { today: 0, week: 0, counting: true } })] }, NOW), /Cost: counting/)
  assert.match(J.view({ ...DATA, projects: [card({ asOf: new Date(2026, 11, 23, 13, 50).toISOString() })] }, NOW), /as of 13:50/)
  const broken = J.view({ ...DATA, projects: [card({ broken: true, problems: ['The data folder of <Side> is missing.'] })] }, NOW)
  assert.match(broken, /The data folder of &lt;Side&gt; is missing\./)
  assert.ok(!broken.includes('Done:'))
  assert.match(J.view({ ...DATA, more: { projects: 3, noticed: 1 } }, NOW), /3 more projects and 1 more folder are on the PC\./)
})

test('noticed folders have their own heading; none means no heading', () => {
  const h = J.view(DATA, NOW)
  assert.match(h, /Also running on this PC/)
  assert.match(h, /Odyssey &lt;app&gt;/)
  assert.match(h, /Online · Cursor · 2 agents, 1 working · 1 waiting on you/)
  assert.ok(!J.view({ ...DATA, noticed: [] }, NOW).includes('Also running on this PC'))
  assert.match(J.view({ ...DATA, noticed: [{ name: 'Old', ide: null, online: 0, busy: 0, waiting: 0, lastSeen: new Date(2026, 11, 22, 9).toISOString() }] }, NOW), /Offline · last seen 22 Dec/)
})

test('nothing from the data reaches an attribute raw: a quote in any field cannot close one', () => {
  const nasty = `x"><b a='1'>&y`
  const projects = [card({ id: nasty, name: nasty, state: nasty, problems: [nasty], latest: { agent: nasty, text: nasty, at: NOW }, asOf: nasty }), card({ id: nasty, broken: true, problems: [nasty] })]
  const noticed = [{ key: nasty, name: nasty, folder: nasty, ide: nasty, online: 1, busy: 0, waiting: 0, lastSeen: null }, { key: nasty, name: nasty, ide: nasty, online: 0, lastSeen: nasty }]
  const h = J.view({ ...DATA, projects, noticed }, NOW)
  assert.ok(!h.includes(nasty), 'the raw value is never drawn')
  assert.ok(h.includes('x&quot;&gt;&lt;b a=&#39;1&#39;&gt;&amp;y'), 'it is drawn escaped')
  // the only attributes the tab writes are its own classes and role, and each one closes where it should
  for (const tag of h.match(/<[^>]+>/g)) assert.match(tag, /^<\/?[a-z0-9]+(\s+(class|role)="[a-z0-9 -]*")*>$/, tag)
  assert.match(h, /class="ph-proj-state ph-proj-idle"/) // a state that is not one of the five is drawn as idle, never as a class from the data
})

test('before the first answer the tab says it is reading', () => {
  assert.match(J.view(null, NOW), /Reading the projects…/)
  assert.match(J.view({ builtAt: null, totals: {}, projects: [], noticed: [], more: {} }, NOW), /Reading the projects…/)
})

test('the page loads the tab script, the server serves it, and the app draws and polls it', () => {
  assert.match(read('phone.html'), /<script src="\/phone\/phone-projects\.js"><\/script>/)
  // the script tags, not the first mention: the page's own comment names phone-app.js above every script
  assert.ok(read('phone.html').indexOf('<script src="/phone/phone-projects.js">') < read('phone.html').indexOf('<script src="/phone/phone-app.js">'))
  assert.match(fs.readFileSync(path.join(ROOT, 'phone-server.mjs'), 'utf8'), /'\/phone\/phone-projects\.js': \['phone-projects\.js', 'text\/javascript; charset=utf-8'\]/)
  const app = read('phone-app.js')
  assert.match(app, /'PhoneProjects'/)
  assert.match(app, /call\('GET', '\/phone\/api\/projects'\)/)
  assert.match(app, /window\.PhoneProjects\.view\(st\.projects, Date\.now\(\)\)/)
  assert.equal([...app.matchAll(/loadProjects\(\)/g)].length, 6) // defined once, then: the poll, coming back to the page, changing tab, signing in, Back from a look inside
  assert.equal([...app.matchAll(/orch: null, projects: null/g)].length, 2) // the state, and signing out forgets the cards
})
