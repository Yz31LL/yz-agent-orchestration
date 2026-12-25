# The Inbox: one place for what waits for you and what happened

Date: 2026-12-25. Status: design approved in chat, section by section; nothing built yet. Eight details were
corrected against the code while Part 1 was planned (`docs/superpowers/plans/2026-12-25-inbox-part-1.md` lists
them); they are written in below.

This is piece 1 of three for a solo developer mastering the dashboard. Piece 2 (learning the dashboard: a skills
list that ticks itself and a practice project) and piece 3 (coaching your agent habits) each get their own design.

## The problem

What the dashboard wants to tell you is scattered over seven places, each with its own list, count and memory:

| Place | What it shows | Where it lives |
| --- | --- | --- |
| The bell (in the sidebar's bottom block) | The last 50 pop-ups, kept per browser (`alerts.history`) | `public/notify.js` |
| The header chip | "N waiting on you" | `public/human-review.js` |
| The Agents entry and More | A count of what keeps an agent waiting | `public/human-review.js`, `public/rail-more.js` |
| Home, top lines | What waits on you, suggestions, health | `public/human-review.js`, `public/insight-view.js` |
| Home, the Since block | What changed since you last looked, kept per browser (`home.since`) | `public/since.js` |
| Agents, above the diagram | The Alerts line, the lines under it, the Pull requests list | `public/predict-alerts.js`, `public/insight-pages.js`, `public/prlist.js` |
| Agents, under the diagram | The Human review box | `public/human-review.js` |

On top of that, pop-ups fire for eight kinds of event, most of them plain news (a flow finished, proof was added,
the chat replied). The pages are cluttered, the counts disagree, and "what did I miss" has a different answer in
each browser.

## The goal

1. **One inbox**: one list, built by the dashboard, of everything that waits for you and everything that
   happened. The same in every browser.
2. **Act where you read**: the quick things (answer, reply, retry, sign off, accept, dismiss, resume) are done on
   the row. Everything else has one **Open** button.
3. **One count**: a single number in the header, and it means only "an agent is held up by you right now".
4. **Clean pages**: the lines, boxes and counts listed above leave Home and Agents.
5. **Quiet pop-ups**: only what waits for you pops up. News never does.

## Decisions made with the user

| Question | Decision |
| --- | --- |
| What goes in | Everything scattered today: one inbox, and the pages are kept clean |
| Acting | Right there on the quick things; **Open** for the rest |
| Where it shows | A panel over any page, plus a **See all** page |
| What pops up | Only what waits for you |
| Where the news is kept | By the dashboard, the same everywhere (not per browser) |
| How it is built | One inbox list built by the dashboard (not each page keeping its list, not the browser merging them) |
| The phone | Keeps what it has; an inbox on the phone is a follow-up |
| How it is delivered | Two parts, two pull requests: Part 1 the inbox arrives, Part 2 the pages are cleaned |

## What the inbox holds

Two tabs: **Waiting for you** and **News**.

### Waiting for you

Two groups, in this order.

**Holding an agent up now.** An agent cannot go on until you act.

| Kind | What it is | On the row |
| --- | --- | --- |
| `session` | A session stopped for your reply or a permission | A reply box |
| `ask` | A question a flow asked | Its answer buttons, or a text box |
| `undelivered` | An answer of yours that did not reach its agent | **Retry** |
| `blocked` | A flow that is blocked | **Open** |
| `hand` | A task that is yours to do by hand | **Open** |

**When you have time.** Nothing is stopped; these want a decision some time.

| Kind | What it is | On the row |
| --- | --- | --- |
| `output` | A finished output waiting for your sign-off | **Completed** |
| `alert` | Taking long, a token spike, a long history, the daily limit | **Dismiss for today**; **Snooze a week** on a flow alert |
| `held` | A paused ticket refresh, or held deliveries | **Resume** / **Release** |
| `suggestion` | An open suggestion | **Accept** / **Reject** (**Accept as a note** on a rule, as today) |
| `pr` | An open pull request an agent opened | **Open** |

Folded at the bottom of this group, closed by default: **tickets marked as needing a person** (`ticket`), each
with **Open**.

Every row shows the same five things: its kind, a title, who it is from (the agent or the flow), how long it has
waited, and either its quick action or one **Open** button. A row's own reason (for example why a flow is
blocked) is one line under the title.

