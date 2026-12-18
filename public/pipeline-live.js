// What an agent box on the Agents page diagram (#/agents) says its agent is doing NOW. pipeline-view.js puts the
// state on the box as data-live and the words as its hover; pipeline.css draws it (a dot in the head, and an edge).
//
//   PipelineLive.state(agent, { tickets, now })   one of:
//     waiting   stopped for your permission or reply (the server's waitingOnYou, waiting.mjs), or a session whose
//               own status says waiting. FIRST: a session held at a permission prompt can still say busy.
//     working   active or running tests (transcripts.mjs stateOf)
//     quiet     working, but its transcript has not moved for QUIET_MS. ⚠️ A HINT, NOT A FAULT: a long test run
//               writes nothing for longer than that, so the box stays green and only stops breathing.
//     pending   not working, with a ticket standing on its box (work it has not started). This is what the old
//               green `busy` dot meant; it is grey now, because green means working.
//     idle      none of those
//   PipelineLive.title(agent, { tickets, now })   the same, in words, for the box's hover; '' when idle
//
// `agent` is the box's /api/status record, or null when no session runs under that name. There is NO failed
// state: the status record carries no failure signal for an agent, and none is invented here.
// Pure: an agent and a count in, a word out (test/pipeline-live.test.mjs).
;(() => {
  const QUIET_MS = 5 * 60_000

  /** How long a working agent's transcript has stood still, in ms; 0 when it has no usable time. */
  function still(agent, now) {
    const t = agent?.transcriptAt ? Date.parse(agent.transcriptAt) : NaN
    return Number.isNaN(t) ? 0 : Math.max(0, now - t)
  }

  function state(agent, { tickets = 0, now = Date.now() } = {}) {
    if (agent?.waitingOnYou || agent?.status === 'waiting') return 'waiting'
    if (agent?.state === 'active' || agent?.state === 'testing') return still(agent, now) >= QUIET_MS ? 'quiet' : 'working'
    return tickets > 0 ? 'pending' : 'idle'
  }

  /** `7 min` under an hour, then whole hours. */
  const span = ms => (ms < 3_600_000 ? `${Math.floor(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h`)

  function title(agent, { tickets = 0, now = Date.now() } = {}) {
    switch (state(agent, { tickets, now })) {
      case 'waiting': {
        const reason = String(agent.waitingOnYou?.reason ?? '').trim()
        return reason ? `Waiting on you: ${reason}` : 'Waiting on you'
      }
      case 'working': return agent.state === 'testing' ? 'Working: running tests or checks' : 'Working'
      case 'quiet': return `Working, quiet for ${span(still(agent, now))}`
      case 'pending': return 'Has work, not started'
      default: return ''
    }
  }

  window.PipelineLive = { QUIET_MS, state, title }
})()
