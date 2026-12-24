# All projects: one view of every project, and a read-only path down to an agent's steps

Date: 2026-12-23. Status: design approved in chat; Part 1 and Part 2 built (what changed is at the end).

## The problem

The dashboard watches ONE project at a time. About forty of its modules fix their data folder at first import
(`DATA_DIR` in `project-store.mjs`, used by `flows.mjs`, `factory-state.mjs`, `spend.mjs` and the rest), so
choosing another project in the Project menu writes `active` and restarts the server (`restart.mjs`).

It does notice other work on this machine: every 10 seconds it finds the live Claude Code sessions, groups them by
folder (`orchestration-detect.mjs group`) and draws a card per folder on the Agents page. A card says who is
online. It cannot be opened, and it says nothing of what the agents are doing, what got done or what it cost.

So with two or three projects running there is no place to see them all, and looking at another project means a
restart and losing your place.

## The goal

1. **All projects**: one page that shows every project at once. First what is happening right now, then what got
   done and what it costs as smaller figures.
2. **A zoom path**: from that page into one project, then one flow or one agent, then the agent's steps, then the
   raw line behind a step. All of it without switching projects, and all of it read-only.

Looking at a project must never change it. To ACT on a project (answer a question, ask an agent, send a relay) the
user still switches to it, exactly as today.

## Decisions made with the user

| Question | Decision |
| --- | --- |
| What the top view tells you | All three: right now first; what got done and what it costs as smaller figures |
| Which projects appear | Two tiers: added projects as full cards; folders the dashboard only noticed as small cards with Add as project |
| What zooming in does | Look without switching: read-only down to the logs; acting needs Switch to this project |
| The deepest level | Readable steps first; each step can be opened to its raw line |
| The phone | The all-projects view and the readable steps; never the raw lines |
| A step on the phone | The agent's words and a short label per action; never the result text |
| How it is built | A read-only project lens inside the one server (not a helper server per project, not a rework to hold every project) |
| How it is delivered | Two parts, each working on its own: Part 1 the all-projects view, Part 2 the zoom path. One plan per part |

## Terms

- **Added project**: an entry in `projects.json` (`project-store.mjs`), or the primary project (config.json).
- **Watched project**: the one the server runs for (`CURRENT_PROJECT`). Exactly one at a time, as today.
- **Noticed folder**: a folder with a live Claude session that is not an added project's repo (an orchestration
  with `projectId: null` from `orchestration-detect.mjs group`).
- **Lens**: the read-only reader for one added project.
- **Summary**: the facts one card shows, worked out from what the lens read.
- **Step**: one event of a session's activity feed (`transcripts.mjs`, `scan.feed.events`).
- **Raw line**: the JSON line of the session file a step was built from.

## 1. The lens

### What it is

A new module, `project-lens.mjs`. `lensFor(project, deps)` returns an object of READ functions for that project
and nothing else. It never imports a write function and never calls one.

It does not go through the modules that are fixed at import. It builds its own paths from the project:

- the data folder from `projectDataDir(project, DATA_ROOT)` (`project-store.mjs`): `data/` for the primary
  project, `data/projects/<id>/` for any other;
- the project's settings as the files say now, from `projectTarget(project).raw()` (`orchestration-parts.mjs`):
  the repo, `sessionCwdMatch`, the pipeline and the prices.

### What it reads

