// The phone's Projects tab (GET /phone/api/projects, phone-projects.mjs): every project on the PC at once.
// Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md, section 6.
//
// READ ONLY. The one thing to press is Look inside, which only reads more (phone-zoom.js: the project's agents and
// open flows, then one agent's steps). No Switch (it would restart the PC's server), no Add as project, no link. One line
// of totals, a card per added project (its state in words, what is happening right now, then what got done and
// what it costs), then the folders the PC only noticed. The server already cut every text and left out the folder
// paths; everything is escaped here again before it is drawn.
//
// Times are the phone's own clock words, PhoneState.clock / PhoneState.when (phone-state.js, loaded first): no time
// helper lives here (the copy rule, test/copy.test.mjs: no page spells out a relative time of its own).
//
//   PURE: PhoneProjects.view(data, now), money(usd), stepWhen(ms, now)
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const WORDS = { waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' }
  /** project-store.mjs PROJECT_ID, MUST CHANGE IN LOCKSTEP: only such an id is written into the button's attribute. */
  const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
  const look = c => (PROJECT_ID.test(String(c.id ?? '')) ? `<button type="button" class="ph-btn" data-ph-project="${esc(c.id)}">Look inside</button>` : '')

  const money = usd => `$${num(usd).toFixed(2)}`
  /** A step's time is milliseconds; PhoneState.when reads date TEXT, so a finite number is turned into it first. */
  const stepWhen = (ms, now) => (typeof ms === 'number' && Number.isFinite(ms) ? window.PhoneState.when(new Date(ms).toISOString(), now) : '')
  const working = n => (n > 0 ? `${n} working` : 'none working')
  const sub = text => `<p class="ph-sub">${text}</p>`

  function cardHtml(c, now) {
    const state = Object.hasOwn(WORDS, c.state) ? c.state : 'idle'
    const word = state === 'waiting' ? `${WORDS.waiting}: ${num(c.waiting)}` : WORDS[state]
    const head = `<div class="ph-proj-head"><span class="ph-proj-name">${esc(c.name)}</span><span class="ph-proj-tag">${c.watched ? 'watched' : 'not watched'}</span></div>` +
      `<p class="ph-proj-state ph-proj-${state}">${esc(word)}</p>`
    const problems = (Array.isArray(c.problems) ? c.problems : []).map(p => `<p class="ph-sub ph-proj-problem">${esc(p)}</p>`).join('')
    if (c.broken) return `<article class="ph-card ph-proj">${head}${problems}</article>`
    const online = num(c.online)
    const stamp = c.latest ? stepWhen(c.latest.at, now) : ''
    const asOf = c.asOf ? window.PhoneState.clock(c.asOf) : ''
    const d = c.done || {}
    const cost = c.cost || { counting: true }
    return `<article class="ph-card ph-proj">${head}${problems}` +
      sub(online > 0 ? `${plural(online, 'agent')} online, ${working(num(c.busy))}` : 'No agent online') +
      (c.latest ? `<p class="ph-sub ph-proj-latest">${esc(c.latest.agent)}: ${esc(c.latest.text)}${stamp ? ` · ${esc(stamp)}` : ''}</p>` : '') +
      sub(`Done: ${num(d.today)} today, ${num(d.week)} in 7 days, ${plural(num(d.prs), 'pull request')}, ${num(d.open)} open`) +
      sub(cost.counting ? 'Cost: counting' : `Cost (estimate): ${money(cost.today)} today, ${money(cost.week)} in 7 days`) +
      (asOf ? sub(`as of ${esc(asOf)}`) : '') + look(c) + '</article>'
  }

  function noticedHtml(n, now) {
    const online = num(n.online)
    const seen = n.lastSeen ? window.PhoneState.when(n.lastSeen, now) : ''
    const bits = online > 0
      ? ['Online', ...(n.ide ? [esc(n.ide)] : []), `${plural(online, 'agent')}, ${working(num(n.busy))}`, ...(num(n.waiting) > 0 ? [`${num(n.waiting)} waiting on you`] : [])]
      : ['Offline', ...(seen ? [`last seen ${esc(seen)}`] : [])]
    return `<article class="ph-card ph-proj ph-proj-small"><span class="ph-proj-name">${esc(n.name)}</span>${sub(bits.join(' · '))}</article>`
  }

  /** Pure: the whole tab. */
  function view(data, now) {
    if (!data || !data.builtAt) return '<div class="ph-empty"><p class="ph-line" role="status">Reading the projects…</p></div>'
    const t = data.totals || {}
    const more = data.more || {}
    const totals = `<p class="ph-line ph-proj-totals">${num(t.waiting)} waiting on you · ${num(t.working)} ${num(t.working) === 1 ? 'agent' : 'agents'} working · ${t.counting ? 'counting' : money(t.costToday)} today (estimate)</p>`
    const cards = (Array.isArray(data.projects) ? data.projects : []).map(c => cardHtml(c, now)).join('')
    const noticed = Array.isArray(data.noticed) ? data.noticed : []
    const left = num(more.projects) + num(more.noticed) > 0
      ? `<p class="ph-sub">${plural(num(more.projects), 'more project')} and ${plural(num(more.noticed), 'more folder')} are on the PC.</p>` : ''
    return `<section class="ph-projects">${totals}${cards}` +
      (noticed.length ? `<h2 class="ph-h">Also running on this PC</h2>${noticed.map(n => noticedHtml(n, now)).join('')}` : '') + `${left}</section>`
  }

  window.PhoneProjects = { view, money, stepWhen }
})()
