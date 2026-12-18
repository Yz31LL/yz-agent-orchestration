# Solo walkthroughs: a live flow for work done without the orchestration

Date: 2026-12-18. Status: design approved in chat, not built.

## The problem

The dashboard follows work in two ways today:

- **The Flows page** lists flows that orchestration agents write themselves with the `flow` commands: a story, a
  picture, an output and the user's sign-off.
- **The Flow view** is drawn from transcripts, but only for the coordinator and the named coding agents
  (`config.codingAgents`).

A single session working alone (no coordinator, no producers, no QA) appears in neither. Most small tickets are
done that way, so most of a normal day leaves no flow behind.

## The goal

Every task a solo session works on gets a flow on the Flows page, marked **Solo**, with no action from the user
or the agent. The flow is a live walkthrough: the steps the session took, with the session's own short updates
as notes.

## Decisions made with the user

| Question | Decision |
| --- | --- |
| How does a walkthrough start? | Automatically, when a solo session begins working. |
| What does one walkthrough cover? | One ticket or task. |
| Where does it show? | In the Flows list, marked Solo, with a filter. |
| Where do the notes come from? | From what the agent already says between its actions. No model call. |
| How does it end? | By itself. The user signs nothing off. |
| How is it built? | The dashboard writes a real flow file for each solo task. |

## Terms

- **Solo session:** a live session in the watched project that is not the coordinator, not a named coding agent,
  and not one of the dashboard's own background runs.
- **Solo flow:** a flow file in `data/flows/` that carries a `solo` field. Only the dashboard writes it.
- **Watcher:** the server part that reads solo sessions and keeps their solo flows up to date.

## 1. What gets tracked

### Which sessions are solo

A session from `liveSessions()` is solo when all of these hold:

- its `cwd` matches `config.sessionCwdMatch` (already true of every session in that list);
- its name is not `config.coordinator` and not a key of `config.codingAgents`;
- it is not pinned (a pinned agent is an orchestration agent whose session is closed);
- it is not a background run the dashboard itself started (the Ask drawer chat, the stand-up writer, the
  generators, the answer relay).

**To verify in the plan, not assume:** how the dashboard's own `claude -p` runs appear in the session registry
(`claude-registry.mjs` reads an `entrypoint` field), and whether that field alone separates them from a session
the user opened.

### How a session's actions split into tasks

`flow.mjs` already decides which task an event belongs to: a worktree path in it (the ticket ids in that
branch), else a ticket id it names, else the task of the event before it. A prompt that names nothing takes the
task of what comes right after it. Solo flows use the same rule. The keying functions in `flow.mjs`
(`explicitKey`, `keyEvents`, `classify`) are not exported today; the plan moves them to a small shared module
that both `flow.mjs` and the watcher import, with no change in behaviour for the Flow view.

Three rules for solo work on top of that:

- **Work with no ticket and no worktree** becomes a task of its own, titled with the user's request, cut to one
  short line at a whole word. The existing keying already starts untitled work at each request that names
  nothing and is followed by nothing named, so work after a ticket is not filed under that ticket.
- **Follow-up requests continue it.** A further request that names nothing ("yes build it") continues the same
  untitled task, until the session works on a ticket or worktree in between. Untitled work after that is a new
  task.
- **Looking is not a task.** A task gets a flow only once the session did something on it: an edit, a test run,
  a commit, a merge or a push. A question, or a look around, leaves no flow.

### Flow ids and titles

| Task | Flow id | Title |
| --- | --- | --- |
| A ticket | `solo-<ticket in lower case>`, for example `solo-flin-289` | The ticket's title when a ticket source knows it, else the ticket id |
| A worktree whose branch names no ticket | `solo-wt-<worktree slug>` | The branch name |
| A request with neither | `solo-ask-<first 8 of the session id>-<the second it started, as 14 digits>` | The request, cut short |

A ticket flow and a worktree flow are shared across sessions: a new session that picks the task up again
continues the same flow. Untitled work belongs to the one session that did it.

A ticket can have both an orchestrated flow and a solo flow. They are two files and two cards.

## 2. The record, and how it stays apart

### The solo field