Order inside a group: by kind in the order of the tables above, then longest waiting first.

### News

What happened, newest first: a flow finished or changed status, an answer was delivered, proof was added, a
ticket moved, commits landed, an agent stopped, the chat replied. Each line opens the thing it is about.

A line is **new** until you press **Mark read**. The read mark is kept by the dashboard, so it is the same in
every browser. News covers the last 7 days and at most 50 lines.

### The one count

The number on the Inbox button is the size of **Holding an agent up now**, and nothing else.

"When you have time" and unread news show a small dot with no number. With nothing in the first group and
nothing new, the button shows neither.

## How it looks

### The header

One **Inbox** button, on every page and at every width, also at zero. It carries the one count, or the dot. It
takes the place of the "N waiting on you" chip in the header and of the bell in the sidebar's bottom block. In
Part 1 it sits beside the chip, and both old places stay.

### The panel

Pressing the button slides a panel in from the right, the way Ask does. Opening one closes the other.

```
Inbox                                            ×
[ Waiting for you · 3 ]  [ News • ]
-----------------------------------------------
HOLDING AN AGENT UP NOW
  Question   Retry a failed payment      Agent 2 · 12m
             Which gateway error codes count as retryable?
             [ Only 5xx ] [ 5xx and timeouts ] [ type an answer ]
  Session    Checkout tidy-up            Agent 4 · 3m
             Waiting for your reply  [ reply box ] [ Send ]
  Blocked    Order export                Agent 1 · 1h      [ Open ]
WHEN YOU HAVE TIME
  Output     Invoice PDF                 QA passed · 2h    [ Completed ]
  Alert      Taking long: Search index   40m    [ Dismiss for today ]
  ...
-----------------------------------------------
Pop-ups on this PC  [on]                 See all →
```

The panel shows at most 20 rows per group, then **See all N**. The switch for desktop notifications sits at the
foot of the panel from Part 2 on; in Part 1 it stays with the bell, where it lives today.

### The page

`#/inbox`: the same two tabs at full width, with filter chips by kind, every row (no cap), and the folded
tickets group. It is reached from **See all** and from its own address. The command palette's **Open inbox**
opens the panel. Old links to Human review landing on the page come in Part 2, with the cleaning.

### What leaves the pages

| Page | Leaves | Stays |
| --- | --- | --- |
| Home | The top lines; the Since block | Agents, Subagents, Messages |
| Agents | The Alerts line; the lines under it; the Pull requests list; the Human review box | Other orchestrations, the three brief cards, the diagram, the side panel |
| The sidebar | The counts on Agents and on More; the bell in its bottom block | Everything else |
| The header | The "N waiting on you" chip | The new Inbox button |

Three things deliberately stay where they are:

- **A flow still shows its own question** on the flow, with the same answer controls. The inbox is a second door
  to it, not a move.
- **The Suggestions page stays**; the inbox rows are its open ones.
- **The Human task box** on the Agents diagram keeps its counts; pressing it opens the inbox.

### Pop-ups

A pop-up fires for exactly four things, once per row: a new question, a session newly waiting, a flow that turns
blocked, an answer that was not delivered. Its button opens the inbox at that row. The daily reminders
(`public/reminders.js`) stay as they are.

News never pops up. Desktop notifications follow the same rule. The number in the browser tab title is the inbox
count.

## How it is built

### On the server

**`inbox.mjs`** (pure, no file or network access). One function builds the list from what it is given:

