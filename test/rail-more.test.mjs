// Tests for More (public/rail-groups.js rail, bar and more; public/rail-more.js; public/rail-more.css).
// The rail had grown to 18 page links: on a 768 px high window they scrolled, and closed, seven icons were cut off.
// Since 2026-12-24 the rail shows six pages (Home, All projects, Flows, Tickets, Agents, QA) and a More button; More
// opens a panel beside the rail with every other page in its group. Under 720 px the rail is a bar along the bottom
// with four pages, More and Ask; there More is a sheet that also holds Alerts, Spend today, Phone on and Settings.
// The pure halves run in a vm with a bare window; the stylesheet and the page are read as text.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = f => fs.readFileSync(path.join(HERE, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n')
const plain = v => JSON.parse(JSON.stringify(v))

/** rail-groups.js, shell.js, then rail-more.js, as index.html loads them (no document: the pure halves only). */
function load() {
  const window = {}
  const ctx = { window, console: { warn: () => {} } }
  for (const f of ['rail-groups.js', 'shell.js', 'rail-more.js']) vm.runInNewContext(read(f), ctx)
  return { R: window.RailGroups, M: window.RailMore, Shell: window.Shell }
}
const viewsOf = groups => plain(groups.map(g => g.entries.map(e => e.view)))

// ═══ which pages are on the rail, which in More ═══

test('More holds every page that is not on the rail, in its group: twelve pages in three groups', () => {
  const { R } = load()
  const more = R.more()
  assert.deepEqual(plain(more.map(g => g.label)), ['Agents', 'Quality', 'Tools and history'])
  assert.deepEqual(viewsOf(more), [['subagents', 'bank', 'routing', 'health'], ['lessons', 'learn', 'evaluation', 'suggestions'], ['script', 'timeline', 'archive', 'glossary']])
})

test('the phone bar holds Home, Flows, Tickets and Agents; its More also holds All projects and QA', () => {
  const { R } = load()
  assert.deepEqual(plain(R.bar()), ['home', 'flows', 'tickets', 'agents'])
  for (const v of R.bar()) assert.ok(R.linkFor(v), v)
  for (const v of R.bar()) assert.ok(R.rail().includes(v), `${v} is on the wide rail too`)
  const more = R.more(R.bar())
  assert.deepEqual(plain(more.map(g => g.label)), ['Work', 'Agents', 'Quality', 'Tools and history'])
  assert.deepEqual(viewsOf(more), [['projects'], ['subagents', 'bank', 'routing', 'health'], ['qa', 'lessons', 'learn', 'evaluation', 'suggestions'], ['script', 'timeline', 'archive', 'glossary']])
})

test('the rail, More and the foot together hold every page exactly once; so do the bar, its More and the foot', () => {
  const { R, Shell } = load()
  const pages = plain(R.groups().flatMap(g => g.entries.map(e => e.view))).concat(['settings']).sort()
  for (const [name, shown] of [['rail', R.rail()], ['bar', R.bar()]]) {
    const all = [...shown, ...R.more(shown).flatMap(g => g.entries.map(e => e.view)), ...R.foot().map(e => e.view)]
    assert.equal(new Set(all).size, all.length, `${name}: no page twice`)
    assert.deepEqual([...all].sort(), pages, name)
    for (const v of Shell.views) if (v !== 'agent') assert.ok(all.includes(v), `${name}: ${v}`)
  }
  assert.ok(Shell.views.length > 10)
})

test('a group whose pages are all on the rail is left out of More, and a link added later shows in More', () => {
  const { R } = load()
  assert.ok(!R.more().some(g => g.id === 'work'), 'Work is all on the rail')
  assert.ok(R.add('work', { view: 'extra', href: '#/extra', label: 'Extra', icon: '<path d="M1 1h2"/>' }))
  assert.deepEqual(plain(R.more()[0]).entries.map(e => e.view), ['extra'], 'a new page never lands on the rail by itself')
  assert.deepEqual(plain(R.rail()), ['home', 'projects', 'flows', 'tickets', 'agents', 'qa'])
  assert.ok(R.more().every(g => g.entries.length > 0))
})

