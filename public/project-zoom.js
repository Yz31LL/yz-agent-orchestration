// The zoom pages of All projects, as PURE markup: one project, one of its flows, one of its agents and the raw
// line behind a step (lens-zoom-routes.mjs). Spec: docs/superpowers/specs/2026-12-23-all-projects-design.md,
// section 4. The live half is project-zoom-live.js; this file touches no document, no network and no timer.
//
//   #/projects/<id>                      one project: its state and figures, its agents, its flows
//   #/projects/<id>/flow/<flowId>        one flow: steps, questions with any answer, story, summary, pull request
//   #/projects/<id>/agent/<sessionId>    one agent's steps, newest at the bottom; Show raw on each step
//
// READ ONLY: nothing here answers, sends, archives or deletes. The ONE button that changes anything is Switch to
// this project (the existing switch); the watched project has Open the full page instead (its Agents page).
// LEFT OUT ON PURPOSE (spec section 4): a flow's Page and its screenshots are only named, never linked.
// ⚠️ EVERYTHING from a project (names, titles, words, results, raw lines) is escaped where it is drawn, in text and
// inside attributes, and a link is drawn only for an https address (test/project-zoom-ui.test.mjs).
// TIMES: an age comes from Shell.ago and a clock time from AllProjects.clock (the copy rule: no page has a time
// helper of its own). A step shows a clock time, so a line never changes just because time passed.
//
//   PURE: hrefOf, crumbs, bannerHtml, projectHtml, flowHtml, stepsFrame, topHtml, stepHtml, lineHtml, rawHtml,
//         pretty, mergeSteps, goneHtml, waitHtml
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const enc = s => encodeURIComponent(String(s ?? ''))
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
  // ⚠️ No alias for Shell.ago here, not even a one-line one: test/copy.test.mjs counts any local age/ago as a
  // relative-time helper of this page's own. Call window.Shell.ago where an age is drawn.
  const RAW_KB = 256 // lens-raw.mjs RAW_MAX, in KB

  /** Pure: the address of a level. */
  function hrefOf({ id, kind, sub } = {}) {
    return `#/projects/${enc(id)}${kind === 'flow' || kind === 'agent' ? `/${kind}/${enc(sub)}` : ''}`
  }

  /** Pure: All projects › the project › where you are. The last one is the page itself, so it is not a link. */
  function crumbs(project, last) {
    const name = project?.name || 'Project'
    const items = ['<a class="link" href="#/projects">All projects</a>']
    if (last === undefined || last === null) items.push(`<span aria-current="page">${esc(name)}</span>`)
    else items.push(`<a class="link" href="${esc(hrefOf({ id: project?.id }))}">${esc(name)}</a>`, `<span aria-current="page">${esc(last)}</span>`)
    return `<nav class="pz-crumbs" aria-label="Breadcrumb">${items.join('<span class="pz-sep" aria-hidden="true">›</span>')}</nav>`
  }

  /** Pure: the line that says this is a look, with the one way to act. */
  function bannerHtml(project) {
    const act = project?.watched
      ? '<a class="link" href="#/agents" data-pz-full>Open the full page</a>'
      : `<button type="button" class="ap-btn" data-pz-switch="${esc(project?.id)}">Switch to this project</button>`
    return `<div class="pz-banner"><p class="pz-readonly">Read-only: you are looking, not acting</p>${act}</div>`
  }

  // ═══ level 2: one project ═══

  const STATUS = { open: 'open', done: 'done', blocked: 'blocked', dropped: 'dropped' }

  function figuresHtml(card) {
    if (!card) return ''
    const A = window.AllProjects
    const state = Object.hasOwn(A.WORDS, card.state) ? card.state : 'idle'
    const word = state === 'waiting' ? `${A.WORDS.waiting}: ${num(card.waiting)}` : A.WORDS[state]
    const d = card.done || {}
    const c = card.cost
    const cost = !c || c.counting ? 'counting' : `${A.money(c.today)} today · ${A.money(c.week)} in 7 days`
    return `<p class="ap-state ap-${state}"><span class="ap-dot" aria-hidden="true"></span>${esc(word)}</p>` +
      `<dl class="ap-figs pz-figs"><div><dt>Done</dt><dd>${num(d.today)} today · ${num(d.week)} in 7 days · ${plural(num(d.prs), 'pull request')} · ${num(d.open)} open</dd></div>` +
      `<div><dt>Cost (estimate)</dt><dd>${cost}</dd></div></dl>`
  }

  function agentRow(a, project, now) {
    // ⚠️ Shell.ago takes a date string; latest.at is milliseconds (as on the cards, all-projects.js).
    const when = a.latest && typeof a.latest.at === 'number' && Number.isFinite(a.latest.at) ? window.Shell.ago(new Date(a.latest.at).toISOString(), now) : ''
    const latest = a.latest
      ? `<span class="pz-latest">${esc(a.latest.text)}${when ? ` <span class="ap-age">${esc(when)}</span>` : ''}</span>`
      : '<span class="pz-latest pz-muted">No step yet</span>'
    const busy = a.status === 'busy'
    return `<li class="pz-row"><a class="link pz-row-name" href="${esc(hrefOf({ id: project.id, kind: 'agent', sub: a.sessionId }))}">${esc(a.name)}</a>` +
      `<span class="pz-chip pz-${busy ? 'busy' : 'idle'}">${busy ? 'working' : 'idle'}</span>${a.waiting ? '<span class="pz-chip pz-waiting">waiting on you</span>' : ''}${latest}</li>`
  }

  function flowRowHtml(f, project) {
    const st = Object.hasOwn(STATUS, f.status) ? f.status : 'open'
    const bits = [`${num(f.steps?.done)} of ${num(f.steps?.total)} steps`, ...(num(f.asks) > 0 ? [plural(num(f.asks), 'open question')] : []), ...(f.agent ? [esc(f.agent)] : [])]
    return `<li class="pz-row"><a class="link pz-row-name" href="${esc(hrefOf({ id: project.id, kind: 'flow', sub: f.id }))}">${esc(f.title)}</a>` +
      `<span class="pz-chip pz-st-${st}">${STATUS[st]}</span>${f.solo ? '<span class="pz-chip">solo</span>' : ''}<span class="pz-meta">${bits.join(' · ')}</span></li>`
  }

  /** Pure: level 2. `failed` says the last read did not answer and this is the one before it. */
  function projectHtml({ project, card, agents, flows, failed } = {}, now) {
    const p = project || {}
    const rows = list(agents)
    const open = list(flows?.open)
    const done = list(flows?.done)
    const left = num(flows?.left)
    const invalid = num(flows?.invalid)
    return `<div class="pz-page">${crumbs(p)}${bannerHtml(p)}` +
      (failed ? '<p class="pz-muted" role="status">The dashboard is not answering. This is the last read.</p>' : '') +
      (p.missing ? `<p class="ap-problem">The data folder of ${esc(p.name)} is missing.</p>` : '') +
      figuresHtml(card) +
      `<h2 class="pz-h">Agents</h2>${rows.length ? `<ul class="pz-list">${rows.map(a => agentRow(a, p, now)).join('')}</ul>` : '<p class="pz-muted">No agent online.</p>'}` +
      '<h2 class="pz-h">Flows</h2>' +
      (open.length ? `<ul class="pz-list">${open.map(f => flowRowHtml(f, p)).join('')}</ul>` : '<p class="pz-muted">No open flow.</p>') +
      (done.length ? `<h3 class="pz-h2">Finished in the last 7 days</h3><ul class="pz-list">${done.map(f => flowRowHtml(f, p)).join('')}</ul>` : '') +
      (left > 0 ? `<p class="pz-muted">${plural(left, 'more flow')} ${left === 1 ? 'is' : 'are'} not shown.</p>` : '') +
      (invalid > 0 ? `<p class="ap-problem">${plural(invalid, 'flow file')} could not be read and ${invalid === 1 ? 'is' : 'are'} left out.</p>` : '') + '</div>'
  }

  // ═══ level 3a: one flow ═══

  const NODE_WORD = { todo: 'to do', doing: 'doing', done: 'done', blocked: 'blocked', skipped: 'skipped' }

  function nodeHtml(n) {
    const title = `<span class="pz-node-title">${esc(n.title)}</span>`
    if (n.type === 'ask') {
      // shown, with no way to answer here: answering is acting, and acting needs Switch to this project
      const answer = n.answer == null ? '<span class="pz-chip pz-waiting">not answered yet</span>' : `<span class="pz-answer">Answer: ${esc(n.answer)}</span>`
      return `<li class="pz-node pz-node-ask"><span class="pz-chip">question</span>${title}${answer}</li>`
    }
    if (n.type === 'note') return `<li class="pz-node pz-node-note"><span class="pz-chip">note</span>${title}</li>`
    const st = Object.hasOwn(NODE_WORD, n.status) ? n.status : 'todo'
    return `<li class="pz-node"><span class="pz-chip pz-ns-${st}">${NODE_WORD[st]}</span>${title}</li>`
  }

  /** Pure: level 3a. */
  function flowHtml({ project, flow } = {}, now) {
    const p = project || {}
    const f = flow || {}
    const st = Object.hasOwn(STATUS, f.status) ? f.status : 'open'
    const chips = `<span class="pz-chip pz-st-${st}">${STATUS[st]}</span>${f.solo ? '<span class="pz-chip">solo</span>' : ''}${f.archived ? '<span class="pz-chip">archived</span>' : ''}`
    const agent = f.agentSession ? `<a class="link" href="${esc(hrefOf({ id: p.id, kind: 'agent', sub: f.agentSession }))}">${esc(f.agent)}</a>` : esc(f.agent)
    const ages = [f.createdAt ? `created ${esc(window.Shell.ago(f.createdAt, now))}` : '', f.updatedAt ? `updated ${esc(window.Shell.ago(f.updatedAt, now))}` : ''].filter(Boolean)
    const nodes = list(f.nodes)
    const story = list(f.story)
    const link = f.pr && typeof f.pr.url === 'string' && /^https:\/\//.test(f.pr.url)
    const pr = link
      ? `<p class="pz-meta"><a class="link" href="${esc(f.pr.url)}" target="_blank" rel="noopener noreferrer">Pull request${num(f.pr.number) > 0 ? ` #${num(f.pr.number)}` : ''}</a>${f.pr.state ? ` (${esc(f.pr.state)})` : ''}</p>`
      : ''
    const extras = [f.hasPage ? 'This flow has a page.' : '', num(f.shots) > 0 ? `${plural(num(f.shots), 'screenshot')}.` : ''].filter(Boolean)
    return `<div class="pz-page">${crumbs(p, f.title)}${bannerHtml(p)}` +
      `<header class="pz-head"><h2 class="pz-title">${esc(f.title)}</h2>${chips}</header>` +
      `<p class="pz-meta">Agent: ${agent || 'none'}${ages.length ? ` · ${ages.join(' · ')}` : ''}</p>` +
      (f.why ? `<p class="pz-text">${esc(f.why)}</p>` : '') +
      `<h3 class="pz-h">Steps</h3>${nodes.length ? `<ol class="pz-nodes">${nodes.map(nodeHtml).join('')}</ol>` : '<p class="pz-muted">No steps yet.</p>'}` +
      (story.length ? `<h3 class="pz-h">Story</h3><ul class="pz-story">${story.map(s => `<li><b>${esc(s.who)}</b> ${esc(s.did)}${s.why ? ` <span class="pz-muted">${esc(s.why)}</span>` : ''}</li>`).join('')}</ul>` : '') +
      (f.summary ? `<h3 class="pz-h">Summary</h3><p class="pz-text">${esc(f.summary)}</p>` : '') +
      pr + (extras.length ? `<p class="pz-muted">${extras.join(' ')} Open them from the project itself.</p>` : '') + '</div>'
  }

  // ═══ level 3b: one agent's steps ═══

  const KINDS = new Set(['action', 'said', 'asked', 'message'])

  /** Pure: the one line of a step. `canRaw` draws Show raw (this PC only; the phone has no raw line at all). */
  function lineHtml(s, canRaw) {
    const clock = window.AllProjects.clock(s.t)
    const time = clock ? `<time class="pz-time">${esc(clock)}</time>` : '<span class="pz-time"></span>'
    let body
    if (s.kind === 'action') {
      const res = s.running ? '<span class="pz-res pz-muted">running…</span>'
        : s.failed ? `<span class="pz-res pz-failed">failed${s.result ? `: ${esc(s.result)}` : ''}</span>`
        : s.result ? `<span class="pz-res">${esc(s.result)}</span>` : ''
      body = `<span class="pz-label">${esc(s.label)}</span>${res}`
    } else {
      const who = s.kind === 'message' ? `From ${esc(s.from || 'another agent')}` : s.kind === 'asked' ? 'You' : 'Agent'
      body = `<span class="pz-who">${who}</span><span class="pz-words">${esc(s.text)}</span>`
    }
    const raw = canRaw ? `<button type="button" class="pz-rawbtn" data-pz-raw="${num(s.seq)}" aria-expanded="false">Show raw</button>` : ''
    return `<div class="pz-line">${time}${body}${raw}</div>`
  }

  /** Pure: one step, with its (closed, empty) box for the raw line. */
  function stepHtml(s, canRaw) {
    const kind = KINDS.has(s.kind) ? s.kind : 'said'
    return `<li class="pz-step pz-${kind}" data-pz-step="${num(s.seq)}">${lineHtml(s, canRaw)}<div class="pz-rawbox" data-pz-rawbox hidden></div></li>`
  }

  /** Pure: what sits above the first step. It can take focus, so focus has a home when Load earlier goes away. */
  function topHtml({ more, cutOff } = {}) {
    const inner = more ? '<button type="button" class="ap-btn" data-pz-earlier>Load earlier</button>' : cutOff ? '<p class="pz-muted">Earlier steps are not kept.</p>' : ''
    return `<div class="pz-top" data-pz-top tabindex="-1">${inner}</div>`
  }

  /** Pure: level 3b without its steps: the live half adds them to the list one by one, so a refresh keeps scroll. */
  function stepsFrame({ project, session, unread, more, cutOff } = {}) {
    const p = project || {}
    const s = session || {}
    return `<div class="pz-page">${crumbs(p, s.name || 'Agent')}${bannerHtml(p)}` +
      `<header class="pz-head"><h2 class="pz-title">${esc(s.name || 'Agent')}</h2>${s.ended ? '<span class="pz-chip">session ended</span>' : ''}</header>` +
      (unread ? '<p class="pz-muted" role="status">The steps cannot be read right now.</p>' : '') +
      `${topHtml({ more, cutOff })}<ol class="pz-steps" data-pz-steps></ol></div>`
  }

  // ═══ level 4: the raw line ═══

  /** Pure: a raw line as indented JSON; as it is when it does not parse (a cut line never does). */
  function pretty(text) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return String(text ?? '')
    }
  }

  function rawPart(title, part) {
    if (!part) return ''
    const note = part.cut ? `<p class="pz-muted">Cut at ${RAW_KB} KB: the full line is ${Math.round(num(part.size) / 1024)} KB.</p>` : ''
    return `<h4 class="pz-rawh">${title}</h4><pre class="pz-pre" tabindex="0">${esc(pretty(part.text))}</pre>${note}`
  }

  /** Pure: the unfolded raw line of a step: the call first, then its result; or one line saying why there is none. */
  function rawHtml(raw) {
    if (!raw || raw.error || !raw.call) return `<p class="pz-muted" role="status">${esc(raw?.error || 'This step can no longer be read.')}</p>`
    return rawPart(raw.result ? 'The call' : 'The line', raw.call) + rawPart('Its result', raw.result)
  }

  // ═══ shared ═══

  /** Pure: steps kept by their number, in order; an incoming step replaces the one with its number. */
  function mergeSteps(have, incoming) {
    const by = new Map()
    for (const s of [...(Array.isArray(have) ? have : []), ...(Array.isArray(incoming) ? incoming : [])]) {
      if (s && Number.isFinite(s.seq)) by.set(s.seq, s)
    }
    return [...by.values()].sort((a, b) => a.seq - b.seq)
  }

  /** Pure: what is not there. */
  function goneHtml(what, project) {
    if (what === 'project') return '<div class="pz-page"><p role="status">This project is no longer in the list.</p><p><a class="link" href="#/projects">All projects</a></p></div>'
    return `<div class="pz-page">${crumbs(project)}<p role="status">Not found in this project.</p>` +
      `<p><a class="link" href="${esc(hrefOf({ id: project?.id }))}">Back to ${esc(project?.name || 'the project')}</a></p></div>`
  }

  const waitHtml = () => '<div class="pz-page"><p class="ap-wait" role="status">Reading…</p></div>'

  window.ProjectZoom = { hrefOf, crumbs, bannerHtml, projectHtml, flowHtml, stepsFrame, topHtml, stepHtml, lineHtml, rawHtml, pretty, mergeSteps, goneHtml, waitHtml }
})()