```json
{
  "id": "solo-flin-289",
  "title": "Retire the race search secrets",
  "agent": "Solo",
  "tickets": ["FLIN-289"],
  "status": "open",
  "nodes": [],
  "output": { "story": [] },
  "solo": {
    "task": "FLIN-289",
    "sessions": { "<session id>": { "readTo": "2026-12-18T07:19:30.000Z" } },
    "lastAt": "2026-12-18T07:19:30.000Z",
    "folded": 0,
    "seq": 14,
    "live": "working"
  }
}
```

- `agent` is the session's name when it has one that fits the store's agent label rule, else `Solo`.
- `solo.sessions[id].readTo` is the time of the last event from that session already turned into steps.
- `solo.lastAt` is the time of the newest step, for the finish rule.
- `solo.folded` is how many old steps were folded away (see section 3).
- `solo.seq` is the number of the newest step, so a step id is never used twice after a fold.
- `solo.live` is the session's state when the watcher last looked: `working`, `quiet`, `waiting` or `idle`,
  the same words as `public/pipeline-live.js`. It is `idle` once no live session is on the task.
- `validateFlow` checks the shape of `solo` when it is present.

### Keeping solo flows away from the orchestration

About 50 modules read the flow store through `listFlows` or `readFlow`: the Agents diagram, the Output box,
Human review, QA rework, routing, predictions, the stand-up, the quality critic, the phone view and more. Left
alone they would treat a solo flow as orchestration work. `pipeline.mjs stageOf` would even place a flow with an
unknown agent on the coordinator's box, and some of those modules call a model per flow.

**One rule in one place.** `listFlows` gets a `solo` option that works exactly like `archived`:

- left out (the default): solo flows are skipped;
- `solo: true`: only solo flows;
- `solo: 'any'`: both.

Only the Flows page route asks for them. No other caller changes, so no other caller can pick one up by
accident. `readFlow(id)` still reads a solo flow by id; a caller only has such an id if the Flows page gave it
one.

**A guard test** scans the source for every `listFlows(` call that passes `solo` and fails when one is outside
an allow list (the Flows route, the flow archive route, and the watcher). This keeps the rule true as the code
grows.

A few modules read every flow file directly (`listFlowIds` and `readFlow`) and so do not pass through that one
rule: the predictions, the relay sweep and the QA rework notice. Each skips a flow that has a `solo` field, and
the guard test also fails when a new file calls `listFlowIds` without being on its allow list.

### Who may write a solo flow

- **The watcher** writes steps, notes, status and the `solo` field.
- **The user**, through the page's existing routes, may archive, restore and delete one. Those fields are the
  user's, as they are on every flow, and the watcher never changes them.
- **Agents may not.** Every `flow` CLI command that writes refuses a flow that has a `solo` field, in one line,
  the same way it refuses a deleted flow today. `flow write` also refuses an incoming flow that carries a `solo`
  field, so an agent can neither forge a walkthrough nor hide an ordinary flow from the board by marking it
  solo.
- **Ids that start with `solo-` are the dashboard's.** An agent cannot create a flow under such an id, so a
  walkthrough never lands on top of an agent's flow. An ordinary flow that already has such an id keeps
  working, and the watcher must not overwrite it (Part 2).

### Orchestration rules and solo flows

- In `writeFlow`, a solo flow's status change is not recorded for Home's Since you were away card.
- The Senior hold on moving to `done` needs no change. It only holds a flow that has by-hand steps or a Senior
  record, and a solo flow has neither.

## 3. What a walkthrough holds

### Steps

The watcher sorts events with the classification the Flow view uses (`flow-keys.mjs classify`), so a run of one
kind of action is one step. Each becomes a node in the flow file:

