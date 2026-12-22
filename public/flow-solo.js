// Solo walkthroughs on the Flows board (flows.js draws these). A solo flow is one the dashboard wrote for a session
// working alone (solo-watch.mjs): it has a `solo` field and no route, so its card drops the route strip and the
// progress bar and says what the session is doing instead.
//
//   ┌───────────────────────────────────────────────┐
//   │ Retire the race search secrets          [Solo]│  the title, the Solo mark
//   │ Full suite is green, checking the browser…     │  the newest note
//   │ ● Ran tests: passed · 2m                       │  the live dot and the latest step
//   │ Solo · 14 steps                                │  who, and how many steps
//   │                               Archive   Delete │
//   └───────────────────────────────────────────────┘
//
//   filter.get / set       All, Orchestrated or Solo: remembered in localStorage `flows.filter`, All when unset
//   pick(flows, which)     the flows that choice shows
//   switchHtml(which)      the switch at the top of the board
//   card(f, { asking })    the card; small(f, { asking }) its tile under Done
//   column(list, opts)     the board's ONE Solo column, after the agents' columns; '' when it would be empty
//   none(which)            what an empty board says for that choice
//   count(f)               its steps, the folded ones included
//   live(f), dot(f)        the live word in effect (idle once the flow is done) and its dot: green and breathing for
//                          working, steady green for quiet, amber for waiting, none when idle (flow-solo.css; the
//                          colours of the Agents diagram, pipeline.css)
//   latest(f)              the newest step and how long ago it last moved
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const chips = s => (window.Terms ? window.Terms.html(esc(s)) : esc(s))

  // ═══ the filter ═══

  const FILTERS = ['all', 'orchestrated', 'solo']
  const NAMES = { all: 'All', orchestrated: 'Orchestrated', solo: 'Solo' }
  const KEY = 'flows.filter'
  const filter = {
    get() {
      try {
        const v = JSON.parse(localStorage.getItem(KEY))
        return FILTERS.includes(v) ? v : 'all'
      } catch { return 'all' }
    },
    set(v) { try { if (FILTERS.includes(v)) localStorage.setItem(KEY, JSON.stringify(v)) } catch {} },
  }
  const pick = (flows, which) => (flows || []).filter(f => (which === 'solo' ? !!f.solo : which === 'orchestrated' ? !f.solo : true))
  const switchHtml = which =>
    `<div class="fl-filter" role="group" aria-label="Which flows to show">${FILTERS.map(v => `<button type="button" class="fl-filter-b" data-filter="${v}" aria-pressed="${v === which}">${NAMES[v]}</button>`).join('')}</div>`

  // ═══ the card ═══

  const LIVE_SAYS = { working: 'Working now', quiet: 'Working, quiet for five minutes or more', waiting: 'Waiting on you' }
  const MARK = '<span class="fl-chip neutral sl-mark">Solo</span>'
  const count = f => (f.solo?.folded || 0) + (f.nodes || []).length
  const stepsWord = n => `${n} ${n === 1 ? 'step' : 'steps'}`
  /** The live word in effect: what the watcher last saw, and idle once the flow is over. */
  const live = f => (f.status === 'done' || f.status === 'dropped' || !LIVE_SAYS[f.solo?.live] ? 'idle' : f.solo.live)
  function dot(f) {
    const w = live(f)
    return w === 'idle' ? '' : `<i class="sl-dot" data-live="${w}" role="img" aria-label="${LIVE_SAYS[w]}"></i>`
  }
  function latest(f) {
    const n = (f.nodes || []).at(-1)
    if (!n) return ''
    const at = n.solo?.t2 || n.solo?.t
    return `${esc(n.title)}${at ? ` · ${esc(window.Shell.ago(at))}` : ''}`
  }
  const note = f => String((f.output?.story || []).at(-1)?.did || '').trim()

  function card(f, { asking = null } = {}) {
    const B = window.FlowBoard
    const line = note(f)
    const now = latest(f)
    return `<article class="fl-card sl-card" data-open="${esc(f.id)}" tabindex="0">` +
      `<div class="fl-card-top"><span class="fl-card-title">${esc(f.title)}</span>${MARK}</div>` +
      (line ? `<p class="fl-card-story" data-line="${esc(line)}">${chips(B.clip(line))}</p>` : '') +
      (now ? `<p class="sl-now">${dot(f)}${now}</p>` : '') +
      `<p class="sl-who">${esc(f.agent)} · ${stepsWord(count(f))}</p>${B.acts(f, asking)}</article>`
  }

  // the title and the mark in ONE row: .fl-small is a grid, and the mark alone would be a row as wide as the tile
  const small = (f, { asking = null } = {}) => `<article class="fl-small" data-open="${esc(f.id)}" tabindex="0"><span class="sl-small-top"><span class="fl-card-title">${esc(f.title)}</span>${MARK}</span>` +
    `<span class="small">${esc(f.agent)} · ${stepsWord(count(f))} · ${esc(window.Shell.ago(f.updatedAt))}</span>${window.FlowBoard.acts(f, asking)}</article>`

  const column = (list, opts) => (list.length
    ? `<div class="fl-group sl-group"><h3 class="fl-group-h">Solo <span class="faint">· ${list.length}</span></h3><div class="fl-cards">${list.map(f => card(f, opts)).join('')}</div></div>`
    : '')

  /** What an empty board says, for the filter that is on. */
  const NONE = { all: 'No open flows.', orchestrated: 'No open orchestrated flows.', solo: 'No open solo walkthroughs.' }
  const none = which => NONE[which] || NONE.all

  window.FlowSolo = { FILTERS, filter, pick, switchHtml, card, small, column, none, count, live, dot, latest }
})()