| Reader | Source | Notes |
| --- | --- | --- |
| `flows()` | `<dataDir>/flows/*.json` | Each file parsed and checked with the pure `validateFlow` (`flows.mjs`). The lens does NOT call `derive`: it looks words up in the watched project's glossary, so it is not neutral between projects; the summary counts a flow's open questions itself. A file that does not parse or validate is counted in `invalid` and skipped, as `listFlows` does. Archived and solo flows are returned with their marks; the caller filters |
| `flow(id)` | one flow file | The id is held to the flow slug rule before a path is built |
| `sessions()` | the live sessions the detection tick already read (`claude-registry.mjs readSessions`) | Only those whose folder is this project, by the SAME rule `group` uses (the repo holds the cwd; `sessionCwdMatch` only for a project with no repo). Each `{ sessionId, name, status: busy or idle, cwd, startedAt }` |
| `waits()` | `data/waiting/` (`waiting.mjs readWaits` and `standingWaits`, shared by every project) | As built: the standing waits of this project's LIVE sessions (`sessions()`), not every wait whose `cwd` is under its folder. A question from a session that has closed cannot be answered any more, and the noticed folders count their waits the same way |
| `spend()` | `<dataDir>/spend.jsonl` | The dashboard's own paid turns for that project. A torn line is skipped, as `readSpend` does |
| `lastMove()` | the newest modified time among the transcripts of this project's live sessions | A stat only; no file is read |
| `steps(sessionId, since)` | the session's transcript (`transcripts.mjs scanTranscript`, `feedSince`) | Part 2. Only for a session that `sessions()` or the project's Claude folder (`projectDirFor`) holds |
| `rawLine(sessionId, seq)` | the same transcript | Part 2. `seq` is the feed event's own number. This machine only (section 5) |

The watched project is read through the lens too, so every card is built the same way.

### Rules the lens keeps

- **No writes.** A test reads `project-lens.mjs` as text and fails if it imports any write function of `node:fs`
  (`writeFileSync`, `appendFileSync`, `rmSync`, `mkdirSync`, `renameSync` and the `promises` forms), `atomic-write.mjs`,
  or any writer of `flows.mjs`.
- **A project is named by its id only.** The id must match the project id rule and be in the list; the lens is
  never handed a folder from a request.
- **A session belongs to its project.** `steps` and `rawLine` look a session up only among that project's own
  sessions and transcript folder, so a session id from another project finds nothing.
- **Every reader fails soft.** A missing folder, a missing file or a file caught mid-write gives an empty answer
  and a `problems` line, never a throw that would stop the other projects.

### The cost counter, and the one cache it keeps

Agent tokens for a project are counted from Claude's session files, as the Tokens page does for the watched
project: `token-index.mjs makeTokenIndex({ claudeDirs, match, file })` over the project's transcripts, priced by
`token-usage.mjs` (`priceTable`, `priceFor`, `costOf`) with the project's own `tokens.prices`. The same functions
on the same input, so the card and the Tokens page cannot disagree.

`makeTokenIndex` keeps an index file so that a 100 MB transcript is read once. That is the ONE file this feature
writes, and it is not written by the lens and not under any project's folder:

- a separate module, `lens-cost.mjs`, owns it;
- the file is `data/lens-cache/<projectId>-tokens.json` under the data ROOT, the dashboard's own folder;
- it is a cache: deleting it only costs a recount.

Cost is recounted at most once a minute per project, in the background. Until the first count ends a card says
`counting` where the figure goes.

## 2. The summary

A new pure module, `project-summary.mjs`: `summarize({ project, flows, sessions, waits, spend, tokens, lastMove,
now })` returns the card's facts. No file access, so every case is a unit test.

### The state

One of five, decided in this order:

