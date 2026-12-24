// Tests for the rail's pages (public/rail-groups.js): ONE definition decides which page sits in which group and in
// what order, and a feature adds its link by name through RailGroups.add, never by appending HTML to the end of the
// rail. The shell (public/shell.js) registers the links of the later features (the bank, Routing, Lessons, Learn, Evaluation)
// through it. Since 2026-12-24 the rail itself shows only six pages (RailGroups.rail) and a More button; every other
// page is in More, in its group. Browser scripts in a vm with a bare window: only the pure halves run.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = f => fs.readFileSync(path.join(HERE, '..', 'public', f), 'utf8')
const plain = v => JSON.parse(JSON.stringify(v))

/** rail-groups.js alone, with a console that records its warnings. */
function bare() {
  const warnings = []
  const window = {}
  vm.runInNewContext(read('rail-groups.js'), { window, console: { warn: (...a) => warnings.push(a.join(' ')) } })
  return { R: window.RailGroups, warnings }
}
/** rail-groups.js then shell.js, as index.html loads them: the shell registers the later features' links. */
function withShell() {
  const warnings = []
  const window = {}
  const ctx = { window, console: { warn: (...a) => warnings.push(a.join(' ')) } }
  vm.runInNewContext(read('rail-groups.js'), ctx)
  vm.runInNewContext(read('shell.js'), ctx)
  return { R: window.RailGroups, Shell: window.Shell, warnings }
}
const views = g => g.entries.map(e => e.view)
const entry = (view, label = view) => ({ view, href: `#/${view}`, label, icon: '<path d="M1 1h2"/>' })

// ═══ the groups ═══

test('the pages are in four groups in order, Work, Agents, Quality and Tools and history, each page in its place', () => {
  const { R, warnings } = withShell()
  const groups = plain(R.groups())
  assert.deepEqual(groups.map(g => g.id), ['work', 'agents', 'quality', 'tools'])
  assert.deepEqual(groups.map(g => g.label), ['Work', 'Agents', 'Quality', 'Tools and history'])
  assert.deepEqual(groups.map(views), [
    ['home', 'projects', 'flows', 'tickets'],
    ['agents', 'subagents', 'bank', 'routing', 'health'],
    ['qa', 'lessons', 'learn', 'evaluation', 'suggestions'],
    ['script', 'timeline', 'archive', 'glossary'],
  ])
  assert.deepEqual(warnings, [], 'the shell registers its links without a warning')
})

// ═══ the six pages on the rail itself ═══

test('the rail shows six pages: Home, All projects, Flows, Tickets, Agents and QA, in the order of the groups', () => {
  const { R } = withShell()
  assert.deepEqual(plain(R.rail()), ['home', 'projects', 'flows', 'tickets', 'agents', 'qa'])
  const inGroupOrder = R.groups().flatMap(g => g.entries.map(e => e.view)).filter(v => R.rail().includes(v))
  assert.deepEqual(plain(R.rail()), plain(inGroupOrder), 'the same order as the palette and the Tab order')
  for (const v of R.rail()) assert.ok(R.linkFor(v), v)
  assert.ok(R.rail().length <= 6, 'a seventh page goes into More, never onto the rail')
})

test('rail() leaves out a page nobody registered, and hands out a copy', () => {
  const { R } = bare() // without the shell, All projects has no link yet
  assert.deepEqual(plain(R.rail()), ['home', 'flows', 'tickets', 'agents', 'qa'])
  R.rail().length = 0
  assert.equal(R.rail().length, 5)
})