```js
inboxItems({ human, undelivered, outputs, alerts, health, suggestions, prs })
// → { now: Row[], later: Row[], tickets: Row[], counts: { now, later, tickets }, missing: string[] }
```

- `human` is what `humanItems` (`human.mjs`) returns today, taken as it is: its `ask`, `hand`, `blocked` and
  `session` rows go to `now`, its `ticket` rows to `tickets`.
- The other inputs are what their own routes already answer: outputs waiting (`GET /api/outputs`), open
  suggestions (`GET /api/insight/suggestions`), alerts (`GET /api/alerts`), and open pull requests
  (`GET /api/prs`). `health` is the watchdog's own view, taken whole: the list reads the paused ticket refreshes
  and the held deliveries out of it. `undelivered` is every question step of a flow whose answer has a delivery
  error (`deliveryError` on the step): the same steps the pulse counts today, as rows (`undeliveredOf(flows)`).
  No `now` is needed: a row carries the time it started waiting, and the page works out how long ago that is.
- An input that is `null` means that source could not be read: its kinds are left out and their names are
  listed in `missing`.

A row:

```js
{ key, kind, group, title, from, since, reason, flowId?, nodeId?, sessionId?, ticketId?, ask?, action, open }
// kind:   session | ask | undelivered | blocked | hand | output | alert | held | suggestion | pr | ticket
// group:  now | later | tickets
// action: reply | answer | retry | complete | dismiss | resume | release | decide | open
// open:   { to: 'flow' | 'hand' | 'session' | 'ticket' | 'page' | 'url' | 'ask', id?, node?, href? }
```

`open` says where the **Open** button goes. It is not an address, because the pages open a flow, a by-hand list
and a ticket with functions (`FlowsView.gotoFlow`, `FlowsView.gotoHand`, `FactoryView.gotoTicket`). A link out
(`to: 'url'`) is drawn only for an address that starts with `https://`.

**A thing is never two rows.** `human.mjs` already keeps one row per flow step. Across sources:

1. A flow with a row in `now` has no `alert` row about that same flow (the row already says it waits).
2. A flow whose output waits for sign-off has one `output` row; its open pull request is a link on that row,
   not a `pr` row of its own.
3. A ticket whose flow has any row in `now` or `later` is not repeated in `tickets`.
4. An answer that was not delivered replaces the `ask` row of the same question (the question is answered; the
   delivery is what waits).

**`inbox-news.mjs`** (pure). Builds the news from data the dashboard already has: the Since digest
(`sinceDigest`, `since.mjs`: flows finished or changed, answers delivered, tickets moved, commits), proof added
to flows (the times on their evidence), the chat agent's replies (the chat log), and agents that went idle (the
last status).

```js
inboxNews({ digest, flows, chat, agents, readAt, now })
// → { lines: NewsLine[], unread: number }   NewsLine: { key, kind, text, at, new, open }
```

Lines older than 7 days are dropped, the newest 50 are kept, and a line is `new` when `at` is later than
`readAt`. No new background job: it is computed when asked. The Since digest keeps 8 lines in all for Home,
filled by kind priority (not 8 of each kind); `sinceDigest` and `sinceRoute` gain a `max` so the news can ask
for 50. The digest reads git, so the route runs one news read at a time, starts one at most once every 60
seconds, and every request in that time shares it. The answer waits at most 3 seconds for it; when it is later,
the answer goes out with the last news that was read, and a later request carries the new one. The list of what
waits is built fresh on every request.

**The read mark.** One small file in the data folder, `inbox.json`, holding `{ readAt }`, read and written by
`inbox-store.mjs`. A fresh install starts at now, so nothing old is marked new. (Not to be confused with
`master-inbox.jsonl`, the coordinator agent's own notes from `insight-inbox.mjs`. That one is unchanged and
never shown here.)