1. **Waiting on you**: at least one standing wait (a session stopped for permission or a reply), or an open
   question on a flow that is neither archived nor finished (counted by the summary's own `openAsks`). The count is
   both added together.
2. **Offline**: no live session.
3. **Working**: at least one session is `busy`.
4. **Stuck**: a flow is `blocked`, or there are open flows and `lastMove` is more than 30 minutes ago
   (`STUCK_AFTER_MS`, a constant, not a setting).
5. **Idle**: anything else: sessions are online and nothing is busy.

A project with no session but an open question is Waiting on you, not Offline: the answer is sent when a session
opens.

### The figures

- **Right now**: sessions online, sessions busy, and the latest step in one line with its age (`stateOf(scan,
  working).lastTool` of the live session whose transcript changed last: the agent's name, what it ran, how long
  ago). No latest step when the project has no live session.
- **What got done**: flows finished today and in the last 7 days, counted at `doneTime(flow)`: the newest pass the
  flow records (QA, Security or Senior), else its last update. The scorecard's `completed.mjs finishedAt` needs the
  project's pipeline graph, which is built only for the watched project, so the two can differ by a flow for a
  project that is not watched. Pull requests opened in the last 7 days (`output.pr`); flows still open. Solo walkthroughs are counted apart (`solo`), never in the flow figures.
- **The last 7 days** means 7 local calendar days, today and the 6 before, for done and for cost alike (token
  totals are kept per local day).
- **What it costs**: today and the last 7 days. Each is the dashboard's own turns (`spend.jsonl`) plus the agents'
  tokens priced as above. Shown as one sum with the two parts in its hover text, and labelled an estimate.
  "Today" is the local calendar day, as in `spend.mjs`.
- **Watched**: true for the watched project, else false. The card says `not watched` so a quiet card is not read
  as nothing happening: solo walkthroughs and relay records are written only for the watched project.

### The order of the cards

By how much they need the user: Waiting on you, Stuck, Working, Idle, Offline; inside a state, the watched project
first, then by name. (The state is DECIDED in the order of the list above; the cards are SHOWN in this order.)

## 3. Part 1: the All projects page

### The route

`GET /api/all-projects` (`lens-routes.mjs`), read only:

```
{ builtAt, totals: { waiting, working, costToday, counting },
  projects: [ { id, name, watched, state, waiting, online, busy, latest: { agent, text, at } | null,
                done: { today, week, prs, open, solo }, cost: { today, week, counting, parts },
                problems: [ ... ], broken, asOf } ],
  noticed:  [ { key, name, folder, ide, online, busy, waiting, lastSeen } ] }
```

- Built on the existing 10 second detection tick and kept in memory; a request returns the kept answer.
- If a tick fails for one project, that project keeps its last good card with `asOf` set to when it was read.
- `broken` is true for a project whose data folder is missing, or that could not be read and has no earlier card.
- `noticed` is the detection's orchestrations with no project (`detectRoute.list()`: the live ones, then the
  remembered ones that are offline, which carry `lastSeen`), with a count of standing waits under the folder.
  The account and its usage are NOT included here (the Agents page already shows them, to this machine only).
- GET and HEAD only; anything else is 405.

### The page

`#/projects`, a new entry **All projects** in the left rail (`public/all-projects.js`, `public/all-projects.css`)
and at the top of the Project menu.

- **A strip across the top**: things waiting on you, agents working, cost today, each summed over the added
  projects.
- **Tier one**: a full card per added project, in the order of section 2. The name, a `watched` or `not watched`
  tag, the state in words and colour (never colour alone), the right-now line, then the done and cost figures small.
- **Tier two**: under a thin heading, a small card per noticed folder: name, online or offline, the IDE, agents
  online, how many wait on you, and **Add as project** (the existing dialog of the Agents page).
- **A broken project** shows a card with one plain line (its folder cannot be read) instead of figures.
- It refreshes every 10 seconds by replacing only the cards whose facts changed, and keeps scroll and focus.
- **Until Part 2 lands**: clicking the watched project's card opens its existing Agents page, and any other card
  offers **Switch to this project** (the existing switch, with its existing refusals).

## 4. Part 2: the zoom path

Every level has its own address, so Back works and a saved link reopens the same place. A breadcrumb sits at the
top, for example `All projects › Flinki v2 › Agent 2`.

| Level | Address | Shows |
| --- | --- | --- |
| 1 | `#/projects` | Section 3 |
| 2 | `#/projects/<id>` | One project |
| 3a | `#/projects/<id>/flow/<flowId>` | One flow |
| 3b | `#/projects/<id>/agent/<sessionId>` | One agent's steps |
| 4 | inside 3b | One step's raw line, unfolded in place |

### Level 2: one project

A line at the top: `Read-only: you are looking, not acting`, with **Switch to this project** beside it. Then:

