// An opened solo walkthrough (flows.js draws these into its panels; a flow the dashboard wrote for a session working
// alone, solo-watch.mjs):
//
//   Live     Working now · 14 steps
//            │ Earlier: 11 steps                       the steps folded away (a flow keeps its newest 40)
//            ○ You asked: retire the secrets · 6m
//            ○ Edited 3 files · 4m
//            │   Removed both keys from the config.    the agent's own words, under the step they followed
//            ● Ran tests: passed · 2m                  the step in progress, last, with the live dot
//
//   Output   the story: the notes, newest last. The usual Output blocks (How to test, Cost, Send, Completed) belong
//            to an orchestrated flow, so a solo flow does not draw them.
//
//   timeline(f), storyHtml(f)   PURE: the markup of the two
//   fill(root, f)               the Live tab, redrawn only when it changed; a NEW step scrolls into view, unless the
//                               user has scrolled up from the newest one
//   story(root, f)              the Output tab of a solo flow
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const chips = s => (window.Terms ? window.Terms.html(esc(s)) : esc(s))
  // times are said by window.Shell.ago, called in place: only shell.js may define a relative-time helper (test/copy.test.mjs)
  const stepsWord = n => `${n} ${n === 1 ? 'step' : 'steps'}`
  const SAYS = { working: 'Working now', quiet: 'Working, quiet for a while', waiting: 'Waiting on you' }

  /** The line above the timeline: what the session is doing now, and how much there is. */
  function summary(f) {
    const S = window.FlowSolo
    const word = f.status === 'done' ? 'Finished' : SAYS[S.live(f)] || 'Nobody is on it now'
    return `<p class="sl-sum">${S.dot(f)}<span>${word}</span><span class="faint">· ${stepsWord(S.count(f))}</span></p>`
  }

  function step(f, n, isLast) {
    const doing = isLast && n.status === 'doing'
    const at = n.solo?.t2 || n.solo?.t
    return `<li class="sl-step${n.type === 'note' ? ' is-ask' : ''}${doing ? ' is-doing' : ''}" data-step="${esc(n.id)}">` +
      `<div class="sl-step-top">${doing ? window.FlowSolo.dot(f) : ''}<span class="sl-t">${esc(n.title)}</span>${at ? `<span class="sl-at">${esc(window.Shell.ago(at))}</span>` : ''}</div>` +
      `${n.why ? `<p class="sl-note">${chips(n.why)}</p>` : ''}</li>`
  }

  function timeline(f) {
    const nodes = f.nodes || []
    const folded = f.solo?.folded || 0
    if (!nodes.length && !folded) return `${summary(f)}<p class="small faint sl-none">No steps yet.</p>`
    const earlier = folded ? `<li class="sl-earlier">Earlier: ${stepsWord(folded)}</li>` : ''
    return `${summary(f)}<ol class="sl-line" aria-label="What the session did, oldest first">${earlier}${nodes.map((n, i) => step(f, n, i === nodes.length - 1)).join('')}</ol>`
  }

  function storyHtml(f) {
    const lines = f.output?.story || []
    if (!lines.length) return '<p class="small faint sl-none">No notes yet. The story is made from what the agent says in its own words while it works.</p>'
    return `<section class="sl-story"><h3 class="ob-h">Story</h3><ol class="sl-story-list">${lines
      .map(l => `<li><span class="sl-note">${chips(l.did)}</span><span class="sl-at">${esc(l.who)}${l.at ? ` · ${esc(window.Shell.ago(l.at))}` : ''}</span></li>`)
      .join('')}</ol></section>`
  }

  const drawn = new WeakMap() // root -> { html, sig } last drawn
  /** Changes when a step was added or the newest one was renamed, not when only an age (`2m`) moved on. */
  const sigOf = f => [f.id, f.solo?.seq, (f.nodes || []).length, (f.nodes || []).at(-1)?.title].join('|')
  /** True when the newest step is on screen: the user has not scrolled up from it. */
  function atEnd(root) {
    const last = root.querySelector('.sl-step:last-child')
    if (!last) return true
    const r = last.getBoundingClientRect()
    return r.top < (root.ownerDocument.defaultView?.innerHeight || 0) && r.bottom > 0
  }

  function fill(root, f) {
    if (!root) return
    const html = timeline(f)
    const prev = drawn.get(root)
    if (prev?.html === html) return
    const sig = sigOf(f)
    const follow = !!prev && prev.sig !== sig && atEnd(root) // a new step, and the user was looking at the newest one
    root.innerHTML = html
    drawn.set(root, { html, sig })
    if (follow) root.querySelector('.sl-step:last-child')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function story(root, f) {
    if (!root) return
    const html = storyHtml(f)
    if (drawn.get(root)?.html === html) return
    root.innerHTML = html
    drawn.set(root, { html, sig: '' })
  }

  window.FlowLive = { timeline, storyHtml, fill, story }
})()