| Flow view node | Stored as | Title |
| --- | --- | --- |
| brief (the user's request) | `note` | `You asked: <request, cut short>` |
| explore | `step` | `Explored` |
| edit | `step` | `Edited 6 files` |
| test | `check` | `Ran tests: passed`, or `failed` |
| commit, merge, push | `step`, with the commit as evidence | `Committed`, `Committed 3`, `Merged`, `Pushed`; `Committed and pushed` when one command did both; `Commit failed`, `Merge failed`, `Push failed` when git refused |
| spawn | `step` | `Spawned subagent` |

- The last node is `doing` while a live solo session is on the task. Every earlier one is `done`.
- A subagent's own actions are not broken out. Its parent's `Spawned subagent` step stands for them.
- A message to or from another agent is not a step.
- A step stores its title, its times and its note, and what it needs to count across passes: its kind, the
  paths of the files it edited (at most 200), the commit ids, the test verdict, and whether it failed or was
  pushed. It never stores command output or file contents.
- A git step that failed is not work: a session whose only action is a refused commit gets no flow.

### Notes and the story

- The agent's own text between its actions (feed events of kind `text`) rides along as the note of the step it
  followed, stored in the node's `why`, cut to one line.
- The newest eight notes are also written to `output.story`, each within the store's limits (140 characters,
  cut at a whole word), so the Output tab and the card's story line work with no change.
- A later version may let a session write deliberate notes that take priority. Not in this build.

### Adding, never rebuilding

The dashboard keeps only the newest 500 events of each transcript in memory (`FEED_MAX_EVENTS`). So the watcher
never rebuilds a flow from scratch:

1. For each solo session, take the events newer than the newest time that session was read to, on any flow.
   An event is read once: the keying can file an earlier event under another task when a later event names
   one, and a step must never be written into two flows.
2. Turn them into steps.
3. If the first new step is the same kind as the flow's last stored step and that step was `doing`, extend it
   (for example `Edited 6 files` becomes `Edited 9 files`). Otherwise append.
4. Move `readTo` forward.

A tool call is in a transcript before its result is. The watcher does not read past a call that is still
running: that call, and everything at or after its time, waits for a later pass. So a test step is written
once, with its verdict. A call with no result after 15 minutes is read as it stands, so a result that never
comes cannot stall a walkthrough. A test started in the background, whose result the agent reads from a log
later, is not covered by this: its step can read `Ran tests` with no verdict.

Stored steps stay after the session closes and its transcript is gone.

Two limits follow from reading once, as the work happens:

- Work that starts with a request naming nothing, and only later names its ticket, is in two flows: the
  untitled one it began in, and the ticket's from then on. Joining them is not in this build.
- When one pass sees untitled work and then a request that names a ticket (the first pass after the dashboard
  starts, which reads back up to 24 hours), the shared keying files that untitled work under the ticket. The
  fix is in the keying the Flow view shares, so it is not in this build either.

### Size

A flow keeps its newest 40 steps. When there are more, the oldest are removed and `solo.folded` goes up; the
page shows `Earlier: 25 steps` as the first line.

### Finishing and reopening

A solo flow moves to `done` when no session is working on the task (the one on it is idle, has moved to
another task, or has closed) and either holds:

- its branch has landed (the same git check the Flow view uses for its `land` node): done at once;
- 30 minutes have passed since `solo.lastAt`.

A session that is still on the task keeps its flow open however long it takes, landed or not. That includes a
session waiting on the user: the task is not finished, it is waiting on you.

If a session works on the task again, the flow goes back to `open` and the new steps are appended. A landed
branch does not close it again until that session stops.

The landed check is not asked of a flow that is already done, and a check that fails counts as not landed, so
one bad git call cannot stop a pass.

### First start

On the first pass after the feature ships, only tasks with an event in the last 24 hours get a flow. Older
history is not backfilled.

## 4. The watcher in the server

- One timer, every 20 seconds, whether or not a page is open. It skips a pass while the last one still runs.
- It reuses the cached transcript scans (`scanTranscript`), so it reads no file the status route does not
  already read.
- It writes a flow file only when the flow's content changed, so `updatedAt` moves only on real change.
- Each session is handled in its own try block. An error is logged once per session and the pass goes on.
- Before creating a flow it checks the trash (`trash.mjs`): a flow the user deleted is not recreated while it
  waits there.
- A flow the user archived stays archived. The watcher keeps adding steps and does not clear `archivedAt`.

The rules live in a pure module (`solo-flow.mjs`): sessions, events and stored flows in, flows to write out.
The timer, the file reads and the writes live in a thin wiring module (`solo-watch.mjs`), like the other
watchers in the repo.

## 5. The Flows page

### The filter

