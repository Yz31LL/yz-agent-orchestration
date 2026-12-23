// The All projects page (#/projects, lens-routes.mjs GET /api/all-projects): every project on this machine at
// once. Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 3.
//
// A strip across the top (what waits on you, agents working, cost today), then TWO TIERS:
// - a full card per ADDED project: its state in words and colour (never colour alone), what is happening right
//   now, then what got done and what it costs as smaller figures;
// - a small card per folder the dashboard only NOTICED, with Add as project (detect-add.js, the same dialog as the
//   Agents page).
// The server orders the cards by how much they need you; this file only lays them out.
//
// READ ONLY: the page reads one address every 10 seconds. Its two buttons hand over to what already exists:
// Switch to this project (project-menu.js switchTo, the same switch and waiting screen as the menu) and Add as
// project. ⚠️ Until the zoom path lands (Part 2 of the spec), the watched project's card opens its Agents page and
// any other card offers the switch.
//
// NO FLICKER: a refresh replaces only the cards whose markup changed (parts, sameOrder), so scroll and focus stay.
// An age under a minute says `just now`, so a working card is not redrawn every round.
// Everything from a project (names, the latest step, problem lines) is escaped before it is drawn.
// The cost split (dashboard turns vs agent tokens) is both hover text and hidden text (class `ap-sr`, styled in
// all-projects.css), so keyboard, touch and screen reader users get it too.
//
//   PURE, for the tests: WORDS, ageText, money, clock, cardHtml, noticedHtml, stripHtml, parts, pageHtml, sameOrder
//   AllProjects.open() / close()   from the shell
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const two = n => String(n).padStart(2, '0')
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

  /** The five states, in the words the page says. */
  const WORDS = Object.freeze({ waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' })

  /** Pure: how long ago, in whole units; under a minute (and a clock a little ahead) is `just now`. */
  function ageText(at, now) {
    if (typeof at !== 'number' || !Number.isFinite(at)) return ''
    const s = Math.round((now - at) / 1000)
    if (s < 60) return 'just now'
    if (s < 3600) return `${Math.floor(s / 60)} min ago`
    if (s < 86_400) return `${Math.floor(s / 3600)} h ago`
    return `${Math.floor(s / 86_400)} d ago`
  }

  /** Pure: dollars and cents. */
  const money = usd => `$${num(usd).toFixed(2)}`

  /** Pure: `09:05` in local time; '' for anything that is not a time. */
  function clock(iso) {
    const d = new Date(iso)
    return !iso || Number.isNaN(d.getTime()) ? '' : `${two(d.getHours())}:${two(d.getMinutes())}`
  }
  /** `22 Dec` in local time; ''. */
  function dayText(iso) {
    const d = new Date(iso)
    return !iso || Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
  }

  const working = n => (n > 0 ? `${n} working` : 'none working')

  function costHtml(cost) {
    if (!cost || cost.counting) return '<dd>counting</dd>'
    const p = cost.parts || {}
    const said = `Today: ${money(p.turnsToday)} the dashboard, ${money(p.agentsToday)} the agents. 7 days: ${money(p.turnsWeek)} the dashboard, ${money(p.agentsWeek)} the agents.`
    return `<dd title="${esc(said)}">${money(cost.today)} today · ${money(cost.week)} in 7 days <span class="ap-sr">${esc(said)}</span></dd>`
  }

  /** Pure: one added project's card. */
  function cardHtml(c, now) {
    const state = Object.hasOwn(WORDS, c.state) ? c.state : 'idle'
    const word = state === 'waiting' ? `${WORDS.waiting}: ${num(c.waiting)}` : WORDS[state]
    const problems = (Array.isArray(c.problems) ? c.problems : []).map(p => `<p class="ap-problem">${esc(p)}</p>`).join('')
    const head = `<header class="ap-head"><h2 class="ap-name">${esc(c.name)}</h2><span class="ap-tag">${c.watched ? 'watched' : 'not watched'}</span></header>`
    const foot = `<footer class="ap-foot">${c.watched ? '<a class="link" href="#/agents">Open</a>' : `<button type="button" class="ap-btn" data-ap-switch="${esc(c.id)}">Switch to this project</button>`}</footer>`
    const open = `<article class="card ap-card is-${state}" data-ap-card="${esc(c.id)}">${head}<p class="ap-state ap-${state}"><span class="ap-dot" aria-hidden="true"></span>${esc(word)}</p>${problems}`
    if (c.broken) return `${open}${foot}</article>`
    const online = num(c.online)
    const nowLine = online > 0 ? `${plural(online, 'agent')} online, ${working(num(c.busy))}` : 'No agent online'
    const age = c.latest ? ageText(c.latest.at, now) : ''
    const latest = c.latest ? `<p class="ap-latest">${esc(c.latest.agent)}: ${esc(c.latest.text)}${age ? ` <span class="ap-age">${esc(age)}</span>` : ''}</p>` : ''
    const d = c.done || {}
    const solo = num(d.solo) > 0 ? `<span class="ap-solo">${plural(num(d.solo), 'solo walkthrough')} running</span>` : ''
    const done = `${num(d.today)} today · ${num(d.week)} in 7 days · ${plural(num(d.prs), 'pull request')} · ${num(d.open)} open`
    const figs = `<dl class="ap-figs"><div><dt>Done</dt><dd>${done}</dd></div><div><dt>Cost (estimate)</dt>${costHtml(c.cost)}</div></dl>`
    const asOf = c.asOf && clock(c.asOf) ? `<p class="ap-asof">as of ${clock(c.asOf)}</p>` : ''
    return `${open}<p class="ap-now">${nowLine}</p>${latest}${figs}${solo}${asOf}${foot}</article>`
  }

  /** Pure: one noticed folder's small card. */
  function noticedHtml(n) {
    const online = num(n.online)
    const bits = online > 0
      ? ['Online', ...(n.ide ? [esc(n.ide)] : []), `${plural(online, 'agent')}, ${working(num(n.busy))}`, ...(num(n.waiting) > 0 ? [`${num(n.waiting)} waiting on you`] : [])]
      : ['Offline', ...(dayText(n.lastSeen) ? [`last seen ${dayText(n.lastSeen)}`] : [])]
    return `<article class="card ap-small" data-ap-noticed="${esc(n.key)}"><h3 class="ap-name">${esc(n.name)}</h3><p class="ap-meta">${bits.join(' · ')}</p>` +
      `<button type="button" class="ap-btn" data-ap-add="${esc(n.key)}">Add as project</button></article>`
  }

  /** Pure: the strip across the top; `asOf` (a clock time) when the last read failed. */
  function stripHtml(t, asOf) {
    const s = t || {}
    return `<div class="ap-strip" data-ap-strip><div><b>${num(s.waiting)}</b> waiting on you</div><div><b>${num(s.working)}</b> ${num(s.working) === 1 ? 'agent' : 'agents'} working</div>` +
      `<div><b>${s.counting ? 'counting' : money(s.costToday)}</b> today (estimate)</div>${asOf ? `<div class="ap-asof" role="status">as of ${esc(asOf)}</div>` : ''}</div>`
  }

  /** Pure: the page in pieces, so a refresh can replace only what changed. */
  function parts(data, now, failedAt) {
    const d = data || {}
    return {
      strip: stripHtml(d.totals, failedAt ? clock(d.builtAt) || 'an earlier read' : null),
      cards: (Array.isArray(d.projects) ? d.projects : []).map(c => [String(c.id), cardHtml(c, now)]),
      noticed: (Array.isArray(d.noticed) ? d.noticed : []).map(n => [String(n.key), noticedHtml(n)]),
    }
  }

  /** Pure: the whole page. */
  function pageHtml(data, now, failedAt) {
    if (!data || !data.builtAt) {
      return `<div class="ap-page"><p class="ap-wait" role="status">${failedAt ? 'The dashboard is not answering.' : 'Reading the projects…'}</p></div>`
    }
    const p = parts(data, now, failedAt)
    return `<div class="ap-page">${p.strip}<div class="ap-grid" data-ap-grid>${p.cards.map(c => c[1]).join('')}</div>` +
      (p.noticed.length ? `<h2 class="ap-h">Also running on this machine</h2><div class="ap-grid ap-grid-small" data-ap-noticed-grid>${p.noticed.map(c => c[1]).join('')}</div>` : '') + '</div>'
  }

  /** Pure: two lists of [id, html] hold the same ids in the same order. */
  const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x[0] === b[i][0])

  window.AllProjects = { WORDS, ageText, money, clock, cardHtml, noticedHtml, stripHtml, parts, pageHtml, sameOrder }
  if (!window.document) return
})()
