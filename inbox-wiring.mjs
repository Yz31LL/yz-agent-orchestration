// The Inbox bound to this machine: server.mjs makes it with ONE call and mounts its route with one line.
//
//   makeInboxServer({ port, git, getStatus, predictRoute, prListRoute, health })   -> { handle, build }
//
// What it wires: the sources of inbox-routes.mjs, each the SAME read its own page already makes, so the inbox and
// the page it replaces can never disagree:
//   human        what GET /api/human answers (human-routes.mjs humanGet)
//   outputs      what GET /api/outputs answers (completed-routes.mjs outputsGet)
//   alerts       what GET /api/alerts answers (predict-routes.mjs route.alerts())
//   health       the watchdog's view (insight-wiring.mjs health()); with the watchdog off, nothing is held
//   suggestions  the suggestions file; null when it does not parse, so they are named as not read
//   prs          the Pull requests list as last read; null when it could not be read and has nothing kept
//   flows        the flow files
//   digest       the Since digest (since.mjs sinceRoute) with room for the news
//   chat         the chat agent's name and log
//   agents       each agent's state and last activity, from the server's shared status (getStatus(false)): the
//                server rebuilds that status when its cache is stale, so a news read can start one build, at most
//                once per news read (inbox-routes.mjs starts one news read a minute at most)
// READ ONLY: nothing here writes a flow, decides a suggestion or runs a turn. The alerts source is the same call
// GET /api/alerts makes, and like it, it records which alerts were raised (predict state); besides that, the inbox
// adds no write of its own except the news read mark (inbox-store.mjs).

import { chatLog } from './chat.mjs'
import { outputsGet } from './completed-routes.mjs'
import { collections, readSource } from './factory.mjs'
import { listFlows } from './flows.mjs'
import { humanGet } from './human-routes.mjs'
import { makeInboxRoute } from './inbox-routes.mjs'
import { readSuggestions } from './insight-suggestions.mjs'
import { sinceRoute } from './since.mjs'

export function makeInboxServer({ port, git, getStatus, predictRoute, prListRoute, health }) {
  return makeInboxRoute({
    port,
    sources: {
      human: () => humanGet().body,
      outputs: () => outputsGet().body,
      flows: () => listFlows().flows,
      alerts: async () => (predictRoute ? (await predictRoute.alerts())?.body ?? null : null),
      health: () => (typeof health === 'function' ? health() : null) ?? { checks: [] },
      suggestions: () => {
        const s = readSuggestions()
        return s.broken ? null : s
      },
      prs: () => {
        const s = prListRoute?.list.snapshot()
        if (!s) return null
        return s.problem && !s.items?.length ? null : s.items
      },
      digest: (since, max) => sinceRoute(since, { git, getStatus, listFlows, collections, readSource }, { max }),
      chat: () => {
        const c = chatLog()
        return { name: c.name, log: c.log }
      },
      agents: async () => ((await getStatus(false))?.agents || []).map(a => ({ label: a.label, state: a.state, at: a.transcriptAt || a.updatedAt })),
    },
  })
}