- **Agents**: each live session: its name, busy or idle, its latest step, and whether it waits on you.
- **Flows**: open ones first, then those finished in the last 7 days, at most 50, solo walkthroughs marked as on
  the Flows page.
- The done and cost figures of the card.

For the watched project the same page is shown, plus **Open the full page**, a link to the existing Agents page.

### Level 3a: one flow

Its title, status, agent, created and updated times, its steps with their state, its output text (story, summary),
its questions with any answer (shown, with no way to answer here), and its pull request link. The agent's name
links to level 3b when that agent has a live session in the project.

### Level 3b: one agent

Its steps in time order, newest at the bottom: the last 200, with **Load earlier** above, back to the 500 steps
the activity feed keeps (`FEED_MAX_EVENTS`, built from the last 4 MB of the session file). Past that the page says
`Earlier steps are not kept`; reading a whole session file is out of scope. New steps are fetched
every 5 seconds while the page is open (`since` is the feed cursor), and the transcript is read only while a page
asks for it. One step is one line: the agent's words, or the action (the command, or the file read or changed) with
a short result, as the watched project's agent view shows today. A session that closed keeps its steps, marked
`session ended`.

### Level 4: the raw line

On this PC, each step has **Show raw**. It unfolds the exact line the session file holds, as indented JSON in a
block that scrolls on its own. A line longer than 256 KB is cut there, with a line saying so and its full size.
An action has two lines, the call and its result; both are shown, the call first.

To find a step's line again, the feed must remember where it came from. ⚠️ This is the one change to shared
code: `scanTranscript` records on each feed event the file position and length of the line it was built from
(and of the result line, when one arrives), in memory only. `rawLine` reads exactly those bytes and checks they
still parse as one JSON line; if the file was replaced since, it answers `This step can no longer be read`.

### The routes

All under `/api/lens/<projectId>/`, GET and HEAD only, each answering 404 for a project that is not in the list:

- `flows` : the flows list of level 2 (trimmed: id, title, status, agent, solo, times, counts).
- `flow?id=` : one flow for level 3a.
- `agents` : the sessions of level 2 with their latest step.
- `steps?session=&since=&before=` : level 3b.
- `raw?session=&seq=` : level 4 (section 5).

### Left out of Part 2, on purpose

- **A flow's Page and its screenshots.** Each needs its own locked route per project (`page-lock.mjs`, the evidence
  route), and neither is a log. A flow at level 3a says `This flow has a page` or `N screenshots` in words, with
  no link.
- **Opening a noticed folder.** It is added as a project first (one click); then it has a lens.
- **Acting from a zoom page.** No answer, relay, archive, send or delete. The only button that changes anything is
  Switch to this project.

## 5. Safety

- **Reads only.** Every new route refuses anything but GET and HEAD. The frame refusal of the flow pages work
  already covers `/api/`.
- **Ids before paths.** Project id: the project id rule and in the list. Flow id: the flow slug rule. Session id:
  the safe id rule of `waiting.mjs` (`^[A-Za-z0-9_-]{1,100}$`). A resolved path is checked to stay inside the
  folder it was built for.
- **Raw lines never leave this machine.** `raw` answers only a `Host` of this machine (`local-origin.mjs
  hostAllowed`), the rule `GET /api/detected` follows, and it is never served on the phone listener.
- **Session text is text.** Everything read from a transcript or a flow file is escaped where it is drawn; none
  of it is ever used as markup.
- **A raw line can hold a secret.** It is whatever the agent read or printed. The README says so beside the
  feature, and that is why it stays on this PC.
- **The lens cannot be turned into a writer by a request.** It has no write function to reach.

## 6. The phone

A new **Projects** tab on the phone page (`/phone`), read only, behind the phone's own sign-in as every phone
route is.

- `GET /phone/api/projects`: the same cards as section 3, both tiers. No Add as project and no Switch: the phone
  changes no settings and never restarts the PC's server.
