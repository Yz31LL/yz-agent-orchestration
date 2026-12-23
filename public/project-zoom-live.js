// The zoom pages of All projects, the LIVE half: it reads lens-zoom-routes.mjs and draws with project-zoom.js in
// the All projects section (all-projects.js hands it over for a zoom address). Spec:
// docs/superpowers/specs/2026-12-23-all-projects-design.md, section 4.
//
//   ProjectZoom.open(section, { id, kind, sub })   kind: null (one project), 'flow' or 'agent'; sub: its id
//   ProjectZoom.close()
//
// READ ONLY: one function asks the server (get), and it only reads. The one thing that changes anything is Switch
// to this project, handed to the existing switch (project-menu.js switchTo).
// ONLY WHILE OPEN: a project or a flow is read every 10 seconds, an agent's steps every 5; close() stops both, so
// a transcript is scanned only while a page asks for it. A read that comes back after the page closed is dropped.
// AN AGENT'S STEPS ARE ADDED, NOT REDRAWN: the first read draws the newest page; later reads ask only for what
// changed since the cursor and add or replace single lines, so scroll, focus and an unfolded raw line stay. The
// page follows the newest step only while its last step is in view.
// ⚠️ THE STEP NUMBERS ON THE PAGE MAY STOP BEING THE SERVER'S: a server that started again, or a session file read
// afresh, numbers its steps anew (the answer's `epoch` changes, lens-zoom-routes.mjs THE EPOCH), even when its new
// cursor comes out HIGHER; more changes since the cursor than one page holds leave a gap (`reset`); a cursor that
// went backwards is the plainest case. On any of the three the page takes every line and every raw box off AT ONCE
// and reads the newest page again in the same round, so no old line, and no Show raw that would ask an old number,
// stays up meanwhile. An `unread` answer is none of these: it changes only the note (it has no cursor to compare).
// Show raw sends the epoch its steps were drawn under, and the server refuses a stale one (410).
// ⚠️ THE RAW LINE can hold a secret: it is asked for only when Show raw is pressed, drawn escaped (project-zoom.js
// rawHtml), and dropped from the page when its box is folded or the page is left.
;(() => {
  if (!window.document || !window.ProjectZoom) return
  const Z = window.ProjectZoom
  const doc = window.document
  const PAGE_MS = 10_000
  const STEPS_MS = 5000
  const OFF = 'The dashboard is not answering.'

  let el = null // the section the pages are drawn in
  let at = null // { id, kind, sub }: the level on the page; null when closed
  let token = 0 // a read that comes back after the page closed or moved on is dropped
  let timer = null
  let busy = false // one read of the page at a time: a slow one is not stacked
  let shown = '' // the markup of a project or flow page on the page now, so an unchanged page is not written again
  let state = null // a project page: its last good read; an agent page: { ready, cursor, earliest, cutOff, lines }
  let project = null // the project of the page, as the last read named it: Switch needs its name
  let bound = null

  const enc = s => encodeURIComponent(String(s ?? ''))
  const api = (what, query = '') => `/api/lens/${enc(at.id)}/${what}${query}`
  /** The ONE place that asks the server. It only reads. */
  async function get(url) {
    const r = await fetch(url, { cache: 'no-store' })
    let json = {}
    try {
      json = (await r.json()) || {}
    } catch {
      json = {}
    }
    return { status: r.status, json }
  }

  /** The control that has the focus, so it can have it back after a redraw: its href, or its data-pz hook. */
  function focusKey() {
    const a = doc.activeElement
    if (!a || !el?.contains(a)) return null
    const href = a.getAttribute?.('href')
    if (href) return `a[href="${href.replace(/"/g, '\\"')}"]`
    if (a.dataset?.pzSwitch !== undefined) return '[data-pz-switch]'
    return null
  }
  function write(html) {
    if (html === shown) return
    const key = focusKey()
    el.innerHTML = html
    shown = html
    if (key) el.querySelector(key)?.focus?.({ preventScroll: true })
  }
  function gone(what, p) {
    window.clearInterval(timer) // nothing more to read here
    timer = null
    // ⚠️ the title must not keep a name the page no longer shows: the project's own on Not found, the list's when the
    // project itself is gone
    if (what === 'project') window.Shell?.setTitle('All projects', 'projects')
    else named(p)
    write(Z.goneHtml(what, p))
  }
  /** A first read that failed: nothing of the project is on the page, so neither is its name. */
  function down() {
    window.Shell?.setTitle('All projects', 'projects')
    el.innerHTML = `<div class="pz-page"><p class="ap-wait" role="status">${OFF}</p></div>`
    shown = el.innerHTML
  }
  function named(p) {
    project = p || project
    window.Shell?.setTitle(project?.name || 'Project', 'projects')
  }

  // ═══ one project, one flow ═══

  async function loadProject() {
    if (busy) return
    busy = true
    const mine = token
    try {
      const [all, agents, flows] = await Promise.all([get('/api/all-projects'), get(api('agents')), get(api('flows'))])
      if (mine !== token) return
      if (agents.status === 404 || flows.status === 404) return gone('project')
      if (agents.status !== 200 || flows.status !== 200) throw new Error('read')
      const card = (Array.isArray(all.json.projects) ? all.json.projects : []).find(c => c.id === at.id) || null
      state = { project: agents.json.project, card, agents: agents.json.agents, flows: flows.json }
      named(state.project)
      write(Z.projectHtml(state, Date.now()))
    } catch {
      if (mine !== token) return
      if (state) write(Z.projectHtml({ ...state, failed: true }, Date.now()))
      else down()
    } finally {
      if (mine === token) busy = false
    }
  }

  async function loadFlow() {
    if (busy) return
    busy = true
    const mine = token
    try {
      const r = await get(api('flow', `?id=${enc(at.sub)}`))
      if (mine !== token) return
      if (r.status === 404) return gone(r.json.what === 'project' ? 'project' : 'item', r.json.project)
      if (r.status !== 200) throw new Error('read')
      state = r.json
      named(state.project)
      write(Z.flowHtml(state, Date.now()))
    } catch {
      if (mine !== token) return
      if (!state) down()
    } finally {
      if (mine === token) busy = false
    }
  }

  // ═══ one agent's steps ═══

  const listEl = () => el?.querySelector('[data-pz-steps]')
  /** The element that scrolls the page: the nearest ancestor that scrolls, else the document's own. */
  function scroller() {
    for (let n = el; n; n = n.parentElement) {
      const y = window.getComputedStyle?.(n)?.overflowY
      if ((y === 'auto' || y === 'scroll') && n.scrollHeight > n.clientHeight) return n
    }
    return doc.scrollingElement || doc.documentElement
  }
  /** The last step is in view (or there is none yet): new steps may pull the page down with them. */
  function following(list) {
    const last = list.lastElementChild
    return !last || last.getBoundingClientRect().bottom <= window.innerHeight + 120
  }
  /** Add or replace single lines. Steps older than the first one on the page wait for Load earlier. */
  function apply(steps) {
    const list = listEl()
    if (!list || !Array.isArray(steps) || !steps.length) return
    const follow = following(list)
    for (const s of steps) {
      if (!s || !Number.isFinite(s.seq)) continue
      const line = Z.lineHtml(s, true)
      const li = list.querySelector(`[data-pz-step="${Number(s.seq)}"]`)
      if (li) {
        if (state.lines.get(s.seq) === line) continue
        const old = li.querySelector('.pz-line')
        const hadFocus = old?.contains(doc.activeElement)
        const open = !li.querySelector('[data-pz-rawbox]')?.hidden
        old?.insertAdjacentHTML('afterend', line)
        old?.remove()
        const btn = li.querySelector('[data-pz-raw]')
        if (btn && open) {
          btn.setAttribute('aria-expanded', 'true')
          btn.textContent = 'Hide raw'
        }
        if (hadFocus) btn?.focus?.({ preventScroll: true })
      } else if (state.earliest === null || s.seq >= state.earliest) {
        list.insertAdjacentHTML('beforeend', Z.stepHtml(s, true))
        if (state.earliest === null) state.earliest = s.seq
      } else continue // older than the first step on the page: it comes with Load earlier
      state.lines.set(s.seq, line)
    }
    if (follow) list.lastElementChild?.scrollIntoView?.({ block: 'end' })
  }

  const epochOf = j => (typeof j.epoch === 'string' ? j.epoch : null)
  /** The step numbers on the page are not the server's any more (see the top of this file). */
  const stale = j => epochOf(j) !== state.epoch || j.reset === true || (Number(j.cursor) || 0) < state.cursor
  /** Every line and every raw box off the page AT ONCE, before the newest page is asked for again. */
  function wipe() {
    el.querySelectorAll('[data-pz-rawbox]').forEach(dropRaw) // a raw read still on its way is dropped with its box
    const list = listEl()
    if (list) list.innerHTML = ''
    state = null
  }

  async function loadSteps() {
    if (busy) return
    busy = true
    const mine = token
    let first = !state?.ready
    try {
      let j = null
      // twice at most: after a wipe the second read is a first page, and a first page is never stale
      for (;;) {
        const r = await get(api('steps', `?session=${enc(at.sub)}${first ? '' : `&since=${state.cursor}`}`))
        if (mine !== token) return
        if (r.status === 404) return gone(r.json.what === 'project' ? 'project' : 'item', r.json.project)
        if (r.status !== 200) throw new Error('read')
        j = r.json
        // ⚠️ unread FIRST: its cursor is 0 and it has no epoch, which would read as a new numbering and wipe the page
        if (first || j.unread || !stale(j)) break
        wipe()
        first = true
      }
      const cursor = Number(j.cursor) || 0
      if (first || !!j.unread !== state.unread || !!j.session?.ended !== state.ended) {
        // the frame is drawn on the first read, and again only when the session ended or became readable
        const kept = first ? [] : [...state.lines.keys()]
        // a session that ends while its page is open keeps the name the page showed: the PC can only know less
        // about it now (the name in its file, or none). A page opened on an ended session shows what the PC found.
        const session = !first && j.session?.ended && state.name ? { ...j.session, name: state.name } : j.session
        el.innerHTML = Z.stepsFrame({ project: j.project, session, unread: j.unread, more: first ? j.more : state.more, cutOff: first ? j.cutOff : state.cutOff })
        state = { ready: true, cursor: first || !j.unread ? cursor : state.cursor, epoch: first ? epochOf(j) : state.epoch, earliest: first ? j.earliest ?? null : state.earliest, more: first ? !!j.more : state.more, cutOff: first ? !!j.cutOff : state.cutOff, unread: !!j.unread, ended: !!j.session?.ended, name: typeof session?.name === 'string' ? session.name : '', lines: new Map(), steps: first ? [] : state.steps }
        named(j.project)
        if (!first) apply(state.steps.filter(s => kept.includes(s.seq)))
      }
      state.steps = Z.mergeSteps(state.steps, j.steps)
      apply(j.steps)
      state.cursor = j.unread ? state.cursor : cursor
      if (first) listEl()?.lastElementChild?.scrollIntoView?.({ block: 'end' })
    } catch {
      if (mine !== token) return
      if (!state?.ready) down()
    } finally {
      if (mine === token) busy = false
    }
  }

  /** Load earlier: the page before the first step shown, put above it; the page stays where it was. */
  async function earlier() {
    if (!state?.ready || state.earliest === null) return
    const mine = token
    const was = state // ⚠️ a list started again meanwhile (another numbering) takes none of this page
    let r
    try {
      r = await get(api('steps', `?session=${enc(at.sub)}&before=${state.earliest}`))
    } catch {
      return
    }
    if (mine !== token || r.status !== 200 || state !== was) return
    // ⚠️ answered under ANOTHER numbering (the server started again, or read the file afresh, before this page's next
    // read): these steps are numbered by another scan, so none of them goes above the ones on the page. The page's
    // own read is made at once: it sees the new epoch and starts the list again (a read on its way already will).
    if (epochOf(r.json) !== state.epoch) return loadSteps()
    const list = listEl()
    const steps = (Array.isArray(r.json.steps) ? r.json.steps : []).filter(s => s && Number.isFinite(s.seq) && s.seq < state.earliest)
    const anchor = list?.firstElementChild
    const scroll = scroller()
    const before = anchor ? anchor.getBoundingClientRect().top : 0
    list?.insertAdjacentHTML('afterbegin', steps.map(s => Z.stepHtml(s, true)).join(''))
    for (const s of steps) state.lines.set(s.seq, Z.lineHtml(s, true))
    state.steps = Z.mergeSteps(state.steps, steps)
    if (anchor && scroll) scroll.scrollTop += anchor.getBoundingClientRect().top - before
    if (steps.length) state.earliest = steps[0].seq
    state.more = !!r.json.more && steps.length > 0
    state.cutOff = state.cutOff || !!r.json.cutOff
    const top = el.querySelector('[data-pz-top]')
    top?.insertAdjacentHTML('afterend', Z.topHtml({ more: state.more, cutOff: state.cutOff }))
    top?.remove()
    const next = el.querySelector('[data-pz-top]')
    ;(next?.querySelector('[data-pz-earlier]') || next)?.focus?.({ preventScroll: true })
  }

  /** Raw boxes folded and emptied: a raw line is never kept on the page once it is not shown. */
  function dropRaw(box) {
    box.dataset.ask = String(Number(box.dataset.ask || 0) + 1) // a read still on its way for this box is dropped
    box.hidden = true
    box.innerHTML = ''
  }

  /**
   * Show raw: unfold the line behind a step in place; press again to fold it. ⚠️ Folding DROPS the line (it can hold
   * a secret), so unfolding again asks for it again; a reply that lands after the fold is dropped too.
   */
  async function toggleRaw(btn) {
    const li = btn.closest('[data-pz-step]')
    const box = li?.querySelector('[data-pz-rawbox]')
    if (!box) return
    const open = box.hidden
    btn.setAttribute('aria-expanded', open ? 'true' : 'false')
    btn.textContent = open ? 'Hide raw' : 'Show raw'
    if (!open) return dropRaw(box)
    const ask = String(Number(box.dataset.ask || 0) + 1)
    box.dataset.ask = ask
    box.hidden = false
    const mine = token
    const still = () => mine === token && box.dataset.ask === ask && !box.hidden
    box.innerHTML = '<p class="pz-muted" role="status">Reading…</p>'
    try {
      // the epoch the steps were drawn under: a step number means its line only under it (the server checks)
      const epoch = state?.epoch ? `&epoch=${enc(state.epoch)}` : ''
      const r = await get(api('raw', `?session=${enc(at.sub)}&seq=${Number(btn.dataset.pzRaw)}${epoch}`))
      if (!still()) return
      box.innerHTML = Z.rawHtml(r.status === 200 ? r.json : { error: r.json.error || 'This step can no longer be read.' })
    } catch {
      if (still()) box.innerHTML = Z.rawHtml({ error: OFF })
    }
  }

  function onClick(e) {
    if (!at) return // the list is on the page (all-projects.js); these hooks are not its own
    const t = e.target
    const sw = t.closest?.('[data-pz-switch]')
    if (sw) return void window.ProjectMenu?.switchTo?.({ id: at.id, name: project?.name || at.id })
    const raw = t.closest?.('[data-pz-raw]')
    if (raw) return void toggleRaw(raw)
    if (t.closest?.('[data-pz-earlier]')) return void earlier()
  }

  function close() {
    // ⚠️ the section stays in the document, hidden, when the view is left: no unfolded raw line stays in it
    if (at) el?.querySelectorAll('[data-pz-rawbox]').forEach(dropRaw)
    token++
    window.clearInterval(timer)
    timer = null
    at = null
    state = null
    project = null
    busy = false
    shown = ''
  }

  function open(section, params) {
    close()
    el = section
    if (!el || !params) return
    if (bound !== el) {
      el.addEventListener('click', onClick)
      bound = el
    }
    at = { id: String(params.id ?? ''), kind: params.kind === 'flow' || params.kind === 'agent' ? params.kind : null, sub: params.sub == null ? '' : String(params.sub) }
    write(Z.waitHtml())
    window.Shell?.setTitle('Project', 'projects') // neutral until a read names it: never the last page's name
    window.Shell?.setStatus('') // the list's own count is not this page's
    const load = at.kind === 'agent' ? loadSteps : at.kind === 'flow' ? loadFlow : loadProject
    load()
    timer = window.setInterval(load, at.kind === 'agent' ? STEPS_MS : PAGE_MS)
  }

  window.ProjectZoom.open = open
  window.ProjectZoom.close = close
})()