test('pagesHtml: the rail links in a row, no group and no heading, only the current page marked', () => {
  const { R } = withShell()
  const html = R.pagesHtml(R.rail(), 'tickets')
  assert.deepEqual([...html.matchAll(/<a class="rail-item" href="[^"]+" data-view="([a-z]+)"/g)].map(m => m[1]), plain(R.rail()))
  assert.doesNotMatch(html, /rail-group|<h2/)
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1)
  assert.match(html, /data-view="tickets" title="Tickets" aria-current="page"/)
  assert.doesNotMatch(R.pagesHtml(R.rail()), /aria-current/)
  assert.equal(R.pagesHtml(['nope', 7, null]), '', 'a view with no link draws nothing')
  assert.equal(R.pagesHtml(undefined), '')
})

test('every page keeps its address, its name and an icon', () => {
  const { R, Shell } = withShell()
  const want = { home: '#/home', flows: '#/flows', tickets: '#/tickets', script: '#/generators', agents: '#/agents', subagents: '#/subagents', bank: '#/bank', routing: '#/routing', qa: '#/qa', lessons: '#/lessons', learn: '#/learn', evaluation: '#/evaluation', suggestions: '#/suggestions', health: '#/health', timeline: '#/timeline', archive: '#/archive', glossary: '#/glossary', settings: '#/settings' }
  for (const [view, href] of Object.entries(want)) {
    const e = R.linkFor(view)
    assert.equal(e?.href, href, view)
    assert.equal(Shell.resolve(href).view, view, `${href} opens ${view}`)
    assert.match(e.icon, /<(path|circle)/, `${view} has an icon`)
  }
  assert.equal(R.linkFor('script').label, 'Generators')
  assert.equal(R.linkFor('bank').label, 'Orchestration bank')
  assert.equal(R.linkFor('archive').label, 'Flow archive')
})

test('Settings is a link in the bottom block, not in a group', () => {
  const { R } = withShell()
  assert.deepEqual(plain(R.foot().map(e => e.view)), ['settings'])
  assert.ok(!R.groups().some(g => g.entries.some(e => e.view === 'settings')))
})

test('every view the shell routes has exactly one rail entry: a new page without one fails here', () => {
  const { R, Shell } = withShell()
  const all = [...R.groups().flatMap(g => g.entries), ...R.foot()].map(e => e.view)
  // `agent` is the live view of one session: it lights Agents or Subagents (Shell.railFor) and has no entry of its own.
  for (const view of Shell.views.filter(v => v !== 'agent')) {
    assert.equal(all.filter(v => v === view).length, 1, `${view} has exactly one rail entry`)
  }
  for (const view of all) assert.ok(Shell.views.includes(view), `${view} on the rail is a page the shell routes`)
})

test('linkFor: an unknown or non-string view is null', () => {
  const { R } = bare()
  assert.equal(R.linkFor('nope'), null)
  assert.equal(R.linkFor(undefined), null)
  assert.equal(R.linkFor({}), null)
})

test('groups() hands out copies: changing one never changes the rail', () => {
  const { R } = bare()
  const g = R.groups()
  g[0].entries.length = 0
  g.pop()
  assert.equal(R.groups().length, 4)
  assert.ok(R.groups()[0].entries.length > 0)
})

// ═══ add ═══

test('add places a link right after the named one, inside the named group', () => {
  const { R, warnings } = bare()
  assert.equal(R.add('work', entry('drafts', 'Drafts'), { after: 'flows' }), true)
  assert.deepEqual(plain(views(R.groups()[0])), ['home', 'flows', 'drafts', 'tickets'])
  assert.deepEqual(warnings, [])
})

test('add without after goes to the end of its group, never to the end of the rail', () => {
  const { R } = bare()
  R.add('quality', entry('audit', 'Audit'))
  const groups = R.groups()
  assert.equal(views(groups[2]).at(-1), 'audit')
  assert.notEqual(views(groups.at(-1)).at(-1), 'audit')
})

test('add into an unknown group puts the link in a final More group, with one console warning', () => {
  const { R, warnings } = bare()
  assert.equal(R.groups().some(g => g.id === 'more'), false, 'no More group while nothing is in it')
  assert.equal(R.add('Tools', entry('lab', 'Lab')), true)
  const groups = R.groups()
  assert.deepEqual(plain(groups.at(-1)), { id: 'more', label: 'More', entries: [entry('lab', 'Lab')] })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /Tools/)
  assert.match(warnings[0], /lab/)
})

test('add after a link that is not in the group puts it at the end of the group, with one warning', () => {
  const { R, warnings } = bare()
  R.add('tools', entry('notes', 'Notes'), { after: 'nope' })
  assert.equal(views(R.groups()[3]).at(-1), 'notes')
  assert.equal(warnings.length, 1)
})

test('add refuses a view that already has a link, and an entry that is not whole, each with one warning', () => {
  const { R, warnings } = bare()
  assert.equal(R.add('work', entry('flows', 'Flows again')), false)
  assert.equal(R.groups().flatMap(g => g.entries).filter(e => e.view === 'flows').length, 1)
  const bad = [
    null,
    'flows',
    { href: '#/x', label: 'X', icon: '' },
    { view: 'x', label: 'X', icon: '' },
    { view: 'x', href: 'https://example.com', label: 'X', icon: '' },
    { view: 'x', href: '#/x', label: '', icon: '' },
    { view: 'x', href: '#/x', label: 'X'.repeat(41), icon: '' },
    { view: 'x', href: '#/x', label: 42, icon: '' },
    { view: 'X Y', href: '#/x', label: 'X', icon: '' },
    { view: 'x', href: '#/x', label: 'X', icon: 7 },
  ]
  for (const b of bad) assert.equal(R.add('work', b), false, JSON.stringify(b))
  assert.equal(warnings.length, 1 + bad.length)
  assert.equal(R.linkFor('x'), null)
})