- `GET /phone/api/project?id=`: level 2, trimmed for a 390 px screen.
- `GET /phone/api/steps?project=&session=&since=`: an agent's steps, PHONE FORM: the agent's words, and for each
  action a short label only (`Ran: git status`, `Read: server.mjs`), cut to 80 characters. Never the result text,
  never the raw line. The phone form is built on the server (`phone-projects.mjs`), so the result text is never
  sent to the phone at all.
- There is no phone route for a raw line.

This keeps the phone's standing rule (it shows written words, never results) and adds only action labels.

## 7. Errors

| What happens | What the user sees |
| --- | --- |
| A project's data folder is missing or unreadable | Its card: one plain line; the other cards carry on |
| A flow file is half written or invalid | Skipped this round; the card counts it under `problems` |
| A tick fails for one project | Its last good card, with `as of` and the time |
| The cost count has not finished | `counting` where the figure goes |
| A project is removed while its page is open | `This project is no longer in the list`, with a link to All projects |
| A flow or a session is not found | `Not found in this project`, with a link back to the project |
| A session closed | Its steps stay, marked `session ended` |
| A step's line can no longer be found in the file | `This step can no longer be read` under the step (the route answers 410) |
| `raw` is asked from the phone or another machine | Refused; the button is not drawn there |
| No worktree name is known (the watched project's folder is not a git repository, or git fails to list its worktrees) | `The steps cannot be read right now.` on every agent's page |

## 8. Load

- Summaries ride the existing 10 second tick; the page and the phone read the kept answer.
- `lastMove` is a stat per live session. No transcript is read for a card except the one scan that gives the
  latest step, which reads only the bytes added since the last scan (`scanTranscript`).
- A session file is scanned for the zoom path only while a page asks: a level 2 page (each agent's latest step), a
  level 3b page, **Show raw** on a step, or the phone's project and steps views. The scan is the ONE cached scan per
  session file that the cards, the Agents page and solo walkthroughs share, and it is kept until the server
  restarts or the file gets shorter, when a new scan replaces it (changed while planning Part 2: dropping it would
  re-read the whole file and restart the step numbers under an open page).
- Cost: at most one recount a minute per project, one project at a time.

## 9. Testing

- `project-summary`: every state, the order they are decided in, the card order, the figures at day boundaries
  (local day), solo counted apart, a project with a question and no session.
- `project-lens`: against scratch project folders under a temp `FACTORY_DATA_DIR`: the primary and a second
  project, a missing folder, an invalid flow file, a torn spend line, a wait under another project's folder, a
  session id from another project. And the source check that it holds no write.
- `lens-cost`: the cache lands under `lens-cache/` in the data root and never under a project's folder.
- `lens-routes`: GET and HEAD only; unknown project 404; bad flow and session ids; `raw` refused for a Host that
  is not this machine.
- The phone routes: need the sign-in; steps carry no result text; no raw route exists.
- UI: the pure parts of `public/all-projects.js` (card text, order, what changed between two answers) as unit
  tests; a browser check on a test server of its own (port 4319, scratch data, two made-up projects), never the
  running dashboard.
- The whole suite (`node --test test/*.test.mjs`) and `node tools/check.mjs` before each pull request.

## 10. The two parts

**Part 1: the all-projects view.** `project-lens.mjs` (all readers but `steps` and `rawLine`), `project-summary.mjs`,
`lens-cost.mjs`, `GET /api/all-projects`, the All projects page with both tiers, the rail and Project menu entries,
the phone's Projects tab with its cards, the README. Works on its own: cards for every project, Switch for the rest.

**Part 2: the zoom path.** The `steps` and `rawLine` readers, the line positions on feed events
(`transcripts.mjs`), the `/api/lens/<projectId>/` routes, levels 2 to 4, the phone's project and steps views, the
README.

## Out of scope

- Acting on a project that is not the watched one (full control of every project at once). The lens would remain
  its read side if that is built later.
- Watching more than one project (solo walkthroughs, the relay and self-repair stay with the watched project).
- Projects on another machine.
- Settings for the 30 minutes, the 200 steps or the 256 KB: constants until a need shows.

## Part 2 as built: what changed from this design

Decided while planning and building Part 2 (2026-12-23). Each is a deliberate difference from the text above.

1. **A step scan is not dropped after 2 minutes.** See section 8.
2. **Status codes.** A raw line that can no longer be read answers 410; a flow or a session that is not in the
   project answers 404 with `Not found in this project.`; a project that is not in the list answers 404 with
   `This project is no longer in the list.`
3. **A card's latest line reads like a step** (`Ran: git status`, `Read: server.mjs`), on the PC and on the phone,
   where Part 1 wrote the tool's name and its description.
4. **A session that has ended** is found by the project's folder match, the way the Agents page finds one, and
   never when its id is a live session of another project.
5. **The phone** asks for steps at its summary pace, shows them newest first, keeps the newest 200 and has no
   Load earlier. Its one-project view lists open flows only, with a count of those finished in the last 7 days; a
   flow has no page of its own there. That count is of the 50 flows the PC lists, open ones first, so with many
   open flows it can be lower than the real number.
6. **A flow's agent links to its steps** only when a live session of the project has exactly that name (letter
   case aside).
7. **The zoom pages are drawn inside the All projects section**: the rail stays on All projects, and the address
   is `#/projects/<id>[/flow/<flow id> | /agent/<session id>]`.
8. **The watched project has Open the full page instead of Switch to this project** on its zoom pages (section 4,
   level 2, said both).
9. **A raw line is asked for only when Show raw is pressed**, and it is dropped from the page again when its box
   is folded or the page is left: unfolding it asks the PC again.
10. **The steps need the watched project's worktree names.** They are read with the same scan as the Agents page,
    which takes the worktree names of the watched project's repository; with none (no git repository, or git
    failing), every agent's page says `The steps cannot be read right now.` (section 7).
