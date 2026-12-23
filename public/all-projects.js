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
// project. A card's NAME opens the project read only (#/projects/<id>, project-zoom.js draws it in this same
// section). The watched project's card also opens its Agents page, and any other card offers the switch.
//
// NO FLICKER: a refresh replaces only the cards whose markup changed (parts, sameOrder), so scroll and focus stay.
// Focus comes back through the hooks data-ap-switch, data-ap-add, data-ap-open (the watched card's Open link) and
// data-ap-look (a card's name).
// An age is short and comes from Shell.ago (shell.js): under a minute it reads `now`, so a working card is not
// redrawn every round.
// Everything from a project (names, the latest step, problem lines) is escaped before it is drawn.
// The cost split (dashboard turns vs agent tokens) is both hover text and hidden text (class `ap-sr`, styled in
// all-projects.css), so keyboard, touch and screen reader users get it too.
//
//   PURE, for the tests: WORDS, money, clock, cardHtml, noticedHtml, stripHtml, parts, pageHtml, sameOrder
//   AllProjects.open() / close()   from the shell
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const two = n => String(n).padStart(2, '0')
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

  /** The five states, in the words the page says. */
  const WORDS = Object.freeze({ waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' })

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
    const look = `<a class="link" href="#/projects/${esc(encodeURIComponent(String(c.id ?? '')))}" data-ap-look="${esc(c.id)}">${esc(c.name)}</a>`
    const head = `<header class="ap-head"><h2 class="ap-name">${look}</h2><span class="ap-tag">${c.watched ? 'watched' : 'not watched'}</span></header>`
    const foot = `<footer class="ap-foot">${c.watched ? `<a class="link" href="#/agents" data-ap-open="${esc(c.id)}">Open</a>` : `<button type="button" class="ap-btn" data-ap-switch="${esc(c.id)}">Switch to this project</button>`}</footer>`
    const open = `<article class="card ap-card is-${state}" data-ap-card="${esc(c.id)}">${head}<p class="ap-state ap-${state}"><span class="ap-dot" aria-hidden="true"></span>${esc(word)}</p>${problems}`
    if (c.broken) return `${open}${foot}</article>`
    const online = num(c.online)
    const nowLine = online > 0 ? `${plural(online, 'agent')} online, ${working(num(c.busy))}` : 'No agent online'
    // ⚠️ Shell.ago (shell.js, THE one relative-time helper) takes a date string; latest.at is milliseconds.
    const when = c.latest && typeof c.latest.at === 'number' && Number.isFinite(c.latest.at) ? window.Shell.ago(new Date(c.latest.at).toISOString(), now) : ''
    const latest = c.latest ? `<p class="ap-latest">${esc(c.latest.agent)}: ${esc(c.latest.text)}${when ? ` <span class="ap-age">${esc(when)}</span>` : ''}</p>` : ''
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

  window.AllProjects = { WORDS, money, clock, cardHtml, noticedHtml, stripHtml, parts, pageHtml, sameOrder }
  if (!window.document) return

  // ═══ live ═══

  const doc = window.document
  const POLL_MS = 10_000
  const root = () => doc.getElementById('projectsView')
  let data = null // the last answer
  let failedAt = null // when a read first failed, null while reads work
  let drawn = null // the parts on the page now
  let waitShown = null // the waiting line on the page now (before the first answer), so it is not written again
  let statusShown = null // the header status line this page last sent, so it is not sent again (see paint)
  let timer = null
  let token = 0 // a read that comes back after the page closed is dropped

  /** The button or Open link that has the focus, as [attribute, value], so it can have it back after its card is redrawn. */
  function focusKey() {
    const b = doc.activeElement
    if (!b || !root()?.contains(b)) return null
    for (const name of ['apSwitch', 'apAdd', 'apOpen', 'apLook']) if (b.dataset?.[name] !== undefined) return [name, b.dataset[name]]
    return null
  }
  function refocus(key) {
    if (!key) return
    const sel = { apSwitch: '[data-ap-switch]', apAdd: '[data-ap-add]', apOpen: '[data-ap-open]', apLook: '[data-ap-look]' }[key[0]]
    ;[...root().querySelectorAll(sel)].find(b => b.dataset[key[0]] === key[1])?.focus({ preventScroll: true })
  }
  const nodeOf = html => {
    const t = doc.createElement('template')
    t.innerHTML = html
    return t.content.firstElementChild
  }
  /** Replace only the children whose markup changed; the lists hold the same ids in the same order. */
  function patch(grid, before, after) {
    if (!grid) return
    after.forEach((part, i) => {
      if (part[1] !== before[i][1]) grid.children[i]?.replaceWith(nodeOf(part[1]))
    })
  }

  // ⚠️ The strip's "as of" line and the waiting line are role="status": a node written again is read out again, so
  // markup that did not change is never rewritten (a screen reader would hear it every 10 seconds otherwise).
  function paint() {
    const el = root()
    if (!el) return
    const now = Date.now()
    const next = parts(data, now, failedAt)
    const ready = !!data?.builtAt
    const key = focusKey()
    const grid = el.querySelector('[data-ap-grid]')
    if (!ready || !drawn || !grid || !sameOrder(drawn.cards, next.cards) || !sameOrder(drawn.noticed, next.noticed)) {
      const html = pageHtml(data, now, failedAt)
      if (ready || html !== waitShown) {
        const keep = ready && drawn && drawn.strip === next.strip ? el.querySelector('[data-ap-strip]') : null
        el.innerHTML = html
        if (keep) el.querySelector('[data-ap-strip]')?.replaceWith(keep) // the cards moved, the strip did not
      }
      waitShown = ready ? null : html
    } else {
      if (drawn.strip !== next.strip) el.querySelector('[data-ap-strip]')?.replaceWith(nodeOf(next.strip))
      patch(grid, drawn.cards, next.cards)
      patch(el.querySelector('[data-ap-noticed-grid]'), drawn.noticed, next.noticed)
    }
    drawn = ready ? next : null
    refocus(key)
    window.Shell?.setTitle('All projects', 'projects', ready ? data.projects.length : undefined)
    const waiting = ready ? num(data.totals?.waiting) : 0
    // ⚠️ The header status line (#pageStatusText) is aria-live too, and Shell.setStatus rewrites it every time it is
    // called: it is sent only when it changed, or a screen reader would hear the same count every 10 seconds.
    const status = waiting > 0 ? `<b>${waiting}</b> waiting on you` : ''
    if (status !== statusShown) {
      window.Shell?.setStatus(status)
      statusShown = status
    }
  }

  async function load() {
    const mine = token
    try {
      const r = await fetch('/api/all-projects', { cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      const j = await r.json()
      if (mine !== token) return
      data = j
      failedAt = null
    } catch {
      if (mine !== token) return
      failedAt = failedAt ?? Date.now()
    }
    paint()
  }

  function onClick(e) {
    const sw = e.target.closest?.('[data-ap-switch]')
    if (sw) {
      const p = (data?.projects || []).find(c => c.id === sw.dataset.apSwitch)
      if (p) window.ProjectMenu?.switchTo?.({ id: p.id, name: p.name })
      return
    }
    const add = e.target.closest?.('[data-ap-add]')
    if (add) {
      const n = (data?.noticed || []).find(x => x.key === add.dataset.apAdd)
      if (n) window.DetectAdd?.open?.({ key: n.key, name: n.name, folder: n.folder })
    }
  }

  let bound = false
  /** The list stops: no poll, and a read on its way is dropped. */
  function stopList() {
    token++
    window.clearInterval(timer)
    timer = null
    drawn = null
  }
  /**
   * `arg.zoom` is a zoom address ({ id, kind, sub }, shell.js resolve): the zoom pages draw in THIS section
   * (project-zoom-live.js), so the list stops first. Anything else is the list itself, which takes the section back.
   */
  function open(arg) {
    const el = root()
    // ⚠️ an object, as shell.js resolve builds it: `#/projects?zoom=x` hands a STRING in the query, which is the list
    if (arg && typeof arg.zoom === 'object' && arg.zoom !== null) {
      stopList()
      return window.ProjectZoom?.open?.(el, arg.zoom)
    }
    window.ProjectZoom?.close?.()
    if (el && !bound) {
      el.addEventListener('click', onClick)
      bound = true
    }
    token++
    drawn = null
    waitShown = null
    statusShown = null // the shell blanks the status line on every view change, before this page opens
    paint()
    load()
    window.clearInterval(timer)
    timer = window.setInterval(load, POLL_MS)
  }
  function close() {
    stopList()
    window.ProjectZoom?.close?.()
  }

  window.AllProjects.open = open
  window.AllProjects.close = close
})()