// ═══ the markup ═══

test('navHtml: each group is a labelled group with a heading, and the links follow the groups (the Tab order)', () => {
  const { R } = withShell()
  const html = R.navHtml(R.groups())
  const heads = [...html.matchAll(/<div class="rail-group" role="group" aria-labelledby="(rg-[a-z]+)">\s*<div class="rail-group-head"><h2 class="rail-group-label" id="([^"]+)">([^<]+)<\/h2><\/div>/g)]
  assert.deepEqual(heads.map(m => m[3]), ['Work', 'Agents', 'Quality', 'Tools and history'])
  for (const m of heads) assert.equal(m[1], m[2], 'the group is labelled by its own heading')
  const order = [...html.matchAll(/<a class="rail-item" href="[^"]+" data-view="([a-z]+)"/g)].map(m => m[1])
  assert.deepEqual(order, plain(R.groups().flatMap(g => g.entries.map(e => e.view))))
  assert.doesNotMatch(html, /tabindex="[1-9]/, 'no tabindex jumps out of the group order')
})

test('navHtml: only the current page is marked, and labels are escaped', () => {
  const { R } = bare()
  R.add('work', entry('odd', 'A <b>&</b>'))
  const html = R.navHtml(R.groups(), 'flows')
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1)
  assert.match(html, /data-view="flows" title="Flows" aria-current="page"/)
  assert.match(html, /A &lt;b&gt;&amp;&lt;\/b&gt;/)
  assert.doesNotMatch(R.navHtml(R.groups()), /aria-current/)
})

test('linkHtml draws one rail link: the icon in its box, the label beside it', () => {
  const { R } = bare()
  assert.equal(
    R.linkHtml(entry('flows', 'Flows')),
    '<a class="rail-item" href="#/flows" data-view="flows" title="Flows"><span class="rail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 1h2"/></svg></span><span class="rail-label">Flows</span></a>',
  )
})

// ═══ the shell draws the rail from it ═══

test('the shell draws the rail from RailGroups (its six pages, then More) and appends no link of its own', () => {
  const shell = read('shell.js')
  assert.match(shell, /<nav class="rail-nav" aria-label="Pages">\$\{R\.pagesHtml\(R\.rail\(\)\)\}\s*<button type="button" class="rail-item rail-more-btn" id="railMore"[^>]*>[^\n]*<\/button>\s*<\/nav>/)
  assert.doesNotMatch(shell, /R\.navHtml\(R\.groups\(\)\)/, 'the groups are drawn in More, not on the rail')
  assert.doesNotMatch(shell, /insertAdjacentHTML/, 'nothing is appended to the rail after it is drawn')
  for (const [view, group, after] of [['projects', 'work', 'home'], ['bank', 'agents', 'subagents'], ['routing', 'agents', 'bank'], ['lessons', 'quality', 'qa'], ['learn', 'quality', 'lessons'], ['evaluation', 'quality', 'learn']]) {
    assert.match(shell, new RegExp(`RailGroups\\?\\.add\\('${group}', \\{ view: '${view}'[^\\n]*\\{ after: '${after}' \\}\\)`), view)
  }
})

test('the brand mark is not a second Home entry: out of the Tab order and hidden from screen readers', () => {
  const shell = read('shell.js')
  assert.match(shell, /<a class="rail-item rail-brand" href="#\/home" tabindex="-1" aria-hidden="true" title="Home">/)
  assert.doesNotMatch(shell, /rail-brand"[^>]*data-view/)
})

test('the active page is lit by its one rail link, and a lit link scrolls into the rail when the rail is short', () => {
  const shell = read('shell.js')
  assert.match(shell, /rail\.querySelectorAll\('a\.rail-item\[data-view\]'\)\.forEach\(a => \{/)
  assert.match(shell, /scrollIntoView\?\.\(\{ block: 'nearest' \}\)/)
})

test('the bottom block: Ask, Alerts, Spend, the Phone on slot, Settings, in that order; Theme is on the Settings page', () => {
  const shell = read('shell.js')
  const bottom = shell.slice(shell.indexOf('<div class="rail-bottom">'))
  const at = s => bottom.indexOf(s)
  const order = ['id="railAsk"', 'id="railAlerts"', 'id="railSpend"', 'id="railPhone"', "R.linkHtml(R.linkFor('settings'))"]
  for (const s of order) assert.ok(at(s) > 0, s)
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`)
  assert.doesNotMatch(shell, /themeToggle|theme-sun|theme-moon/, 'no theme button on the rail')
  assert.ok(at('id="railMore"') < 0, 'More sits with the pages, not in the bottom block')
})

test('the Phone on badge fills its own slot in the bottom block; it never appends to the page links', () => {
  const src = read('phone-notice.js')
  assert.match(src, /getElementById\('railPhone'\)/)
  assert.doesNotMatch(src, /rail-nav|insertAdjacentHTML/)
})

// ═══ wiring ═══

test('index.html loads rail-groups.js before the shell and the palette, and npm run check covers it', () => {
  const html = read('index.html')
  const at = s => html.indexOf(`<script src="${s}"></script>`)
  assert.ok(at('rail-groups.js') > 0)
  assert.ok(at('rail-groups.js') < at('shell.js'))
  assert.ok(at('rail-groups.js') < at('palette.js'))
  const pkg = fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')
  assert.match(pkg, /node --check public\/rail-groups\.js/)
})

// ═══ the look (shell.css) ═══

const SHELL_CSS = read('shell.css')
/** The body of the first `@media <query> {...}` block, braces balanced. */
function media(css, query) {
  const at = css.indexOf(`@media ${query}`)
  let i = css.indexOf('{', at)
  const start = i + 1
  for (let depth = 1; depth; ) {
    i++
    if (css[i] === '{') depth++
    else if (css[i] === '}') depth--
  }
  return css.slice(start, i)
}
/** The body of the rule whose selector is exactly `sel`, at the start of a line. */
function rule(css, sel) {
  const at = css.replace(/\r\n/g, '\n').indexOf(`\n${sel} {`)
  if (at < 0) return ''
  const body = css.replace(/\r\n/g, '\n').slice(at)
  return body.slice(body.indexOf('{') + 1, body.indexOf('}'))
}

test('on a short window only the page links scroll, inside the rail; the bottom block stays and nothing scrolls sideways', () => {
  const nav = rule(SHELL_CSS, '.rail-nav')
  assert.match(nav, /flex:\s*1 1 auto/)
  assert.match(nav, /min-height:\s*0/)
  assert.match(nav, /overflow-y:\s*auto/)
  assert.match(nav, /overflow-x:\s*hidden/)
  assert.match(rule(SHELL_CSS, '.rail-bottom'), /flex:\s*none/)
  assert.match(rule(SHELL_CSS, '.rail-top'), /flex:\s*none/)
})

test('the rail has no groups of its own any more: the group heads are styled with More, where they are drawn', () => {
  assert.doesNotMatch(SHELL_CSS, /\.rail-group/, 'shell.css no longer styles a group')
  assert.doesNotMatch(SHELL_CSS, /theme-sun|theme-moon|theme-dot|#themeToggle/, 'nor a theme button')
  const more = read('rail-more.css').replace(/\r\n/g, '\n')
  assert.match(rule(more, '.rail-group-head::before'), /border-top:\s*1px solid var\(--line\)/)
  const label = rule(more, '.rail-group-label')
  assert.match(label, /font-size:\s*11px/)
  assert.match(label, /color:\s*var\(--faint\)/)
  assert.doesNotMatch(label, /opacity:\s*0/, 'a group name in More always shows')
})

// Found in the browser, 2026-12-24: once the groups were gone the links were direct children of the scrolling
// column, and on a 480 px high window they were squashed to 34 px instead of scrolling.
test('a rail row keeps its height: on a very short window the links scroll, they are not squashed', () => {
  const item = rule(SHELL_CSS, '.rail-item')
  assert.match(item, /flex:\s*none/)
  assert.match(item, /height:\s*36px/)
  // the phone bar gives each entry an equal share instead, later in the file at the same weight
  assert.match(media(SHELL_CSS, '(max-width: 720px)'), /\.rail-item, #railAlerts, #railAlerts \.nt-bell \{ flex: 1 1 0;/)
})

test('the phone bar keeps one row without a second Home', () => {
  const phone = media(SHELL_CSS, '(max-width: 720px)')
  assert.match(phone, /\.rail-top, \.rail-nav, \.rail-bottom \{ display: contents; \}/)
  assert.match(phone, /\.rail-bottom::before, \.rail-brand \{ display: none; \}/)
})