**Routes** (`inbox-routes.mjs`, over a set of sources it is given; `inbox-wiring.mjs` binds the real ones once
for `server.mjs`, the way `insight-wiring.mjs` does, and `makeInsightServer` also returns `health()`, the
watchdog view):

| Route | What it does |
| --- | --- |
| `GET /api/inbox` | `{ at, now, later, tickets, news, counts: { now, later, tickets, unread }, missing, readAt }` in one answer. Read only, except that when there is no usable read mark (a fresh install, a broken file, a mark in the future) it sets the mark to now and writes `inbox.json` once. |
| `POST /api/inbox/read` | Sets the read mark to now and answers `{ ok: true, readAt }`. Only from the dashboard page (the same Origin rule as the other user-only writes). |

There is no inbox route for acting. **Every quick action calls the route it calls today:**

| Action | Route (unchanged) |
| --- | --- |
| Answer a question | `POST /api/flows/<id>/answer` |
| Reply to a session | `POST /api/sessions/<id>/reply` |
| Retry an undelivered answer | `POST /api/flows/<id>/deliver` |
| Sign off an output | `POST /api/flows/<id>/complete` |
| Accept or reject a suggestion | `POST /api/insight/suggestions/<id>` |
| Dismiss or snooze an alert | `POST /api/alerts/dismiss`, `POST /api/alerts/snooze` |
| Resume or release | `POST /api/heal/resume`, `POST /api/heal/release` |

So every existing check (who may send, the confirmation, the cost) stays in one place.

### In the browser

| File | Job |
| --- | --- |
| `public/inbox-view.js` | Pure drawing: a row per kind, the groups, the tabs, the news lines, the empty states. Everything that came from a file or an agent is escaped where it is drawn. |
| `public/inbox.js` | The panel: one request every 15 seconds and after every action, one request at a time (a poll and a refresh after an action never overlap), the count and the dot on the button, opening and closing, and the sending of each quick action to the route it already has. A question is drawn with `FlowBoard.askControls`, and the inbox posts its answer itself to the same answer route, so a failure can be shown on the row; a sign-off goes through `CompletedView`, which asks once. A row stays locked from the press until a read of the list that began after the send has succeeded (a failed read keeps it locked, and the row says Sent), so a second press cannot send it twice. |
| `public/inbox-page.js` | `#/inbox`: the tabs at full width, the filter chips, the folded tickets group. The page is opened from the header, so it has no sidebar entry (`HEAD_VIEWS` in `public/shell.js`, not `VIEWS`). |
| `public/inbox.css` | The panel, the rows, the button. |
| `public/notify.js` | Part 2. Slimmed: it reads the inbox answer and pops up the four kinds once per row key. The bell and its per-browser list go, and the desktop notification switch moves to the foot of the panel. |

The relative time on a row comes from `Shell.ago`, the helper the other pages use; no page defines its own.

### What is deleted (Part 2, in the same pull request as the cleaning)

- The Human review box and its count code in `public/human-review.js`; what is left of that file is only what
  the inbox still calls, and if nothing is left the file goes.
- Home's top lines and the Since block (`public/since.js`, the `home.since` and `alerts.history` browser keys).
- On Agents: the Alerts line, the lines under it, the Pull requests list.
- The count wiring on Agents and More (`RailMore.count` callers for these counts).
- Their styles and their tests.
- Any route or function that loses its last caller. The phone is unchanged, so check what the phone calls before
  removing a route.

The README, the user guide and the manual are updated, and the manual pictures that show the old lines (Home,
Agents, More, the narrow pair, the palette) are retaken with the made-up project.

### Scope

The watched project only. **All projects** keeps its own "waiting on you" per project, read-only as today.

## When things go wrong