11. **Level 2 shows each agent's latest ACTION**, not its latest step: that action's short label
    (`Ran: npm test`), as the cards show it, never the agent's words.
12. **Level 3b also shows your requests and the messages other agents sent it**, each as one step beside the
    agent's own words and actions (on the phone too, cut to 1,000 characters).
13. **No resolved path is checked to stay inside its folder** (section 5 said one would be). Instead every id is
    held to its pattern (project id, flow slug, safe session id) before it becomes part of a path, so no id can
    carry a separator or `..`.
14. **The step numbers carry an epoch.** A step is named by its number in the session's scan, and a server restart
    or a new scan of a file that got shorter numbers the steps anew (even higher than before); more changes since
    the cursor than one page holds would leave a gap. So the steps answer carries `epoch` (the server's boot id and
    the scan's id) and `reset` (more matched than one page). On a changed epoch, `reset` or a lower cursor, the PC
    page empties its list and every raw box and reads the newest page in the same round; the phone does the same
    (it reads the newest page once more on `reset` too: a reset answer is the newest 200 of the steps that
    CHANGED, which can hold an old step with a gap after it). Load earlier compares the epoch of its answer with
    the page's and drops an answer numbered by another scan, then reads again at once. `unread` is none of these:
    it keeps the steps. **Show raw** sends the epoch its steps were drawn under (`raw?session=&seq=&epoch=`), and a stale
    one answers 410 `This step can no longer be read.` before any line is read.
15. **An ended session keeps a name.** The registry forgets a session when it closes, so its page was called
    `Ended session`. The transcript scan now keeps the name Claude Code writes into the session file
    (`custom-title`, the one the user gave, else `ai-title`; one line, 80 characters), and the lens uses it for a
    session that has ended. A page, or the phone, that was open when the session ended keeps the name it showed.
16. **Every zoom read waits for the first look at the live sessions** (15 seconds at most). Until that look the
    server knows no session, and a read answered `No agent online.` for every project and `session ended` for a
    running one in the seconds after a start. The refusals (a wrong method, a raw line for another Host) do not
    wait.
