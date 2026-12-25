// The Inbox, drawn: the header button, a row per kind with its quick action, the two groups, the tabs, the news,
// the panel and the page (spec docs/superpowers/specs/2026-12-25-inbox-design.md). PURE: this file only returns
// markup. inbox.js fetches GET /api/inbox, paints with these and listens for the clicks.
//
//   badge(counts) / buttonHtml(counts)       the ONE count: what holds an agent up now; anything else is a dot
//   rowHtml(row, { now, ui })                <li data-ib-row="<key>">: kind, title, from, how long, its action
//   waitingHtml(data, { full, filter, now, ui })   the two groups; the panel shows PANEL_MAX rows a group, the page
//                                            (full) every row, the filter chips and the folded tickets
//   newsHtml(data, { now })                  the news lines and Mark read
//   tabsHtml(counts, tab, id)                the two real tabs
//   panelHtml(data, state) / pageHtml(data, state)   state: { tab, filter, now, ui }
//   ui: { busy: Set of row keys being acted on, sent: Map of row keys whose action went out (optional),
//         errors: { <row key>: the dashboard's sentence } }
//
// What inbox.js listens for: data-ib-open="<row or line key>", data-ib-act="<what>", form[data-ib-reply],
// data-ib-tab, data-ib-chip, data-ib-read, data-ib-close, data-ib-all, and FlowBoard.askControls' own
// [data-answer] and form[data-text]. The Completed tick is CompletedView's, handled by completed-view.js.
//
// ⚠️ EVERYTHING here that an agent or a file wrote goes through esc(). A link out is drawn ONLY for an address
// that starts with https://, and opens in a new tab with no opener.
;(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const list = v => (Array.isArray(v) ? v : [])
  // NOT a time helper of its own: it only asks Shell.ago (shell.js), and says nothing while shell.js is absent.
  const shellAgo = (iso, now) => window.Shell?.ago?.(iso, now) || ''
  const https = u => /^https:\/\//.test(String(u || ''))

  /** How many rows of a group the panel shows before See all. */
  const PANEL_MAX = 20
  const KIND = { session: 'Session', ask: 'Question', undelivered: 'Not delivered', blocked: 'Blocked', hand: 'By hand', output: 'Output', alert: 'Alert', held: 'Held', suggestion: 'Suggestion', pr: 'Pull request', ticket: 'Ticket' }
  /** The page's chips, in the order of the groups: [kind, label]. */
  const FILTERS = [['all', 'All'], ['session', 'Sessions'], ['ask', 'Questions'], ['undelivered', 'Not delivered'], ['blocked', 'Blocked'], ['hand', 'By hand'], ['output', 'Outputs'], ['alert', 'Alerts'], ['held', 'Held'], ['suggestion', 'Suggestions'], ['pr', 'Pull requests']]
  const NEWS_KIND = { flow: 'Flow', delivery: 'Answers', ticket: 'Ticket', commit: 'Commits', proof: 'Proof', chat: 'Chat', agent: 'Agent' }
  /** What a press costs, said on the row (the spec: answers and replies cost what they cost today, and the row says so). */
  const COST = { answer: 'Your answer goes to the agent in one paid turn.', reply: 'Your reply goes to the session as one paid message.', retry: 'Retry sends it again: one paid turn.' }
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13.5 6.5 5h11L20 13.5V19H4Z"/><path d="M4 13.5h4.5a3.5 3.5 0 0 0 7 0H20"/></svg>'

  // ═══ the button ═══

  /** The one count (what holds an agent up now), or a dot for anything else, and how a screen reader says it. */
  function badge(counts) {
    const count = Math.max(0, Number(counts?.now) || 0)
    const dot = !count && ((Number(counts?.later) || 0) > 0 || (Number(counts?.unread) || 0) > 0)
    return { count, dot, label: count ? `Inbox, ${count} waiting for you` : dot ? 'Inbox, nothing holds an agent up, something is new' : 'Inbox, nothing waits for you' }
  }

  function buttonHtml(counts) {
    const b = badge(counts)
    return `${ICON}<span class="ib-btn-label">Inbox</span>${b.count ? `<span class="ib-count">${b.count}</span>` : b.dot ? '<i class="ib-dot" aria-hidden="true"></i>' : ''}`
  }

  // ═══ a row ═══

  function kindWord(r) {
    if (r.kind === 'session') return r.wait === 'question' ? 'Needs your reply' : 'Needs your OK'
    if (r.kind === 'hand' && r.progress?.total) return `${KIND.hand} · ${r.progress.done} of ${r.progress.total}`
    if (r.kind === 'ticket') return `${KIND.ticket} ${r.ticketId || ''}`.trim()
    return KIND[r.kind] || ''
  }

  /** Open: a button the live half resolves by the row's key, or for a pull request a link out (https only). */
  function openHtml(r) {
    if (r.open?.to === 'url') return https(r.open.href) ? `<a class="ib-open" href="${esc(r.open.href)}" target="_blank" rel="noopener noreferrer">Open</a>` : ''
    return `<button type="button" class="ib-open" data-ib-open="${esc(r.key)}">Open</button>`
  }
  const actHtml = (what, label, cls = '') => `<button type="button"${cls ? ` class="${cls}"` : ''} data-ib-act="${what}">${label}</button>`
  const acts = html => `<div class="ib-acts">${html}</div>`
  const cost = what => `<p class="ib-cost">${COST[what]}</p>`

  /** A waiting session: a reply box for a question (and how the last reply went); a permission prompt only opens. */
  function replyHtml(r) {
    if (r.wait !== 'question') return `<p class="ib-note">Approve or deny it in VS Code: a message cannot press the button.</p>${acts(openHtml(r))}`
    const id = esc(r.sessionId)
    const rep = r.reply
    const sending = rep?.status === 'sending'
    const off = sending ? ' disabled' : ''
    const state = !rep ? ''
      : sending ? '<p class="ib-state">Sending your reply…</p>'
      : rep.status === 'sent' ? `<p class="ib-state is-sent">Sent ${esc(shellAgo(rep.sentAt))}. This clears once the session picks it up.</p>`
      : `<p class="ib-state is-failed">Not delivered: ${esc(rep.error || 'the message did not go out')}. ${actHtml('reply-retry', 'Retry', 'link')}</p>`
    return `<form class="ib-reply" data-ib-reply="${id}"><textarea name="reply" rows="2" maxlength="2000" data-key="ibreply:${id}" aria-label="Your reply to ${esc(r.title)}" placeholder="Your reply. Enter sends, Shift+Enter adds a line."${off}></textarea>` +
      `<button type="submit" class="primary"${off}>Send</button></form>${state}${cost('reply')}`
  }

  /** A row's controls. rowHtml wraps them in ONE fieldset, switched off while the row is busy or sent. */
  function actionHtml(r) {
    switch (r.action) {
      case 'answer': {
        const a = r.ask || {}
        const controls = window.FlowBoard?.askControls({ id: r.flowId }, { id: r.nodeId, kind: a.kind, yes: a.yes, no: a.no, answer: null }, 'ib') || ''
        return `<div class="ib-ask" data-flow="${esc(r.flowId)}"><p class="ib-q">${esc(a.title || '')}</p>${acts(controls)}</div>${cost('answer')}`
      }
      case 'reply': return replyHtml(r)
      case 'retry': return acts(actHtml('retry', 'Retry', 'primary') + openHtml(r)) + cost('retry')
      case 'complete': {
        const tick = window.CompletedView?.tickHtml({ id: r.flowId, title: r.title }) || ''
        const pr = r.pr && https(r.pr.url) ? `<a class="link" href="${esc(r.pr.url)}" target="_blank" rel="noopener noreferrer">${esc(r.pr.label)}</a>` : ''
        return acts(tick + pr + openHtml(r))
      }
      case 'dismiss': return acts(actHtml('dismiss', 'Dismiss for today') + (r.snooze ? actHtml('snooze', 'Snooze a week') : '') + openHtml(r))
      case 'resume': return acts(actHtml('resume', 'Resume', 'primary') + openHtml(r))
      case 'release': return acts(actHtml('release', 'Release', 'primary') + openHtml(r))
      case 'decide': return acts(actHtml('accept', r.rule ? 'Accept as a note' : 'Accept', 'primary') + actHtml('reject', 'Reject') + openHtml(r))
      default: return r.kind === 'session' ? replyHtml(r) : acts(openHtml(r))
    }
  }

  function rowHtml(r, o = {}) {
    const waited = shellAgo(r.since, o.now)
    const meta = [`<span class="ib-kind k-${esc(r.kind)}">${esc(kindWord(r))}</span>`, r.from ? esc(r.from) : '', waited ? `waiting ${esc(waited)}` : ''].filter(Boolean)
    const title = r.open?.to === 'url' ? `<span class="ib-title">${esc(r.title)}</span>` : `<button type="button" class="link ib-title" data-ib-open="${esc(r.key)}">${esc(r.title)}</button>`
    const error = o.ui?.errors?.[r.key]
    // ⚠️ busy (being sent) or sent (went out, the list not read since): EVERY control of the row is off, the
    // question's own buttons and fields (FlowBoard.askControls) and the reply form included; ui.sent may be absent
    const sent = !!o.ui?.sent?.has?.(r.key)
    const off = sent || !!o.ui?.busy?.has?.(r.key)
    return `<li class="ib-row k-${esc(r.kind)}" data-ib-row="${esc(r.key)}"><div class="ib-top">${title}<span class="ib-meta">${meta.join('<span aria-hidden="true">·</span>')}</span></div>` +
      (r.reason ? `<p class="ib-why">${esc(r.reason)}</p>` : '') + `<fieldset class="ib-do"${off ? ' disabled' : ''}>${actionHtml(r)}</fieldset>` +
      (sent ? '<p class="ib-state is-sent">Sent. The list has not refreshed yet.</p>' : '') + (error ? `<p class="ib-error" role="alert">${esc(error)}</p>` : '') + '</li>'
  }

  // ═══ Waiting for you ═══

  function groupHtml(title, rows, o = {}) {
    if (!rows.length) return ''
    const cap = o.cap ?? rows.length
    const more = rows.length > cap ? `<p class="ib-more"><a class="link" href="#/inbox" data-ib-all>See all ${rows.length}</a></p>` : ''
    return `<section class="ib-group"><h3 class="ib-h">${esc(title)} <span class="ib-n">${rows.length}</span></h3><ol class="ib-rows">${rows.slice(0, cap).map(r => rowHtml(r, o)).join('')}</ol>${more}</section>`
  }

  /** The page's chips: All, then one per kind that has a row (and the one in effect, even when it emptied). */
  function chipsHtml(data, filter) {
    const rows = [...list(data?.now), ...list(data?.later)]
    const n = k => (k === 'all' ? rows.length : rows.filter(r => r.kind === k).length)
    return `<div class="lg-chips ib-chips" role="group" aria-label="Show in the inbox">${FILTERS.filter(([k]) => k === 'all' || k === filter || n(k) > 0)
      .map(([k, label]) => `<button type="button" data-ib-chip="${k}" aria-pressed="${k === filter}">${label} <span class="ib-n">${n(k)}</span></button>`).join('')}</div>`
  }

  function waitingHtml(data, o = {}) {
    if (!data) return '<p class="ib-empty">Loading…</p>'
    const full = !!o.full
    const filter = full && FILTERS.some(([k]) => k === o.filter) ? o.filter : 'all'
    const pick = rows => (filter === 'all' ? list(rows) : list(rows).filter(r => r.kind === filter))
    const tickets = list(data.tickets)
    const notes = (data.stale ? `<p class="ib-stale warn">Could not refresh the inbox: ${esc(data.stale)} This is the last list.</p>` : '') +
      (list(data.missing).length ? `<p class="ib-missing">Could not read ${esc(list(data.missing).join(', '))}. The rest is up to date.</p>` : '')
    const cap = full ? undefined : PANEL_MAX
    const groups = groupHtml('Holding an agent up now', pick(data.now), { ...o, cap }) + groupHtml('When you have time', pick(data.later), { ...o, cap })
    const empty = groups ? '' : `<p class="ib-empty">${filter === 'all' ? 'Nothing waits for you. The agents can go on by themselves.' : 'Nothing of this kind waits for you.'}</p>`
    const fold = !tickets.length ? ''
      : full ? `<details class="ib-fold"><summary>Tickets marked as needing a person <span class="ib-n">${tickets.length}</span></summary><ol class="ib-rows">${tickets.map(r => rowHtml(r, o)).join('')}</ol></details>`
      : `<p class="ib-more"><a class="link" href="#/inbox" data-ib-all>${plural(tickets.length, 'ticket')} marked as needing a person</a></p>`
    return notes + (full ? chipsHtml(data, filter) : '') + groups + empty + fold
  }

  // ═══ News ═══

  function newsHtml(data, o = {}) {
    if (!data) return '<p class="ib-empty">Loading…</p>'
    const lines = list(data.news)
    const unread = Number(data.counts?.unread) || 0
    const head = `<div class="ib-news-head"><span>${unread ? `${unread} new` : 'Nothing new'}</span><button type="button" data-ib-read${unread ? '' : ' disabled'}>Mark read</button></div>`
    if (!lines.length) return `${head}<p class="ib-empty">Nothing happened in the last 7 days.</p>`
    const lineHtml = l => {
      const when = shellAgo(l.at, o.now)
      const meta = [esc(NEWS_KIND[l.kind] || ''), when ? esc(when) : '', l.new ? '<b>new</b>' : ''].filter(Boolean).join(' · ')
      return `<li class="ib-line${l.new ? ' is-new' : ''}"><button type="button" class="link ib-line-t" data-ib-open="${esc(l.key)}">${esc(l.text)}</button><span class="ib-meta">${meta}</span></li>`
    }
    return `${head}<ol class="ib-news">${lines.map(lineHtml).join('')}</ol>`
  }

  // ═══ the tabs, the panel, the page ═══

  /** Two real tabs. `id` keeps the panel's ids (ib) apart from the page's (ibp): both can be on screen at once. */
  function tabsHtml(counts, tab, id = 'ib') {
    const n = Number(counts?.now) || 0
    const unread = Number(counts?.unread) || 0
    const t = (key, label) => `<button type="button" role="tab" id="${id}Tab-${key}" data-ib-tab="${key}" aria-selected="${tab === key}" aria-controls="${id}Pane" tabindex="${tab === key ? 0 : -1}">${label}</button>`
    return `<div class="ib-tabs" role="tablist" aria-label="Inbox">${t('waiting', `Waiting for you${n ? ` · ${n}` : ''}`)}${t('news', `News${unread ? ' <i class="ib-dot" aria-label="new"></i>' : ''}`)}</div>`
  }

  function bodyHtml(data, s, id) {
    const tab = s.tab === 'news' ? 'news' : 'waiting'
    return `${tabsHtml(data?.counts, tab, id)}<div class="ib-pane" id="${id}Pane" role="tabpanel" aria-labelledby="${id}Tab-${tab}">${tab === 'news' ? newsHtml(data, s) : waitingHtml(data, s)}</div>`
  }

  const panelHtml = (data, s = {}) =>
    '<div class="ib-head"><h2 id="ibHead">Inbox</h2><button type="button" class="ib-x" data-ib-close aria-label="Close the inbox">×</button></div>' +
    bodyHtml(data, { ...s, full: false, filter: 'all' }, 'ib') + '<div class="ib-foot"><a class="link" href="#/inbox" data-ib-all>See all →</a></div>'

  const pageHtml = (data, s = {}) => bodyHtml(data, { ...s, full: true }, 'ibp')

  window.InboxView = { PANEL_MAX, KIND, FILTERS, COST, badge, buttonHtml, rowHtml, waitingHtml, newsHtml, tabsHtml, panelHtml, pageHtml }
})()