A switch at the top of the board: **All · Orchestrated · Solo**. It opens on All and is remembered in the
browser under a `flows.` key like the page's other choices. The page head's count follows the filter.

### The card

A solo flow has no route, so its card drops the route strip and the progress bar:

```
┌───────────────────────────────────────────────┐
│ Retire the race search secrets          [Solo]│  the title, the Solo mark
│ Full suite is green, checking the browser…     │  the newest note
│ ● Ran tests: passed · 2m                       │  the live dot and the latest step
│ Solo · 14 steps                                │  who, and how many steps
│                               Archive   Delete │
└───────────────────────────────────────────────┘
```

The dot is `solo.live` drawn with the colours of the Agents diagram's live states: green and breathing for
working, steady green for quiet, amber for waiting, none when idle or done.

### Where it sits

- `FlowBoard.groups` sorts flows by route today. A solo flow has none, so it is grouped by status: `open` and
  `blocked` are live, `done` is done, `dropped` is dropped.
- Solo flows get one column on the board, named Solo, after the agents' columns.

### An opened solo flow

| Tab | For a solo flow |
| --- | --- |
| **Live** (new, and the tab it opens on) | The walkthrough: a timeline of the steps, each with its note, the `doing` step last and breathing. New steps scroll into view unless the user has scrolled up. `Earlier: N steps` is the first line when steps were folded. |
| Output | The story from the notes. The pages from the next project (richer flow output) will go here. |
| Status, Process | As today. They read the same nodes. |
| Explain | Hidden. It explains a route through the agents and a QA result, and a solo flow has neither. |

The Live tab is a new small module and stylesheet. It is not shown for an orchestrated flow.

### A way in from the session

The solo session's card on Home gets a **Walkthrough** link to the flow for the task it is on now.

### How live it is

The watcher runs every 20 seconds and the page polls every 15, so a step can show up to about half a minute
after it happens. A step for a long call, such as a test run, shows when the call finishes.

## 6. Not in this build

- Asking the user a question from a solo flow, or answering a session from the page.
- A route, QA, Security or Senior for solo flows, and any sign-off.
- Token counts, time predictions, quality scores or retrospectives for solo flows.
- Sessions in projects other than the watched one.
- Deliberate notes written by the session.
- Pages, decks and other rich output inside a flow. That is the next project and gets its own design.

## 7. Tests

All with `node --test`, written before the code they cover.

- **The rules (`solo-flow.mjs`):** which sessions are solo; how tasks split, including a request with no ticket
  and its follow-ups; no flow for looking alone; flow ids; steps added only past `readTo`; a call still running not read past, and read after 15 minutes; a `doing` step extended, not
  duplicated; the 40 step fold; the finish rule at 29 and 30 minutes, on a landed branch, and reopening; notes
  into the story, cut at a whole word; the 24 hour first start.
- **The store:** `listFlows` skips solo flows by default, lists only them with `solo: true` and both with
  `'any'`; `validateFlow` accepts a good `solo` field and names a bad one; the CLI refuses a solo flow; the
  Since note is skipped; an archived solo flow stays archived; a deleted one is not
  recreated.
- **The guard:** no `listFlows` caller outside the allow list passes `solo`.
- **The Flow view:** its existing tests still pass after the keying functions move.
- **The page:** the filter and its remembered choice; the solo card; grouping by status; the Live tab; Explain
  hidden.
- **A real run:** a solo session in the watched project, watched in the browser in light and dark until its
  walkthrough appears, gains a step, and finishes.

`node tools/check.mjs` must pass, with each new source file added to `checkList` in `package.json`.

## 8. Build order

1. The store rule: the `solo` option on `listFlows`, the `solo` field in `validateFlow`, the CLI refusal, the
   skipped Since note, and the guard test.
2. The keying functions moved out of `flow.mjs` into a shared module.
3. The watcher's rules (`solo-flow.mjs`), pure, with no wiring.
4. The watcher switched on in the server (`solo-watch.mjs`).
5. The Flows page: the filter, the card, the Live tab, the Home link.

Slices 1 to 3 change nothing the user can see and can merge on their own. After slice 4 solo flows exist on
disk but nothing shows them, so slices 4 and 5 ship together.