| What happens | What you see |
| --- | --- |
| One source cannot be read (for example pull requests, because `gh` is signed out) | That kind is left out and one quiet line says which. The rest of the inbox still shows. |
| The whole request fails | The panel keeps the last list and says it could not refresh. The count keeps its last value. |
| An action fails | The row shows the dashboard's own sentence. Nothing is assumed to have worked. |
| The thing was handled elsewhere first (another browser, the phone, the flow's page) | The action says so and the row goes on the next refresh. Not for a question: its answer route accepts a second answer (it overwrites and queues again), so a question answered elsewhere first is not refused. Changing that route is out of scope for Part 1. |

## What stays as careful as today

- **Completed** still asks once before it archives.
- **Sending a pull request is never an inbox action.** It stays on the flow, behind the send PIN.
- **Answers and session replies** cost what they cost now, and the row says so. Reading the inbox costs nothing
  and runs no model.
- **A half-typed answer survives the refresh.** The 15-second redraw replaces the rows and carries over what was
  typed, the focus on a field and an open Completed question; it does not leave rows unreplaced.
- **The session reply route stays page-only**; the inbox adds no new way for an agent to answer for you.

## Limits

- The panel: 20 rows per group, then **See all N**. The page: everything.
- News: 7 days, 50 lines.
- "Popped up once" is remembered per browser, so two open browsers each show a new question once.
- The phone is unchanged.

## Keyboard and access

- Esc closes the panel and focus returns to the Inbox button.
- The tabs are real tabs (arrow keys move between them).
- The count is read out as "3 waiting for you".
- The command palette has **Open inbox**.
- The same look in the light and the dark theme, and at phone width the panel is the full width.

## Testing

Tests are written first and seen failing, as everywhere in this repo.

| Area | What is tested |
| --- | --- |
| The list (`inbox.mjs`) | Each kind lands in its group; the order; each of the four never-two-rows rules; the count is the first group only; a `null` source is named in `missing` and the rest still builds; empty inputs |
| The news (`inbox-news.mjs`) | The 7-day window; the cap of 50; the new mark against `readAt`; a fresh install marks nothing new |
| The store | The read mark is written and read; a missing or broken file starts at now |
| The routes | `GET /api/inbox` shape; one failing source still answers 200; `POST /api/inbox/read` moves the mark and is refused from outside the page |
| The drawing (`inbox-view.js`) | A row per kind with its action; text is escaped; the empty states; the 20-row cap and **See all N** |
| The panel (`inbox.js`) | Each quick action calls its existing route; a failing action shows the sentence; a redraw carries over typed text, the focus on a field and an open Completed question; the count and the dot |
| Pop-ups (`notify.js`) | The four kinds pop up once each per row key; news never pops up |
| The frame | One count in the header; the palette entry opens the panel; (Part 2) the old Human review links land on `#/inbox` |

Then a browser check on a test server of its own (port 4319, made-up data, no real model): wide and narrow,
light and dark, every quick action once, and the panel beside Ask.

## Built in two parts

**Part 1: the inbox arrives.** `inbox.mjs`, `inbox-news.mjs`, `inbox-store.mjs`, the two routes and their
wiring, the panel, the page, the Inbox button with the one count, the palette entry. **Nothing is removed**: the bell, the chip, the
lines and the boxes all stay, and pop-ups stay as they are, so the inbox can be used on real work beside the old
places before they go.

**Part 2: the pages are cleaned.** Everything under "What leaves the pages" and "What is deleted" goes; the bell
and the chip give way to the Inbox button alone; pop-ups are cut to the four kinds and read the inbox answer;
the desktop notification switch moves to the foot of the panel; the tab title follows the inbox count; old links land on `#/inbox`; the README, the user guide, the manual and
its pictures are updated.

One implementation plan per part. Part 2 is planned after Part 1 has been used.

## Not in this design

- An inbox on the phone.
- An inbox across all projects.
- Snoozing or muting a row from the inbox (alerts keep their own dismiss and snooze).
- Email or any message outside this PC.
- The learning page and the practice project (piece 2), and coaching (piece 3).
