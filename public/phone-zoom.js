// The phone's look inside ONE project (GET /phone/api/project) and at one agent's steps (GET /phone/api/steps),
// opened from a card of the Projects tab (phone-projects.js, Look inside). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, sections 4 and 6.
//
// READ ONLY. The only things to press are Back and See the steps: no Switch, no answer, no link out.
// ⚠️ PHONE FORM: an action is its short label (`Ran: git status`), never its result, and there is no raw line. The
// server sends neither (phone-projects.mjs phoneSteps), and this file draws only the fields it names.
// DELIBERATE DIFFERENCES from the PC's zoom pages (project-zoom.js):
// - steps are NEWEST FIRST, so a refresh adds at the top and the page never has to hold a scroll position;
// - no Load earlier (the newest 200 are kept; the rest is on the PC) and no page for one flow;
// - refreshed at the summary's pace (phone-app.js loadProjects), not every 5 seconds: the phone's reads share one limit;
// - the address stays #projects: a reload, or a tap on the Projects tab, goes back to the list.
// Times are PhoneState.clock and PhoneProjects.stepWhen: no time helper lives here (test/copy.test.mjs).
// ⚠️ THE STEP NUMBERS MAY STOP BEING THE SERVER'S (lens-zoom-routes.mjs THE EPOCH): on a changed `epoch` or a cursor
// that went backwards the list is dropped and the newest page read once more; on `reset` the answer already IS the
// newest page, so the list starts again from it. An `unread` answer is none of these: it keeps the list and the
// cursor and only says the steps cannot be read.
// THE STATE LINE of one project is worked out from the answer once it is there (stateOfData), not from the card held
// when Look inside was pressed: that card is not refreshed while the look inside is open.
//
//   PURE: PhoneZoom.view(zoom, projects, now), projectView(zoom, card, now), stepsView(zoom), mergeSteps(old, incoming), KEEP
//   LIVE: PhoneZoom.make({ root, st, call, draw, offline, reloadList? }) -> { isOpen(), open(id), openAgent(sessionId), back(), load(), onClick(target) }
//     reloadList: the page's own read of the projects list (phone-app.js loadProjects), called on Back to the list
//     st.zoom: null | { id, name, loading, data, error,
//                       agent: null | { session, name, loading, steps, cursor, epoch, cutOff, more, unread, ended, error } }
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const KEEP = 200
  /** A session id as the server holds it (phone-actions.mjs SESSION): only such an id is written into an attribute. */
  const SESSION = /^[A-Za-z0-9_-]{1,100}$/
  const WORDS = { waiting: 'Waiting on you', stuck: 'Stuck', working: 'Working', idle: 'Idle', offline: 'Offline' }

  const sub = (text, cls = '') => `<p class="ph-sub${cls ? ` ${cls}` : ''}">${text}</p>`
  const said = text => `<p class="ph-sub ph-proj-problem" role="status">${esc(text)}</p>`
  const backTo = label => `<button type="button" class="link ph-zoom-back" data-ph-zoom-back>${esc(label)}</button>`
  const title = text => `<h2 class="ph-zoom-title" id="phZoomTitle" tabindex="-1">${esc(text)}</h2>`

  function agentHtml(a, now) {
    const stamp = a.latest ? window.PhoneProjects.stepWhen(a.latest.at, now) : ''
    return '<article class="ph-card ph-proj">' +
      `<div class="ph-proj-head"><span class="ph-proj-name">${esc(a.name)}</span><span class="ph-proj-tag">${a.status === 'busy' ? 'working' : 'idle'}</span></div>` +
      (a.waiting ? '<p class="ph-proj-state ph-proj-waiting">Waiting on you</p>' : '') +
      (a.latest ? sub(`${esc(a.latest.text)}${stamp ? ` · ${esc(stamp)}` : ''}`, 'ph-proj-latest') : '') +
      (SESSION.test(String(a.sessionId ?? '')) ? `<button type="button" class="ph-btn" data-ph-agent="${esc(a.sessionId)}">See the steps</button>` : '') +
      '</article>'
  }

  function flowHtml(f) {
    const s = f.steps || {}
    const bits = [
      ...(f.agent ? [esc(f.agent)] : []),
      `${num(s.done)} of ${plural(num(s.total), 'step')}`,
      ...(num(f.asks) > 0 ? [`${plural(num(f.asks), 'question')} open`] : []),
      ...(f.status === 'blocked' ? ['blocked'] : []),
      ...(f.solo ? ['solo'] : []),
    ]
    return `<article class="ph-card ph-proj ph-proj-small"><span class="ph-proj-name">${esc(f.title)}</span>${sub(bits.join(' · '))}</article>`
  }

  /**
   * Pure: the project's state from the answer itself, decided in the order of project-summary.mjs stateOf: waiting
   * (each agent that waits, and each open question of a flow that is not solo), offline, working, stuck (a blocked
   * flow), idle. The one thing the answer cannot tell is how long since the last move, so a card that said Stuck
   * keeps it while open flows remain and nothing else decides.
   */
  function stateOfData(d, card) {
    const agents = (Array.isArray(d.agents) ? d.agents : []).filter(Boolean)
    const work = (Array.isArray(d.flows) ? d.flows : []).filter(f => f && !f.solo)
    const waiting = agents.filter(a => a.waiting === true).length + work.reduce((n, f) => n + num(f.asks), 0)
    if (waiting > 0) return { state: 'waiting', waiting }
    if (agents.length + num(d.more?.agents) === 0) return { state: 'offline' }
    if (agents.some(a => a.status === 'busy')) return { state: 'working' }
    if (work.some(f => f.status === 'blocked')) return { state: 'stuck' }
    return { state: card?.state === 'stuck' && work.length + num(d.more?.flows) > 0 ? 'stuck' : 'idle' }
  }

  /** Pure: one project. `card` is the card the Projects tab already holds for it (its state in words), or null. */
  function projectView(z, card, now) {
    const d = z.data
    // the card's line only until the answer is there: the card is as old as the press on Look inside
    const held = d ? stateOfData(d, card) : card && Object.hasOwn(WORDS, card.state) ? card : null
    const state = held ? held.state : ''
    const word = state === 'waiting' ? `${WORDS.waiting}: ${num(held.waiting)}` : state ? WORDS[state] : ''
    const top = backTo('Back to all projects') + title(d?.project?.name || z.name || 'Project') +
      (word ? `<p class="ph-proj-state ph-proj-${state}">${esc(word)}</p>` : '') + (z.error ? said(z.error) : '')
    if (!d) return `<section class="ph-projects ph-zoom">${top}${z.error ? '' : '<p class="ph-line" role="status">Reading the project…</p>'}</section>`
    const agents = Array.isArray(d.agents) ? d.agents : []
    const flows = Array.isArray(d.flows) ? d.flows : []
    const more = d.more || {}
    return `<section class="ph-projects ph-zoom">${top}` +
      (d.project?.missing ? sub('The data folder of this project is missing on the PC.', 'ph-proj-problem') : '') +
      '<h3 class="ph-h">Agents</h3>' + (agents.length ? agents.map(a => agentHtml(a, now)).join('') : sub('No agent is online in this project.')) +
      (num(more.agents) > 0 ? sub(`${plural(num(more.agents), 'more agent')} on the PC.`) : '') +
      '<h3 class="ph-h">Open flows</h3>' + (flows.length ? flows.map(flowHtml).join('') : sub('No open flow.')) +
      (num(more.flows) > 0 ? sub(`${plural(num(more.flows), 'more flow')} on the PC.`) : '') +
      sub(`${num(d.done)} finished in the last 7 days.`) + '</section>'
  }

  function stepHtml(s) {
    const when = `<span class="ph-step-time">${esc(s.t ? window.PhoneState.clock(s.t) : '')}</span>`
    if (s.kind === 'action') {
      const mark = s.failed ? 'failed' : s.running ? 'running' : ''
      return `<li class="ph-step ph-step-action${s.failed ? ' is-failed' : ''}">${when}<span class="ph-step-text">${esc(s.label)}</span>${mark ? `<span class="ph-step-mark">${mark}</span>` : ''}</li>`
    }
    // the class is one of three words chosen here, never the kind as the data spelled it
    const kind = s.kind === 'asked' ? 'asked' : s.kind === 'message' ? 'message' : 'said'
    const who = kind === 'asked' ? 'You' : kind === 'message' ? `From ${s.from || 'another agent'}` : ''
    return `<li class="ph-step ph-step-${kind}">${when}<p class="ph-step-text">${who ? `<span class="ph-step-who">${esc(who)}</span>` : ''}${esc(s.text)}</p></li>`
  }

  /** Pure: one agent's steps, newest first. */
  function stepsView(z) {
    const a = z.agent
    const steps = Array.isArray(a.steps) ? a.steps : []
    const top = backTo(`Back to ${z.data?.project?.name || z.name || 'the project'}`) + title(a.name || 'Agent') +
      sub('Newest first. An action is shown by its name only: results stay on the PC.') +
      (a.ended ? sub('This session has ended.') : '') + (a.error ? said(a.error) : '') +
      (a.unread && steps.length ? sub('The steps cannot be read right now.') : '') // over the steps it keeps
    const body = steps.length ? `<ul class="ph-steps">${[...steps].reverse().map(stepHtml).join('')}</ul>`
      : a.loading ? '<p class="ph-line" role="status">Reading the steps…</p>'
      : a.unread ? sub('The steps cannot be read right now.')
      : a.error ? '' : sub('No step yet.')
    return `<section class="ph-projects ph-zoom">${top}${body}${steps.length && (a.cutOff || a.more) ? sub('Earlier steps are on the PC.') : ''}</section>`
  }

  /** Pure: steps by their number, oldest first. A step that came again (its result arrived) replaces the old one. */
  function mergeSteps(old, incoming) {
    const by = new Map()
    for (const s of [...(Array.isArray(old) ? old : []), ...(Array.isArray(incoming) ? incoming : [])]) if (s && Number.isSafeInteger(s.seq)) by.set(s.seq, s)
    return [...by.values()].sort((x, y) => x.seq - y.seq).slice(-KEEP)
  }

  /** Pure: whichever of the two is open; nothing when none is. */
  function view(z, projects, now) {
    if (!z) return ''
    if (z.agent) return stepsView(z)
    const card = (Array.isArray(projects?.projects) ? projects.projects : []).find(c => c?.id === z.id) || null
    return projectView(z, card, now)
  }

  function make({ root, st, call, draw, offline, reloadList = () => undefined }) {
    const enc = encodeURIComponent
    const toTop = () => window.scrollTo?.(0, 0)
    const focusTitle = () => root.querySelector('#phZoomTitle')?.focus()
    const byAttr = (name, value) => [...root.querySelectorAll(`[${name}]`)].find(b => b.getAttribute(name) === value)

    async function loadProject() {
      const z = st.zoom
      const r = await call('GET', `/phone/api/project?id=${enc(z.id)}`)
      if (st.zoom !== z || z.agent) return // closed, or gone on to an agent, while this was on its way
      z.loading = false
      if (r.status === 200) Object.assign(z, { data: r.json, error: '' })
      else if (r.status !== 401) z.error = r.status ? r.json.error || 'That project could not be read.' : offline // what is on screen stays
      draw()
    }

    async function loadSteps(again = false) {
      const z = st.zoom
      const a = z.agent
      const fresh = !a.cursor // the newest page, not what changed since
      const r = await call('GET', `/phone/api/steps?project=${enc(z.id)}&session=${enc(a.session)}${fresh ? '' : `&since=${a.cursor}`}`)
      if (st.zoom !== z || z.agent !== a) return
      const firstAnswer = a.loading // nothing was read for this agent yet
      a.loading = false
      if (r.status === 200) {
        const d = r.json
        // a session that ends while its steps are open keeps the name on screen: the PC can only know less about
        // it now (the name in its file, or none). One opened after it ended takes the name the PC found.
        const name = (d.session?.ended === true && !firstAnswer && a.name) || d.session?.name || a.name
        const cursor = num(d.cursor)
        const epoch = typeof d.epoch === 'string' ? d.epoch : ''
        // ⚠️ unread FIRST: its cursor is 0 and it has no epoch, which would read as a new numbering. What is on screen
        // stays, and so does the cursor: the next round asks on from where it was.
        if (d.unread === true) {
          Object.assign(a, { unread: true, ended: d.session?.ended === true, name, error: '' })
          return draw()
        }
        // ⚠️ THE NUMBERS STARTED AGAIN: the PC restarted, or read the session file afresh (the epoch changed, even
        // when the new cursor is higher), or the cursor went backwards. What is on screen belongs to the old
        // numbering, so it is dropped and the newest page is read once more, without a cursor. ONCE: `again` stops
        // a second round, whatever comes back.
        // reset is read again too: more changed than one answer holds, and the answer is the newest 200 of what
        // CHANGED, not the newest page. An old call whose result just landed can ride in front of it with the
        // unchanged steps after it left out, which would show as a gap among the oldest lines.
        if (!fresh && !again && (epoch !== a.epoch || cursor < a.cursor || d.reset === true)) {
          Object.assign(a, { steps: [], cursor: 0, epoch: '' })
          return loadSteps(true)
        }
        // a page asked for without a cursor is the newest page: the list starts from it (reset is here only for
        // an answer that says so anyway; a read without a cursor never does)
        const restart = fresh || d.reset === true
        const merged = mergeSteps(restart ? [] : a.steps, d.steps)
        // earlier steps exist when the first page said so (a later page always has older steps before it), or when
        // this merge pushed the oldest one on screen out of the kept 200
        const pushedOut = a.steps.length > 0 && merged.length > 0 && merged[0].seq > a.steps[0].seq
        Object.assign(a, {
          steps: merged, cursor, epoch, cutOff: d.cutOff === true, more: restart ? d.more === true : a.more || pushedOut,
          unread: false, ended: d.session?.ended === true, name, error: '',
        })
      } else if (r.status !== 401) a.error = r.status ? r.json.error || 'Those steps could not be read.' : offline
      draw()
    }

    /** Reads whichever of the two is open again; phone-app.js calls it at the summary's pace. */
    function load() {
      const z = st.zoom
      if (!z) return undefined
      return z.agent ? loadSteps() : loadProject()
    }

    function open(id) {
      const card = (st.projects?.projects || []).find(c => c?.id === id)
      st.zoom = { id, name: card?.name || '', loading: true, data: null, error: '', agent: null }
      draw()
      focusTitle() // the heading takes the focus, so a screen reader starts at the project's name
      toTop()
      return load()
    }

    function openAgent(session) {
      const z = st.zoom
      if (!z) return undefined
      const known = (z.data?.agents || []).find(a => a?.sessionId === session)
      z.agent = { session, name: known?.name || '', loading: true, steps: [], cursor: 0, epoch: '', cutOff: false, more: false, unread: false, ended: false, error: '' }
      draw()
      focusTitle()
      toTop()
      return load()
    }

    /** One level up; the focus goes back to the button that opened the level being left. */
    function back() {
      const z = st.zoom
      if (!z) return undefined
      if (z.agent) {
        const session = z.agent.session
        z.agent = null
        draw()
        ;(byAttr('data-ph-agent', session) || root.querySelector('#phZoomTitle'))?.focus()
        return load()
      }
      st.zoom = null
      draw()
      byAttr('data-ph-project', z.id)?.focus()
      // the list on screen is the one held when Look inside was pressed: read it again now, not at the next poll
      return reloadList()
    }

    function onClick(t) {
      if (t.closest('[data-ph-zoom-back]')) return back(), true
      const p = t.closest('[data-ph-project]')
      if (p) return open(p.getAttribute('data-ph-project')), true
      const a = t.closest('[data-ph-agent]')
      if (a && st.zoom) return openAgent(a.getAttribute('data-ph-agent')), true
      return false
    }

    return { isOpen: () => !!st.zoom, open, openAgent, back, load, onClick }
  }

  window.PhoneZoom = { view, projectView, stepsView, mergeSteps, KEEP, make }
})()
