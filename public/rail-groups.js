// The pages, in groups, and which of them the rail itself shows.
// The rail had grown one link at a time, each feature appending its own to the END with insertAdjacentHTML, until
// it was a long flat list with no order a person could learn (the user, 2026-11-26: "Clean my agent orchestration
// sidebar, group them"). ONE definition here decides which page sits in which group and in what order. The Ctrl K
// palette lists the same groups (palette.js), so the two never disagree.
//
//   Work               Home, All projects, Flows, Tickets          what you hand out and follow
//   Agents             Agents, Subagents, Orchestration bank, Routing, Health   who does the work and how it is shared out
//   Quality            QA, Lessons, Learn, Evaluation, Suggestions  checking the work and learning from it
//   Tools and history  Generators, Timeline, Flow archive, Glossary   what writes for you, what happened, and the words for it
//   (bottom)           Settings, with Ask, Alerts, Spend and Phone on around it (drawn by the shell, not here)
//
// ⚠️ THE RAIL SHOWS SIX PAGES ONLY (the user, 2026-12-24: "UI on sidebar is too many, remove unnecessary stuff,
// rearrange it for best UX"). Grouped, the rail still held 18 links: on a 768 px high window they scrolled, and
// closed, seven icons were cut off with no scrollbar to say so. So the rail draws RAIL (Home, All projects, Flows,
// Tickets, Agents, QA: what is used every day) and a More button, and More (rail-more.js) lists every other page in
// its group, more(). No page was removed: each still has its address, its palette entry and its place in a group.
// A page added later goes into More by itself; it reaches the rail only by being named in RAIL here.
//
// A later feature adds its link by NAME, never by position:
//   RailGroups.add('agents', { view, href, label, icon }, { after: 'subagents' })
// `view` is the shell's view name (what lights the link), `href` its address (#/...), `label` the plain name on the
// rail, `icon` the inside of a 24-unit SVG (paths only; shell.css draws it at 20 px, 1.75 stroke). ⚠️ Without
// `after` a link goes to the end of ITS group; a group that does not exist puts it in a final More group with one
// console warning, so a typo shows on the page instead of quietly reordering the rail. A view that already has a
// link, or an entry that is not whole, is refused with a warning: every page has exactly ONE rail link
// (test/rail-groups.test.mjs fails when a new page in shell.js VIEWS has none).
//
// Under 720 px the rail is a bar along the bottom, with room for fewer icons still: it shows only the pages in BAR,
// More and Ask, and its More lists the rest, more(bar()).
//
//   PURE: groups(), foot(), linkFor(view), add(group, entry, { after }), navHtml(groups, current, idPrefix),
//         linkHtml(entry), rail(), pagesHtml(views, current), bar(), more(shown)
// No DOM here: the shell writes navHtml into the rail, and the tests run this file in a vm with a bare window.
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`
  const LABEL_MAX = 40 // the open rail is 200 px: a longer name would only be cut off
  const VIEW = /^[a-z][a-z0-9-]*$/

  // ─── the icons of the pages defined here (the shell keeps Ask, Theme, the pin and close) ───
  const ICON = {
    home: '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
    flows: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 7.2v9.6"/><path d="M18 9.2c0 5-6 4.6-10.6 8.3"/>',
    tickets: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4Z"/><path d="M14.5 8v1.5M14.5 11.25v1.5M14.5 14.5V16"/>',
    // Generators: a page with three lines of writing and a small spark (a prompt or a stand-up, written for you)
    script: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V11"/><path d="M8.5 10h5M8.5 13.5h7M8.5 17h5"/><path d="M18.5 2.5v5M16 5h5"/>',
    agents: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.8c1.8.6 3 2.5 3 5.2"/>',
    // a subagent: one small figure with a spark beside it (work handed to it)
    subagents: '<circle cx="10" cy="8" r="3.5"/><path d="M4 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M18.5 3v4M16.5 5h4"/><path d="M19.5 10.5v2M18.5 11.5h2"/>',
    // QA: a circle with a tick in it (a test passed)
    qa: '<circle cx="12" cy="12" r="8.5"/><path d="m8.4 12.3 2.5 2.5 4.8-5.2"/>',
    timeline: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    // the flow archive: a box with its lid and a slot to pull it open by
    archive: '<path d="M3.5 4.5h17v4h-17Z"/><path d="M5 8.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5"/><path d="M10 12.5h4"/>',
    glossary: '<path d="M5 5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0-2 2Z"/><path d="M5 19a2 2 0 0 0 2 2h12v-4"/><path d="M9 7.5h6M9 11h4"/>',
    // a gear: a ring with eight short teeth around a small hub
    settings: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.2"/><path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6"/>',
  }
  const page = (view, href, label) => ({ view, href, label, icon: ICON[view] })

  // ═══ THE definition: the order here is the order in More, in the palette and in the Tab order ═══
  // All projects, the Orchestration bank, Routing, Health, Lessons, Learn, Evaluation and Suggestions are added by
  // name from shell.js, beside the rest of their wiring.
  const GROUPS = [
    { id: 'work', label: 'Work', entries: [page('home', '#/home', 'Home'), page('flows', '#/flows', 'Flows'), page('tickets', '#/tickets', 'Tickets')] },
    { id: 'agents', label: 'Agents', entries: [page('agents', '#/agents', 'Agents'), page('subagents', '#/subagents', 'Subagents')] },
    { id: 'quality', label: 'Quality', entries: [page('qa', '#/qa', 'QA')] },
    { id: 'tools', label: 'Tools and history', entries: [page('script', '#/generators', 'Generators'), page('timeline', '#/timeline', 'Timeline'), page('archive', '#/archive', 'Flow archive'), page('glossary', '#/glossary', 'Glossary')] },
  ]
  // A link for a group nobody defined lands here, last, so it still shows and the warning says why.
  const MORE = { id: 'more', label: 'More', entries: [] }
  // The bottom block's one page link; the shell draws it last, under Phone on.
  const FOOT = [page('settings', '#/settings', 'Settings')]

  const copy = g => ({ id: g.id, label: g.label, entries: g.entries.map(e => ({ ...e })) })
  /** Every group with links, in rail order: More only once something is in it. Copies, so a caller cannot reorder the rail. */
  const groups = () => [...GROUPS, ...(MORE.entries.length ? [MORE] : [])].map(copy)
  /** The bottom block's page links (Settings). */
  const foot = () => FOOT.map(e => ({ ...e }))
  const all = () => [...GROUPS, MORE].flatMap(g => g.entries).concat(FOOT)
  /** The one rail entry for a view, or null. */
  function linkFor(view) {
    if (typeof view !== 'string') return null
    const e = all().find(x => x.view === view)
    return e ? { ...e } : null
  }

  const warn = msg => {
    try {
      console.warn(`RailGroups: ${msg}`)
    } catch {}
  }
  /** Why an entry cannot go on the rail, or '' when it is whole. */
  function fault(e) {
    if (!e || typeof e !== 'object') return 'the link is not an object'
    if (typeof e.view !== 'string' || !VIEW.test(e.view)) return 'the view must be a lower-case name such as bank'
    if (typeof e.href !== 'string' || !e.href.startsWith('#/')) return `the link for ${e.view} must be an address in the page, starting #/`
    if (typeof e.label !== 'string' || !e.label.trim()) return `the link for ${e.view} has no label`
    if (e.label.length > LABEL_MAX) return `the label for ${e.view} is longer than ${LABEL_MAX} characters`
    if (typeof e.icon !== 'string') return `the icon for ${e.view} must be SVG markup`
    return ''
  }

  /**
   * Add a feature's link to the rail, by group and by name. `after` names the link it follows in that group; without
   * it, the link ends its group. Returns true when the link was added, false (with a console warning) when refused.
   */
  function add(group, entry, { after } = {}) {
    const why = fault(entry)
    if (why) return warn(`${why}; it was not added.`), false
    if (linkFor(entry.view)) return warn(`${entry.view} already has a rail link; the second one was not added.`), false
    const link = { view: entry.view, href: entry.href, label: entry.label, icon: entry.icon }
    let into = GROUPS.find(g => g.id === group)
    if (!into) {
      warn(`there is no rail group called ${group}; the link for ${entry.view} went to More.`)
      into = MORE
    }
    const at = after == null ? -1 : into.entries.findIndex(e => e.view === after)
    if (after != null && at < 0 && into !== MORE) warn(`${after} is not in the ${into.label} group; ${entry.view} went to its end.`)
    if (at < 0) into.entries.push(link)
    else into.entries.splice(at + 1, 0, link)
    return true
  }

  /** One rail link: the icon in its box, the label beside it (shown when the rail is open). */
  const linkHtml = (e, current) =>
    `<a class="rail-item" href="${esc(e.href)}" data-view="${esc(e.view)}" title="${esc(e.label)}"${e.view === current ? ' aria-current="page"' : ''}>` +
    `<span class="rail-icon">${svg(e.icon)}</span><span class="rail-label">${esc(e.label)}</span></a>`

  /**
   * Page links in their groups, as More draws them (rail-more.js). Each group is a role=group labelled by its own
   * heading, on a thin line (rail-more.css). The links are in group order, so Tab walks the groups in order.
   * `current` marks that view's link.
   */
  const navHtml = (list, current, idPrefix = 'rg-') =>
    (Array.isArray(list) ? list : [])
      .map(g => `<div class="rail-group" role="group" aria-labelledby="${esc(idPrefix)}${esc(g.id)}">` +
        `<div class="rail-group-head"><h2 class="rail-group-label" id="${esc(idPrefix)}${esc(g.id)}">${esc(g.label)}</h2></div>` +
        `${g.entries.map(e => linkHtml(e, current)).join('')}</div>`)
      .join('')

  // ═══ what the rail itself shows: the six pages used every day, in group order (so the Tab order is what is seen) ═══
  // ⚠️ Six is the size that fits: with the brand, the Project menu, More and the bottom block the rail needs about
  // 490 px (measured), and about 565 px while Spend today and Phone on both show, so nothing scrolls or is cut off
  // on a 600 px high window. Adding a seventh here eats into that; a new page belongs in More
  // (test/rail-groups.test.mjs holds the count).
  const RAIL = ['home', 'projects', 'flows', 'tickets', 'agents', 'qa']
  /** The views on the rail. A view nobody registered (All projects without the shell) is left out. */
  const rail = () => RAIL.filter(v => linkFor(v))
  /** The links of these views in a row: no group, no heading. A view with no link draws nothing. */
  const pagesHtml = (views, current) =>
    (Array.isArray(views) ? views : [])
      .map(v => linkFor(v))
      .filter(Boolean)
      .map(e => linkHtml(e, current))
      .join('')

  // ═══ the phone-width bar: fewer still, in the same order ═══
  const BAR = ['home', 'flows', 'tickets', 'agents']
  const bar = () => [...BAR]
  /**
   * Every page that is NOT among `shown` (the rail's views by default; the bar's for the phone-width bar), in its
   * group and order; a group left empty is dropped. Anything but a list of views means the rail.
   */
  function more(shown) {
    const on = Array.isArray(shown) ? shown : rail()
    return groups().map(g => ({ ...g, entries: g.entries.filter(e => !on.includes(e.view)) })).filter(g => g.entries.length)
  }

  window.RailGroups = { groups, foot, linkFor, add, navHtml, linkHtml, rail, pagesHtml, bar, more }
})()