test('more() with something that is not a list of views falls back to the rail', () => {
  const { R } = load()
  for (const odd of [undefined, null, 'home', 7, {}]) assert.deepEqual(viewsOf(R.more(odd)), viewsOf(R.more()), String(odd))
})

test('navHtml takes an id prefix, so More never repeats a heading id', () => {
  const { R } = load()
  const sheet = R.navHtml(R.more(), null, 'rm-')
  const ids = [...sheet.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(ids.length, 3)
  assert.ok(ids.every(id => id.startsWith('rm-')), ids.join(' '))
})

// ═══ the sheet ═══

test('beside the wide rail, More is a labelled modal dialog with the groups and nothing else', () => {
  const { R, M } = load()
  const h = M.sheetHtml(R.more(), 'learn', { foot: false })
  assert.match(h, /role="dialog" aria-modal="true" aria-labelledby="railMoreTitle"/)
  assert.match(h, /<h2 [^>]*id="railMoreTitle"[^>]*>More<\/h2>/)
  assert.match(h, /<button type="button" class="rm-x" data-rm-close aria-label="Close">/)
  assert.match(h, /<nav class="rm-nav" aria-label="More pages">/)
  assert.deepEqual([...h.matchAll(/data-view="([a-z]+)"/g)].map(m => m[1]), plain(R.more().flatMap(g => g.entries.map(e => e.view))))
  assert.equal((h.match(/aria-current="page"/g) || []).length, 1)
  assert.match(h, /data-view="learn" title="Learn" aria-current="page"/)
  assert.doesNotMatch(h, /rm-foot|data-rm-alerts|railMoreSlots|data-view="settings"/, 'Alerts and Settings are on the rail itself there')
  assert.doesNotMatch(h, /tabindex="[1-9]/)
})

test('in the phone bar, More also holds Alerts, the Spend and Phone on slots, and Settings; the theme is on the Settings page', () => {
  const { R, M } = load()
  const h = M.sheetHtml(R.more(R.bar()), 'qa')
  const views = [...h.matchAll(/data-view="([a-z]+)"/g)].map(m => m[1])
  assert.deepEqual(views, [...plain(R.more(R.bar()).flatMap(g => g.entries.map(e => e.view))), 'settings'])
  assert.match(h, /data-view="qa" title="QA" aria-current="page"/)
  const foot = h.slice(h.indexOf('rm-foot'))
  const at = s => foot.indexOf(s)
  for (const s of ['data-rm-alerts', 'id="railMoreSlots"', 'data-view="settings"']) assert.ok(at(s) > 0, s)
  assert.ok(at('data-rm-alerts') < at('id="railMoreSlots"') && at('id="railMoreSlots"') < at('data-view="settings"'))
  assert.doesNotMatch(h, /data-rm-theme|Theme/, 'no theme row')
  const ids = [...h.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
  assert.equal(new Set(ids).size, ids.length, 'no id twice')
  assert.ok(!ids.some(id => id.startsWith('rg-')))
})

test('Tab and Shift+Tab stay inside the open sheet', () => {
  const { M } = load()
  assert.equal(M.nextFocus(5, 4, false), 0, 'Tab from the last goes to the first')
  assert.equal(M.nextFocus(5, 0, true), 4, 'Shift+Tab from the first goes to the last')
  assert.equal(M.nextFocus(5, 2, false), null, 'inside: the browser moves the focus')
  assert.equal(M.nextFocus(5, -1, false), 0, 'from outside the sheet: its first')
  assert.equal(M.nextFocus(5, -1, true), 4)
  assert.equal(M.nextFocus(0, -1, false), null)
})

test('beside the wide rail, More is marked while the page shown is one of its twelve', () => {
  const { M } = load()
  for (const v of ['subagents', 'bank', 'routing', 'health', 'lessons', 'learn', 'evaluation', 'suggestions', 'script', 'timeline', 'archive', 'glossary']) assert.equal(M.moreLit(v), true, v)
  // Settings has its own link on the wide rail, so More is not lit for it there
  for (const v of ['home', 'projects', 'flows', 'tickets', 'agents', 'qa', 'settings', 'nope', '', null, undefined]) assert.equal(M.moreLit(v), false, String(v))
})

test('in the phone bar, More is marked for every page that is not in the bar, Settings included', () => {
  const { M } = load()
  for (const v of ['qa', 'projects', 'settings', 'learn', 'script', 'subagents']) assert.equal(M.moreLit(v, true), true, v)
  for (const v of ['home', 'flows', 'tickets', 'agents', '', null, undefined]) assert.equal(M.moreLit(v, true), false, String(v))
})

// ═══ a count on a page in More ═══

// Found while moving the pages, 2026-12-24: the count of Master's open suggestions sat on the Suggestions rail link.
// With Suggestions in More the link was gone from the rail, and the count with it.
test('what waits on a page in More is summed onto More, so nothing waits out of sight; a page on the rail is not counted', () => {
  const { R, M } = load()
  const inMore = R.more().flatMap(g => g.entries.map(e => e.view))
  assert.equal(M.waitingSum({ suggestions: 3, lessons: 2, agents: 5 }, inMore), 5, 'Agents is on the rail and shows its own count')
  assert.equal(M.waitingSum({ suggestions: 0 }, inMore), 0)
  assert.equal(M.waitingSum({ suggestions: -1, lessons: 'x', learn: 2.7, health: NaN, bank: '4' }, inMore), 6, 'odd values count as nothing, a fraction is cut')
  for (const odd of [null, undefined, 'x', 7]) assert.equal(M.waitingSum(odd, inMore), 0)
  assert.equal(M.waitingSum({ suggestions: 3 }, undefined), 0)
})

test('a badge says the count up to 9, then 9+, and nothing for none', () => {
  const { M } = load()
  assert.equal(M.badgeText(0), '')
  assert.equal(M.badgeText(1), '1')
  assert.equal(M.badgeText(9), '9')
  assert.equal(M.badgeText(10), '9+')
  for (const odd of [-2, NaN, null, undefined, 'x']) assert.equal(M.badgeText(odd), '', String(odd))
})

test('the live half: a page hands More its count (RailMore.count), drawn on its row and on More; Suggestions does', () => {
  const src = read('rail-more.js')
  assert.match(src, /api\.count = count/)
  assert.match(src, /waitingSum\(counts, /)
  const insight = read('insight-pages.js')
  assert.match(insight, /window\.RailMore\?\.count\?\.\('suggestions', n, /)
  assert.doesNotMatch(insight, /#rail a\.rail-item\[data-view="suggestions"\]/, 'the link is not on the rail any more')
  const css = read('rail-more.css')
  assert.match(css, /\.rm-wait \{[^}]*background: var\(--accent\);/)
  assert.doesNotMatch(read('insight.css'), /ins-rail-count/, 'the old badge style went with the old link')
})

// ═══ the shell, the page and the look ═══

test('the shell draws More right after the page links, a dialog opener with its state', () => {
  const shell = read('shell.js')
  const nav = shell.slice(shell.indexOf('<nav class="rail-nav"'), shell.indexOf('<div class="rail-bottom">'))
  assert.match(nav, /<button type="button" class="rail-item rail-more-btn" id="railMore" aria-haspopup="dialog" aria-controls="railMoreSheet" aria-expanded="false" title="More pages">/)
  assert.ok(nav.indexOf('R.pagesHtml(R.rail())') < nav.indexOf('id="railMore"'), 'after the pages: the Tab order is what is seen')
})

test('index.html loads rail-more.js after the shell and its stylesheet after shell.css; npm run check covers it', () => {
  const html = read('index.html')
  const at = s => html.indexOf(s)
  assert.ok(at('<script src="rail-more.js"></script>') > at('<script src="shell.js"></script>'))
  assert.ok(at('<link rel="stylesheet" href="rail-more.css">') > at('<link rel="stylesheet" href="shell.css">'))
  assert.match(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8'), /node --check public\/rail-more\.js/)
})

test('the look: More shows at every width; wide, its panel stands beside the rail, pinned or not', () => {
  const css = read('rail-more.css')
  const wide = css.slice(0, css.indexOf('@media (max-width: 720px)'))
  assert.doesNotMatch(css, /#railMore \{ display: none; \}/, 'More is never hidden')
  assert.match(wide, /\.rm \{ position: fixed; inset: 0 0 0 var\(--rail-w\);/)
  assert.match(wide, /\.rail-pinned \.rm \{ left: var\(--rail-w-open\); \}/)
  assert.match(wide, /\.rm \.rail-label \{[^}]*opacity: 1;/, 'the names always show in More')
  assert.doesNotMatch(css, /#[0-9a-f]{3,6}\b/i, 'tokens only, so dark mode follows')
  assert.match(css, /prefers-reduced-motion: reduce/)
})

test('the look under 720 px: the bar shows only its pages, More and Ask, and the sheet rises above the bar', () => {
  const css = read('rail-more.css')
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'))
  assert.match(phone, /\.rail-nav a\.rail-item:not\(\.in-bar\) \{ display: none; \}/, 'a page link, never the More button')
  assert.match(phone, /\.rail-bottom > :not\(#railAsk\) \{ display: none; \}/)
  assert.match(phone, /\.rm, \.rail-pinned \.rm \{ inset: 0 0 var\(--rail-w\) 0;/)
  assert.match(phone, /\.rm-backdrop \{ background: var\(--overlay\); \}/)
})

test('the live half: More opens at every width, folds a hover-opened rail, and is drawn again when the width changes', () => {
  const src = read('rail-more.js')
  assert.match(src, /matchMedia\('\(max-width: 720px\)'\)/)
  assert.doesNotMatch(src, /if \(!narrow\.matches\) return/, 'no width where More does nothing')
  assert.match(src, /window\.Shell\?\.collapseRail\?\.\(\)/)
  assert.match(src, /sheetHtml\(narrow\.matches \? R\.more\(R\.bar\(\)\) : R\.more\(\), lit, \{ foot: narrow\.matches \}\)/)
  assert.match(src, /narrow\.addEventListener\?\.\('change', place\)/)
  assert.doesNotMatch(src, /themeToggle|data-rm-theme/)
})

test('the live half: the slots move into the sheet and back, Escape closes it, the focus comes back to More', () => {
  const src = read('rail-more.js')
  assert.match(src, /\['railSpend', 'railPhone'\]/)
  // ⚠️ the slots go home BEFORE the sheet is drawn again: a redraw would otherwise throw the spend chip away with it
  const draw = src.slice(src.indexOf('function draw()'))
  assert.ok(draw.indexOf('insertBefore(s.el, s.before)') > 0)
  assert.ok(draw.indexOf('insertBefore(s.el, s.before)') < draw.indexOf('box.innerHTML ='))
  assert.match(src, /e\.key === 'Escape'/)
  assert.match(src, /preventDefault\(\)/)
  assert.match(src, /btn\.focus\(\)/)
  assert.match(src, /setAttribute\('aria-expanded'/)
  assert.doesNotMatch(src, /insertAdjacentHTML/)
})

test('under 720 px the toast stack sits above the bar, offset by the bar height from the same variable, plus a gap', () => {
  const css = read('rail-more.css')
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'))
  assert.match(phone, /\.nt-stack \{ bottom: calc\(var\(--rail-w\) \+ 8px\); \}/)
  const shell = read('shell.css')
  const bar = shell.slice(shell.indexOf('@media (max-width: 720px)'))
  assert.match(bar, /height: var\(--rail-w\)/, 'the bar is var(--rail-w) high: the stack follows it if it ever changes')
  // rail-more.css loads after orchestration.css (where the stack is placed), so its rule wins at equal weight
  const html = read('index.html')
  assert.ok(html.indexOf('href="rail-more.css"') > html.indexOf('href="orchestration.css"'))
  assert.match(read('orchestration.css'), /\.nt-stack \{ position: fixed; right: 16px; bottom: 16px;/, 'wide windows keep their place')
})

// Regression (final review, 2026-12-01): the phone More button, lit while its sheet holds the current page, still
// filled its icon with the old --surface-3; the rail's current icon wears the redesign's --accent-soft.
test('the lit More button fills its icon like the rail current icon', () => {
  const css = read('rail-more.css')
  assert.match(css, /#railMore\.is-lit \.rail-icon \{ background: var\(--accent-soft\); \}/)
  assert.doesNotMatch(css, /#railMore\.is-lit \.rail-icon \{[^}]*--surface-3/)
  assert.match(read('shell.css'), /\.rail-item\[aria-current="page"\] \.rail-icon \{ background: var\(--accent-soft\); \}/)
})
