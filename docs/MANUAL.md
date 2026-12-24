# Manual

A reference for everything Yz Agent Orchestration does, organised so you can look one thing up. It describes the
dashboard as of 2026-12-24.

The pictures show a made-up project, "Acme shop", with five agents and tickets `ABC-100` to `ABC-112`. Yours
will show your own names. They are in the light theme at 1366 px wide, with the sidebar pinned open.

There are three documents, each for a different moment:

| Document | Use it when |
| --- | --- |
| [User guide](USER_GUIDE.md) | You are new, or you want to learn a feature from start to finish. |
| **This manual** | You know roughly what you want and need the place, the button, the meaning of a label, or the setting. |
| [README](../README.md) | You need the last detail: every route, every file, every command with all its options. |

## Contents

1. [At a glance](#1-at-a-glance)
2. [Start, stop and update](#2-start-stop-and-update)
3. [The frame around every page](#3-the-frame-around-every-page)
4. [Keyboard](#4-keyboard)
5. [Words, dots and colours](#5-words-dots-and-colours)
6. [The pages, one by one](#6-the-pages-one-by-one)
7. [The phone](#7-the-phone)
8. [The agents' side: flows, the pipeline and hooks](#8-the-agents-side-flows-the-pipeline-and-hooks)
9. [Settings reference (config.json)](#9-settings-reference-configjson)
10. [What costs money](#10-what-costs-money)
11. [Where things are kept](#11-where-things-are-kept)
12. [Safety rules](#12-safety-rules)
13. [Limits worth knowing](#13-limits-worth-knowing)
14. [When something looks wrong](#14-when-something-looks-wrong)

## 1. At a glance

The dashboard is a local web page about the Claude Code sessions that work in one git repo on your PC. It reads
git and Claude Code's own session files. It shows who is doing what, what waits on you, how far each piece of work
got, and what it cost. It never changes your repo, with one exception you turn on yourself: **Send**, which pushes
a branch and opens a pull request when you click it and type your PIN.

The dashboard **watches** one project at a time (the one in the Project menu). It can **look at** every other
project without switching.

### Every page

| Page | Where | Address | What it is for |
| --- | --- | --- | --- |
| Home | sidebar | `#/home` | What changed since you last looked, what needs you, a card per agent. |
| All projects | sidebar | `#/projects` | Every project on this PC at once, and a read-only look inside any of them. |
| Flows | sidebar | `#/` or `#/flows` | Every request as a flow: its story, picture, test steps, questions and proof. The page the dashboard opens on. |
| Tickets | sidebar | `#/tickets` | Your tracker's tickets, which agent took each how far, and every worktree. |
| Agents | sidebar | `#/agents` | The pipeline as a diagram, Human review, alerts, open pull requests, each agent's settings. |
| QA | sidebar | `#/qa` | Every ticket QA passed, with its report, screenshots and steps to test it yourself. |
| Subagents | More › Agents | `#/subagents` | Every subagent the sessions started, live or ended. |
| Orchestration bank | More › Agents | `#/bank` | Saved orchestration styles you can put on any project. |
| Routing | More › Agents | `#/routing` | Rules that suggest which agent and model should do a task; ticket sorting. |
| Health | More › Agents | `#/health` | The dashboard checking itself, and the few repairs it makes. |
| Lessons | More › Quality | `#/lessons` | One-sentence lessons learned from failures, which agents read before they start. |
| Learn | More › Quality | `#/learn` | Retrospectives, proposed rule changes, and a verdict on every rule change. |
| Evaluation | More › Quality | `#/evaluation` | The pipeline score, Pipeline time and Pipeline tokens in full. |
| Suggestions | More › Quality | `#/suggestions` | Improvements the coordinator proposes, for you to accept or reject. |
| Generators | More › Tools and history | `#/generators` | The Prompt generator and the Standup creator. |
| Timeline | More › Tools and history | `#/timeline` | What each agent did on each task, as a zoomable flowchart. |
| Flow archive | More › Tools and history | `#/archive` | Archived, deleted and completed flows. |
| Glossary | More › Tools and history | `#/glossary` | Every word the dashboard can explain. |
| Settings | sidebar, at the foot | `#/settings` | Theme, Send and its PIN, phone access, and your setup (read only). |
| One agent, live | click an agent or subagent | `#/agent/<id>` | One agent's activity as it happens, and its uncommitted changes. |
| The phone view | your phone's browser | `http://<address>:4318/phone` | What needs you, the pipeline, every project, and a chat with the coordinator. |

Old addresses still work: `#/factory` opens Tickets with the Ask drawer, `#/flow` opens the Timeline, and
`#/brainstorming` and `#/script` open Generators.

### I want to…

| I want to | Go to |
| --- | --- |
| See what needs me right now | Home, or **Human review** on the Agents page. The page header says `N waiting on you` on every page. |
| Answer an agent's question | Human review (Agents page), or the flow's Output or Status tab. |
| Reply to a session that stopped to ask me something | Its row in Human review, or its live view. |
| Read what an agent built, in ten seconds | Flows › open the flow › **Output**. |
| Test a change by hand | Flows › the flow › Output › **How to test**, or the QA page. |
| Send finished work as a pull request | Flows › the flow › Output › the **Send** bar (needs Send on and your PIN). |
| Sign off a finished output | **Completed** at the end of the flow's Output, or **Outputs** in the Agents page's side panel. |
| Watch one agent work | Click its card on Home, or its box on Agents then **Watch live**. |
| See every project at once | All projects. |
| Look inside another project without switching | All projects › click the project's name. |
| Switch the dashboard to another project | The Project menu at the top of the sidebar, or **Switch to this project** on a card. |
| Give an agent standing rules | Agents › click the agent › **Specification and rules**. |
| Pass a ticket to an agent | Tickets › open the ticket row › pass a task. |
| Write my stand-up | Generators › **Standup creator**. |
| Turn a rough idea into a prompt | Generators › **Prompt generator**. |
| See what the dashboard itself spent today | **Spend today** at the foot of the sidebar. |
| See what the agents spent | Evaluation › **Pipeline tokens**. |
| Find a flow I archived or deleted | Flow archive. |
| Change the theme | Settings › Appearance, or Ctrl+K and type `theme`. |
| Use it from my phone | [The phone](#7-the-phone). |

## 2. Start, stop and update

### What you need

- Node 20 or newer. There is nothing to install: the dashboard has no npm dependencies.
- git, and the repo your Claude Code sessions work in.
- Claude Code, installed and signed in.
- Optional: the GitHub CLI (`gh`) for Send and pull request states, a Switchboard MCP server for ticket
  collections, the Playwright MCP server for the chat agent's browser, Tailscale for the phone.

### First run

```
git clone https://github.com/Yz31LL/yz-agent-orchestration.git
cd yz-agent-orchestration
cp config.example.json config.json   # then set "repo" and your session names
npm start
```

Open http://127.0.0.1:4317.

### Day to day

| To | Do this |
| --- | --- |
| Start it once | `npm start` in the dashboard folder. |
| Keep it running (Windows) | Run `tools\keep-alive.cmd` instead. It starts the server again 5 seconds after it stops for any reason. |
| Start it at login | Press Win+R, open `shell:startup`, and put a shortcut to `tools\keep-alive.cmd` there. |
| Stop it | Close the keep-alive window, or stop `npm start` with Ctrl+C. |
| Restart it | Under keep-alive: stop the server process; the loop starts it again in about 5 seconds. Otherwise stop it and run `npm start`. |
| Update it | `git pull` in the dashboard folder, then restart. Page files (`public/`) are served fresh; server changes need the restart. |
| Read its log | `%LOCALAPPDATA%\yz-agent-orchestration\server.log` (under keep-alive). |
| Run the tests | `npm run check && npm test`. They read `config.json`, so copy the example first. |

Run only one copy. A second copy on the same port waits, stops and retries, and fills the log.

### Ports

| Port | What listens | Who can reach it |
| --- | --- | --- |
| 4317 (`port`) | The dashboard | This PC only (`127.0.0.1`). |
| 4318 (`remote.port`) | The phone view, only while phone access is on | One private or Tailscale address of this PC. |

## 3. The frame around every page

### The sidebar

The README calls it the rail. It is 56 px wide and shows icons; hover it, or Tab into it, and it opens with
labels. The pin at the top keeps it open.

| From the top | What it is |
| --- | --- |
| Brand mark | Opens Home. |
| Project menu | The project the dashboard watches. Choose another to switch; **All projects**, **Add a project…** and **Rename or remove…** are here too. |
| Home, All projects, Flows, Tickets, Agents, QA | The six pages used every day. Agents carries the count of things waiting on you. |
| **More** | Opens a panel beside the sidebar with the other twelve pages in three groups (Agents, Quality, Tools and history). It is lit while you are on one of its pages, and it carries the count of open suggestions. Escape, Close or a click outside closes it. |
| **Ask** | Opens the chat drawer. Its dot is green while the chat agent works and amber while it waits on you. |
| **Alerts** (the bell) | The last 50 alerts this browser showed, and the desktop notifications switch. |
| **Spend today** | What the dashboard's own paid turns cost today. Hidden while it is zero. Click it for the total by kind and the last 20 turns. |
| **Phone on** | Shown only while phone access is on. |
| **Settings** | The Settings page. |

![The More panel open beside the sidebar: Subagents, Orchestration bank, Routing and Health under Agents; Lessons, Learn, Evaluation and Suggestions under Quality; Generators, Timeline, Flow archive and Glossary under Tools and history](manual/more.png)

Under 720 px wide the sidebar becomes a bar along the bottom: Home, Flows, Tickets, Agents, **More** and Ask.
There More is a sheet with every other page, then Alerts, Spend today, Phone on and Settings.

![Home in a narrow window: the lines that need you, the agent cards in one column, and the bar along the bottom in place of the sidebar](manual/narrow-home.png) ![More in a narrow window: a sheet over the page that lists every other page in its groups](manual/narrow-more.png)

### The page header

One row: the page name, a count when the page counts something (`Flows · 2`), one status chip on the right
(`fetched 3m`), and at most two actions. **Refresh** rebuilds the page at once; pages also refresh by themselves.
While anything waits on you, a dot and `N waiting on you` shows on every page and opens Human review.

### The Ask drawer

A chat with a real Claude Code session, called Independent by default. It can read the code, read your tracker,
message other agents, write flows and drive a browser. It has no edit or commit tool.

| Control | What it does |
| --- | --- |
| **New chat** | Starts a light chat: a fresh session with a short brief. The first message costs about $0.45. |
| **Start from my session (costs more)** | Starts the next chat with the whole context of the session named in `factory.chat.forkFrom`. The first message costs about $7. |
| **Open flow** (under a reply) | Opens the flow that reply wrote. |

Every turn shows its tool calls and its cost.

### Alerts and reminders

You get a toast for each new question (**Answer** opens the flow at that step), for a flow that turns blocked or
done, when an agent stops working, when the chat answers while the drawer is closed, and with **Retry** when an
answer could not be delivered. Desktop notifications are a switch at the foot of the alerts panel.

Reminders fire once a day at the times in `reminders` in `config.json`, as a sticky toast.

### Help that is always there

| Thing | How |
| --- | --- |
| A small `?` on a card | Click it for what the number counts, the legend, or how an empty list fills up. |
| A word with a dotted underline or a tinted background | Hover it for its meaning. The card offers **Ask the agent** and **Edit**. |
| Any text | Select 2 to 500 characters and press **Explain**. A word the glossary knows is free; anything else is about a cent. |
| The command palette | Ctrl+K: jump to any page, flow, ticket or agent, or run an action. |

![The command palette open over Home: a search box, then every page in its group with its address, and the keys to choose, open and close at the foot](manual/palette.png)

## 4. Keyboard

| Keys | Where | What they do |
| --- | --- | --- |
| Ctrl+K (Cmd+K on a Mac) | anywhere | Opens the command palette. Up and Down choose, Enter opens, Escape closes. |
| Tab | top of a page | Opens the sidebar and walks it. |
| Escape | anywhere | Closes the top-most thing: the palette, a popover, the alerts panel, then the Ask drawer. |
| Enter or Space | a focused card, `?` or word | Opens it. |
| Left, Right | an opened flow | Move between its tabs. |
| Left, Right | Explain slides | Step through the slides. |
| Left, Right, Home, End | Compare slider | Slide between before and after. |
| Enter | the reply box of a waiting session | Sends. Shift+Enter adds a line. |
| Enter | **Add a rule** | Adds the rule. |
| Escape | Agents page | Cancels the rules editor first, then clears the selected flow. |
| Ctrl+Enter (Cmd+Enter) | Generators | Generate. |
| `/` | Glossary | Jumps to the search box. |
| `+`, `−`, `0` | Timeline and flow charts | Zoom in, zoom out, back to 100%. |
| F | Timeline | Fit the whole window to the width. |
| Ctrl + scroll, or pinch | Timeline | Zoom around the pointer. Drag the background to pan. |

## 5. Words, dots and colours

A state is always a dot and one word. Time is short and relative: `now`, `3m`, `2h`, `5d`.

### An agent

| Word | Meaning |
| --- | --- |
| **Working** | It is busy, or its session file changed in the last minute. Accent blue while it runs tests. |
| **Waiting** | It stopped for you: a permission prompt (**Needs your OK**) or a question (**Asked you**). Amber. |
| **Idle** | Not doing anything right now. |
| **Blocked** | The work cannot go on until something outside it changes: a missing access, a broken build, a decision. |
| **Done** | Finished. For a step, whether that is proven is a separate question (see Proof of a done step). |

On the Agents diagram an agent's box adds two more: **Quiet** (working, but nothing written for 5 minutes; a long
test run looks like this) and a grey dot (a ticket stands on the box and the agent has not started).

### A flow card

| Chip | Meaning |
| --- | --- |
| **waiting on you** | It has an open question for you. |
| **blocked** | The agent, or a gate, stopped it. |
| **yours by hand** | It has by-hand steps that are not ticked yet. |
| **ready to send** | A pull request is recorded and every check is clear. |
| **PR open** / **merged** | Its pull request's state. |
| **done** | It reached the Output. |
| `route not set` | An older flow whose route is only guessed. |
| **Solo** | A walkthrough the dashboard wrote for a session working alone. |
| Medium or High risk | Plain rules found something risky in it (sign-in, payments, secrets, infrastructure, the database, deleting data, public pages). |
| Amber dot, **Mark it completed** | It is finished and waits for your sign-off. |

### A step on a route

The accent colour is the step the flow is on. A filled neutral step is done, an outlined one is still ahead, a
faint one was skipped. Green and red are used only on the QA step, for passed and failed. `Agent 3 ×2` means the
flow went back to that agent once.

### Proof of a done step

| Word | Meaning |
| --- | --- |
| **unproven** | No evidence attached. |
| **claimed** | Evidence attached, not ticked by you. |
| **verified** | You ticked it. Only you can. |
| **pending** | It comes after an open question, or after a No. |

### Your answer to a question

| Word | Meaning |
| --- | --- |
| **sending…** | On its way to the agent. |
| **sent** | Delivered. |
| **not sent yet · retry** | Still unsent after two minutes. |
| **not delivered · retry** | The agent is not running, or its name did not match a live session. |
| **answered in chat** | You answered in the agent's own chat, and it recorded that. |

### QA on a flow

**waiting for QA**, **QA testing**, **QA passed** (green), **QA failed** (red). `Sent back to Agent 3 · sent`
means the failure reached its producer. A flow QA stopped is **blocked**: nothing was sent, and you decide.

### A project card (All projects)

| Word | Meaning |
| --- | --- |
| **Waiting on you** | A session stopped for you, or a flow has an open question. |
| **Stuck** | A flow is blocked, or flows are open and no agent has moved for 30 minutes. |
| **Working** | At least one agent is busy. |
| **Idle** | Agents are online and nothing is busy. |
| **Offline** | No session is open. |

### A subagent

**Working** (written to in the last 15 minutes), **Stuck** (not finished, silent for 15 minutes or more), **Done**
(it handed back a final report), **Stopped** (it ended with no report and no error, so it may need resuming),
**Failed** (its last reply was an API error).

### A ticket

Levels: **yes** (every branch for the ticket is merged there), **partly** (some commits are there, more work is
not), **no** (nothing there names the ticket). Code review marks: **Code reviewed**, **Needs review**, **No code
yet**, **Not from codebase**.

### A health check

**OK**, **Degraded** (something is off but work goes on), **Failing** (something is broken, or costing money for
nothing).

### Where an explanation came from

`built-in`, `learned` (the dashboard looked it up), `from the agent`, `yours` (your wording, which always wins).

## 6. The pages, one by one

### Home

**Where:** sidebar, first link; the brand mark too. **For:** a quick look at what changed and what needs you.

![Home: three lines at the top for things that need you, outputs waiting for sign-off and suggestions; then a card per agent with its state and last action; then the latest messages](manual/home.png)

| Block | What it shows |
| --- | --- |
| **Since** | What happened since you last pressed **Mark read**: flows that changed status, answers delivered, tickets that moved, commits per agent. At most eight lines. |
| The top lines | How many things need you (**Open Human review**), outputs waiting for sign-off (**Show them**), alerts, open suggestions, open pull requests. |
| **Agents** | A compact card per agent: state, last action, up to four tickets. Click one to watch it live. |
| **Subagents** | Only when a subagent ran today: the ones still running, then the latest four finished. |
| **Messages** | Who is talking to whom. |

A session working alone shows a **Walkthrough** link under its card. Home warns when the ticket list is more than
6 hours old.

### All projects

**Where:** sidebar, after Home; also at the top of the Project menu. **For:** every project on this PC at once.
Looking never changes a project.

![All projects: a strip with 1 waiting on you, 3 agents working and the cost today, then a card for the watched project and a card for a project that is not watched, with Switch to this project](manual/all-projects.png)

| Part | What it shows |
| --- | --- |
| The strip | Things waiting on you, agents working and the cost today, summed over your projects. |
| A full card per added project | One state in words, the agents online and working, the latest action, **Done** (flows finished, pull requests opened, flows open) and **Cost (estimate)**. Ordered by how much it needs you. |
| **Also running on this machine** | A small card per folder with a live Claude session that is not a project yet, with **Add as project**. |

| Control | What it does |
| --- | --- |
| The project's name | Looks inside it on this page: its agents and flows. Nothing is switched. |
| A flow, inside | Its steps, questions and what it recorded, read only. |
| An agent, inside | Its steps, oldest first, 200 at a time with **Load earlier**. New steps arrive every 5 seconds. |
| **Show raw** on a step | The exact line of the session file. Read only when you press it, and dropped when you fold it. |
| **Switch to this project** | The real switch: the dashboard restarts on that project. |
| **Open** (watched project) | Its Agents page. |

**Good to know.** These pages never write: there is no answer box, tick or archive. To act, switch. A project that
is `not watched` shows only what its agents recorded themselves, so a quiet card is not proof nothing happened. A
raw line can hold a secret an agent printed.

### Flows

**Where:** sidebar; the page the dashboard opens on. **For:** what agents do, told as flows.

**The board.** A card per flow still on its way, grouped by agent. A card has the title, one line of story, one
state chip, the route as a strip, the agent and a progress bar. Finished flows collapse into a **Done** row;
dropped ones are behind **Show dropped**. The switch at the top picks **All**, **Orchestrated** or **Solo**. Every
card has **Archive** and **Delete**.

![The Flows board: the All, Orchestrated and Solo switch, then cards grouped by agent, each with a title, a state chip such as blocked, waiting on you or High risk, the route as a strip and a progress bar](manual/flows.png)

**An opened flow** has tabs beside its title, in this order (a solo walkthrough has Live, Output, Status and
Process):

| Tab | What it holds |
| --- | --- |
| **Output** | The **Story** (who did what and why), **Before → Now**, one **Picture**, **How to test** with your **I saw this** ticks, **Details** (the summary, commits and diffs), then the **Send** bar and **Completed**. It also carries a **Cost** block and, under the Story, the retrospective. |
| **Explain** | The flow as slides: what and why, before and after, how it works, its path through the agents, the QA result. |
| **Page** | One page the agent wrote about its work, when you asked for one. |
| **Status** | **Built**, **Left**, **Decisions** (answer here), **Notes**, and **Proof** (every screenshot). |
| **Process** | The full chart of steps. Click a step for its evidence and the verify tick. |
| **Live** | Solo walkthroughs only, first in the row: the steps as they happen, newest last. |

![An opened flow on its Output tab: the title, the route from Request to Output, the Story with a why under each line, the retrospective, Before and Now, the picture as two diagrams, three How to test cards with I saw this, Details, Cost, the Send bar and the Completed sign-off](manual/flow-output.png)

| Control | Where | What it does |
| --- | --- | --- |
| Yes / No, or a text answer | a question, anywhere it shows | Answers it. The answer is pushed to the agent (about $0.30). |
| **I saw this** | a test step | Your own checklist, kept in this browser only. |
| The verify tick | a step's drawer in Process | Marks the step **verified**. |
| **Compare** | Picture, when there is a before and an after | Lays one over the other with a slider. |
| **Screens / How it works** | Picture | Switches between screenshots and the diagram. |
| **Request visuals** | Picture, when it has neither | Asks the agent for a screenshot or a diagram. |
| **Request test steps** / **Ask again** | How to test | Asks the agent to record test steps with screenshots (about $0.30). |
| **Request a page** / **Ask for a new one** | Page tab | Asks the agent for one self-contained page (about $0.30 to ask). |
| **Present** | Page tab | Shows the page full screen. Esc leaves. |
| **Second opinion** | a flow with a plan | One short model run lists up to 5 concerns about the plan. It never blocks. |
| **Write the retrospective** | Output, under the Story | Three lines: what went right, what went wrong, what to do differently (about 1 cent). |
| **Send to dev** | the Send bar | Opens a review in place; type your send PIN, then **Open pull request**. It never merges. |
| **Completed** | end of Output | Your sign-off. It asks once, then archives the flow. |
| Status and **Drop** | the `⋯` menu | Set the flow's status by hand, or drop it. |
| **Archive**, **Delete** | a card, or the `⋯` menu | Put the flow away. Both wait in the Flow archive. |
| By-hand step ticks | a flow with by-hand steps | Tick each step you did. Once all are ticked you mark the flow done; with Senior on, it then waits for Senior's review. |

**The Send bar** says **ready** only when every check passes: the branch exists and is ahead of its base, it merges
cleanly, no text credits an AI tool, `gh` is signed in, no pull request is already open for it, and QA (and
Security, when you have it) passed the very commit being sent. Anything else is a **blocker** listed on its own
line. Being behind the base, CI never having run, and more than 50 commits are warnings only.

**Solo walkthroughs.** A session that works alone writes no flow, so the dashboard writes one for it from what the
session does and says. No model is called. It is done when no session works on the task and its last commit
landed, or 30 minutes passed with nothing new. You can archive or delete one; nothing else changes it.

**Good to know.** A step can show up to about half a minute after it happens. A page an agent wrote runs in a
locked frame: never type a PIN, a password or a token into one.

### Tickets

**Where:** sidebar. **For:** a ticket collection from your tracker, and who took each ticket how far.

![Tickets: the Orchestration grid with a column per agent, its state and last action, and a row for each of Local, Dev, Stage and Prod holding ticket numbers; the Tickets table and Worktrees are folded under it](manual/tickets.png)

| Block | What it shows |
| --- | --- |
| **Orchestration** | A grid: agents across, levels down (Local, Dev, Stage, Prod). Each cell holds the tickets that agent built which got that far and no further. |
| **Tickets** | The ticket table in board order (Current Sprint, Backlog, Icebox) with state, owner, code review mark, sort (code, no code, needs a person), an estimate for open tickets, and likely duplicates. |
| **Worktrees** | Every worktree: branch, agent, uncommitted files, how far it is from its remote and from dev. |

| Control | What it does |
| --- | --- |
| **Refresh** | Reads the tickets from their source now. One paid turn per collection. |
| The collection picker | Switches collection, when there are several. |
| Filters and stat chips | Filter the table. The **Sort** chips filter by code, no code or needs a person. |
| Hover a ticket | Its review, plan, the commit at each level and its open flows. |
| A column head | The agent's state and last action; opens its progress report and its live view. |
| Review the code | The chat agent reviews the ticket and records the mark. |
| Explain the ticket | The chat agent explains it. |
| Pass a task | Hands the ticket to a live agent, with a suggestion of who and on which model. |
| Select several rows | Do any of the three in bulk. |
| **Not a duplicate** | Clears a `Looks like …` hint, and is remembered. |

**Costs:** each per-ticket action is a chat turn; each Refresh is one turn.

### Agents

**Where:** sidebar. **For:** the whole orchestration on one page.

The diagram is in the middle. Everything down to the brief cards sits above it, and Human review sits under it.

![The Agents page: the suggestions line, three brief cards for F1 score, time per job and tokens, then the diagram from Request through the Coordinator, three agents, QA and Push to Output, with Human task above QA, and under it Human review with one open question and its answer buttons](manual/agents.png)

| Block | What it shows |
| --- | --- |
| Other orchestrations | A card per orchestration found on this PC: online or offline, the IDE, the Claude account, its agents. Hover a name for Session (5 hour) and Weekly use. **Add as project** adds one. |
| The Alerts line | **Taking long**, **Token spike**, **Long history** and **Daily limit** alerts, folded. **Dismiss for today**, **Dismiss all for today**, snooze for a week, **Copy handover request**. |
| The lines under it | Outputs waiting for sign-off, open suggestions, a paused ticket refresh with **Resume**. |
| **Pull requests** | Every open pull request an agent opened for a flow. The newest is clear; older ones fade. Each title is a link, with **Open the flow**. |
| Three brief cards | The F1 score, time per job and tokens of the last 30 days. Each links to Evaluation. |
| The diagram | Request, the coordinator, the planner (if any), each producer, QA, Security (if any), Push, Output, plus **Human task**, Senior (if any) and the chat agent. Chips on a box are the flows standing there. |
| **Human review** | Everything that cannot go on without you: questions, by-hand work, blocked flows, waiting sessions, marked tickets. |
| The side panel (the slim tab on the right) | **Tickets** (every flow with its type and step), **Outputs** (finished flows, with the Completed tick and **Mark all completed**), **Log** (what happened, newest first). |

| Control | What it does |
| --- | --- |
| Click a chip | Opens that flow's Explain tab. |
| Click an agent box | Opens its window: its card, **Model** and effort, **Subagents**, **Specification and rules**, **Files and context**, **Changes**. |
| **Watch live** | That agent's live view. |
| **Edit** (beside **Specification and rules** in the window) | Edits the specification (2,000 characters) and rules (30 rules of up to 300 characters). |
| Select a row in the side panel | Lights that flow's route on the diagram. Select it again, or Escape, to clear. |
| The Human review chips | Filter by kind (questions, by hand, blocked, sessions, tickets). |
| A reply box on a Session row | Sends your text to that session as one message (a short paid turn). |
| **Ask for steps** on a ticket row | Asks an agent to record the by-hand steps for that ticket. |
| The Log chips | All, Delivered, Caught, Missed, Slipped through, Rules, and more by kind. |

![The window of one agent, opened from its box: its card with state, last action and ticket, then Model with the Claude model and Effort lists, Subagents, and Specification and rules with the Edit button](manual/agent-window.png)

**Good to know.** The model and effort you pick are told to the agent; the dashboard cannot switch an editor
session, so you switch it there. The planner, Security and Senior always run on Opus at high effort. A red dot and
`Pushed N times outside QA today` marks an agent that pushed by itself. A permission prompt has no reply box:
answer it in VS Code.

### One agent, live

**Where:** click an agent card on Home, **Watch live** on Agents, or a card on Subagents. **For:** watching one
agent.

The left panel is its activity as it happens: your prompts, its replies, each edit as a red and green diff, files
written, commands with their output, messages and subagents. The right panel is the uncommitted `git diff` of its
worktree; the buttons above it switch worktrees.

![One agent, live: on the left your prompt, the reply, a written file and an edit as green and red lines, and a test command still running; on the right the uncommitted changes and the latest commits; Draft report at the top right](manual/agent-live.png)

**Draft report** builds a Markdown report for a window you pick: tickets, commits, files edited, tests and their
outcome, messages and what is still uncommitted. No model writes it. Edit it, then copy or download it.

A session that asked you something has a reply box above Live activity.

### QA

**Where:** sidebar. **For:** the tickets QA passed, newest first.

Each row is **Passed**, the title, the tickets, the agent, the tested commit and when QA pushed it. Click a row
for the full ticket (`#/qa/<flow id>`, a link you can share):

- the QA state, the attempt, the **commit** and the **branch** (links to GitHub when the repo is there);
- QA's summary and its **Report**;
- the **Screenshots**, and **How to test** as cards;
- the earlier attempts, **Open flow** and **Explain in Flows**.

A ticket that failed opens red and marked **Failed**. A ticket QA never saw says so in plain words, and why.

![One QA ticket opened: Passed, attempt 1, the agent, the ticket, the tested commit and branch; the route with QA lit; the summary, the Report with what was tested and the result, and How to test as two cards](manual/qa.png)

### Subagents

**Where:** More › Agents. **For:** every subagent the sessions started. It runs no model and costs nothing.

| Control | What it does |
| --- | --- |
| **Today**, 2, 3 or 7 days | The window. |
| **Builders / Lookups** | Builders worked in a worktree or committed; lookups only read or searched. |
| A card | Opens that subagent's live view, also when its session has ended. |
| **Report** | Unfolds its final report, with **Copy**. |
| **Flow** | Opens the flow that tells its work. |

A card shows the task, state, model, the session that started it, its worktree and branch, its tickets and its
pull requests with their state. **no story** marks a finished builder whose work has no flow, or a flow with no
story or picture.

### Orchestration bank and the Project menu

**Where:** More › Agents; the Project menu is at the top of the sidebar. **For:** more than one project, and
reusable orchestration styles.

| Control | What it does |
| --- | --- |
| Choose a project (Project menu) | The whole dashboard switches: repo, sessions, tickets, flows, scores and agent rules. The server restarts. |
| **Add a project…** | Asks for a name, the top folder of its git repository, how its sessions are recognised, and the orchestration it starts with. |
| **Rename or remove…** | Removes a project from the list only. Its data and repo stay. |
| **Use on this project** (bank) | Saves the style in use first, puts the chosen one on, and restarts. |

A style holds the pipeline, the agent labels, the chat agent's name, and each agent's specification and rules. It
never holds a repo, a session id, a PIN or a ticket setting. A switch is refused while the chat is answering or an
answer is still on its way.

### Routing

**Where:** More › Agents. **For:** plain rules that suggest who does a task and on which model.

The first rule that fits a task's type, risk and size names an agent, a model and an effort, with a one-line why.
It is a suggestion, never an order. It shows on **Pass a task** (Tickets) and is printed to agents when they start
a flow.

| Control | What it does |
| --- | --- |
| Edit the rules, then save | Saves your list to `routing.rules` in `config.json`, after a plain confirm. |
| Correct a task type | Your correction always wins. |
| **Sort the unsure tickets** | Only with `routing.intakeModel` set: one cheap model turn over up to 30 unsure tickets (about a cent). |

The page also sums what happened per task type and model (right first time, median time, median cost), and says
**Too few to trust** under 5 flows.

### Health

**Where:** More › Agents, last. **For:** the dashboard watching itself. Nine checks run every minute.

![Health: a line saying 9 OK, then a card per check with a green dot, what it checks, what it found, its one repair and an On box](manual/health.png)

| It repairs by itself | How you undo it |
| --- | --- |
| A paid ticket refresh that failed 3 times is **paused** | **Resume** |
| Deliveries to an agent that failed 3 times are **held** | **Release** |
| A damaged index or store is copied aside and rebuilt | nothing to undo |
| A background job that went silent is started once more | nothing to undo |

Stray dashboard copies (in a `.worktrees` folder, running for more than 6 hours) are listed with a **Stop** button;
nothing stops one by itself. The disk, config, server and agents checks only report; **Copy a nudge** copies a
sentence for you to paste into a stuck session. Each check has an **On** box. Every repair is in the log at the
bottom.

### Lessons

**Where:** More › Quality. **For:** one-sentence lessons from failures, which agents read before they start.

When QA, Security or Senior records a failure, one short model run proposes up to 3 lessons (about 1.4 cents).
Each waits here.

| Control | What it does |
| --- | --- |
| **Accept**, **Edit**, **Reject** | Decide a proposal. Accepting one marked the same as an existing lesson adds one to that lesson's count. |
| Type a lesson | Adds your own (one sentence, at most 160 characters, in one area). |
| **Retire** / **Restore** | Takes a lesson out of the briefs, or puts it back. |
| **Extract lessons** | Reads failures from before the library started. |

Agents see at most 7 matching lessons when they start a flow. The **self-check** (`flow self-check`) is the
checklist an agent answers before QA; with `pipeline.requireSelfCheck` on, QA cannot start a code flow without it.

### Learn

**Where:** More › Quality. **For:** learning from finished work.

| Part | What it does |
| --- | --- |
| **Retrospectives** | When you mark a flow Completed, one small run writes three lines on it (about 1 cent). They show on the flow's Output and in its archive row. |
| **Run Learn** | Builds an evidence pack from the dashboard's own records and proposes at most 3 changes (about 11 cents). |
| A proposal card | **Accept** saves the rule, **Edit then accept** saves your wording, **Reject** keeps an optional reason. A settings proposal is text you apply by hand. |
| **Verdict due** | 14 days after any rule change, compares the numbers before and after: Better, Worse, No clear change, or Too few flows to tell. **Keep**, **Revert** or **Wait two more weeks**. |

Nothing reverts by itself, and Learn never writes `config.json`.

### Evaluation

**Where:** More › Quality. **For:** the full numbers.

![Evaluation: Outputs still needed with the margin switch and a bar per score, then Pipeline score with tiles for Precision, Recall, F-score, Accuracy and Correctness and the 7 days, 30 days, All switch](manual/evaluation.png)

| Part | What it shows |
| --- | --- |
| **Outputs still needed** | How many more judged outputs each score needs before it can be trusted, at the margin you pick (±5, ±10 or ±15 points). |
| **Pipeline score** | Precision, Recall, F-score (F1 or F4), Accuracy and Correctness. **How it is counted** opens the four counts: delivered, slipped through, missed, caught. |
| **Pipeline time** | Finished, Per day, Per hour, Time per job and Waiting on you; then time per stage, work finished per day, and a By agent table. |
| **Pipeline tokens** | Tokens used, Estimated cost, Per finished job, Cache share and The dashboard's own runs; then per day, By model and By agent. |

The window switch (7 days, 30 days, all time) drives all three. A units switch (Minutes, Hours, Days, Auto) sets
every duration. `#/evaluation?part=score|time|tokens` opens at one strip.

**Good to know.** The dollar figure is an estimate at the prices in `tokens.prices`; keeping those current is
yours. Under 3 finished flows a number says **Too few to trust**.

### Suggestions

**Where:** More › Quality. **For:** improvements the coordinator proposes after reading the whole orchestration.

![Suggestions: two open cards, each with its kind, the effort, the suggestion, its evidence and the buttons Accept or Accept and add the rule, Accept as a note and Reject](manual/suggestions.png)

| Control | What it does |
| --- | --- |
| **Accept** (**Accept as a note** on a rule) | Keeps it as a note for you or the coordinator to act on. Nothing changes by itself. |
| **Accept and add the rule** | For a rule for one agent: adds the rule, and Learn gives it a verdict in two weeks. |
| **Reject** | With an optional reason, kept so the idea is not proposed again. |

The count of open suggestions shows on More and on its row. At most 10 are open at once.

### Generators

**Where:** More › Tools and history. Two tools behind two pills.

![Generators on the Prompt generator pill: Your thoughts on the left with Generate and Restart under it, the prompt on the right under the six letters S, C, R, I, P, T, with Copy, the Context tab on the right edge and History at the foot](manual/generators.png)

**Prompt generator.** Write a rough idea in **Your thoughts** and press **Generate**. It comes back as a prompt in
six labelled parts (Situation, Character, Request, Intent, Presentation, Tone). It never does the task itself.

| Control | What it does |
| --- | --- |
| **Generate** | One model run (about 10 cents for the first in an hour, about 5 cents after). |
| **Copy** | Copies only the prompt. |
| **Restart** | Clears the page and stops a run. **Undo** brings your text back for 6 seconds. |
| The speaker button | Mutes the pop at the end. |
| The questions pop-up | When your idea has gaps, it asks first. **Answer and generate**, or **Later**. Say *just do it* in your idea to skip them. |
| **Context** (the tab on the right edge) | What the generator is told first: **Orchestration** (a brief of your system), a **Live session**, and your **Notes**. |
| **History** | The newest 50 runs. Click one to bring it back; **Remove** or **Clear history**. |

**Standup creator.** Pick **Daily** or **This week** and press **Generate** (about 11 cents). It writes your
stand-up from your commits, merged pull requests, the saved ticket list and the flows. Nothing runs until you
press Generate.

| Control | What it does |
| --- | --- |
| **Copy** | Copies exactly the text. |
| The date archive | Every stand-up, kept for good. **Go to a day** jumps to one; **Back to today** returns. |
| **Ticket** | Type a ticket id to list every day it came up. |

### Timeline

**Where:** More › Tools and history. **For:** what each agent did on each task, as a flowchart built from the
session files and git.

One lane per coding session, one row per task and per subagent. Nodes are Briefed, Heard from, Explored, Edited,
Tested, Messaged, Spawned subagent, Committed, merged and Pushed. Hover a node for details, click to pin them.
Click a ticket id on the left to show only that ticket. **By time** puts every lane on one time axis; **Compact**
packs each row from the left. Zoom with the toolbar, the keys in [Keyboard](#4-keyboard), or **Fit**.

![Timeline after Fit: the Window, Ticket, Layout and Zoom controls, then a lane per agent with a row per ticket and its steps as coloured boxes joined by arrows along one time axis](manual/timeline.png)

### Flow archive

**Where:** More › Tools and history. **For:** flows you put away. Nothing leaves it by a timer.

| Control | What it does |
| --- | --- |
| The search box | Filters by title or ticket id. |
| A title | Opens the flow read-only, under a banner. |
| **Restore** | Puts a flow back on the board. |
| **Uncomplete** | Takes back your sign-off. |
| **Delete for good** (Deleted only) | Removes the flow and its screenshots. It asks first, and cannot be undone. |

Archived and completed flows still count in the pipeline score. Deleted ones do not.

### Glossary

**Where:** More › Tools and history. **For:** every word the dashboard can explain.

Search as you type, filter by **All**, **Learned**, **From agents**, **Yours** or **Built-in**, **Add a word**,
and **Edit** or **Remove** one. Built-in words cannot be removed. Your own wording always wins over an agent's or
a learned one.

![Glossary: the search box, the filters All, Learned, From agents, Yours and Built-in, Add a word, and the words in order, each with its meaning and where it came from](manual/glossary.png)

### Settings

**Where:** the gear at the foot of the sidebar.

| Card | What it holds |
| --- | --- |
| **Appearance** | The theme: Light, Dark or System. Remembered in this browser. |
| **Sending** | The `Send to <base>` switch, the branches it may open pull requests into, and your **send PIN** (**Set PIN**, **Change PIN**, **Forgot it? Reset**). |
| **Phone** | Whether phone access is on, the address, when the PIN was set, recent sign-ins and lockouts, **Sign out everywhere** and **Turn phone access off**. |
| **Your setup** | Read only: the watched repo, where `config.json` is, the session labels, the chat, the ticket prefixes, the reminders. |

![Settings, its first two cards: Appearance with the Light, Dark and System switch, and Sending with the Send to dev switch, the branches box and the send PIN boxes](manual/settings.png)

Setting the first PIN, a reset, turning sending on and new branches each open a Yes/No window from the operating
system. Confirm there, outside the browser.

## 7. The phone

Off until you turn it on. Set it up in your own terminal, in the dashboard folder:

1. Install Tailscale on the PC and the phone and sign in to the same account (or put both on your home Wi-Fi).
2. `node tools/factory.mjs phone-setup`: pick one of this PC's addresses and type `yes`.
3. `node tools/factory.mjs phone-pin`: type a phone PIN of 8 to 12 digits, twice. It must differ from your send PIN.
4. On the phone, open the address it prints (`http://<address>:4318/phone`), sign in, and add it to the home screen.

| On the phone you can | You cannot |
| --- | --- |
| See how many things need you | Delete or archive a flow |
| See the pipeline and each agent's state (Agents tab) | Change settings, rules or config |
| Open a flow in a read-only sheet | Send a pull request |
| Answer an open question, once | Change an answer (do that on the PC) |
| Tick a by-hand step | Switch project or add one |
| Mark a finished output Completed | Run a Generator |
| Chat with the coordinator | Merge, approve or comment on a pull request |
| See every project, **Look inside** one, and **See the steps** of an agent (Projects tab) | See a command's result or a raw session line |
| Read an open pull request: checks, reviews, files changed, comments | |

**Options** (the gear) chooses whether pull requests open on the phone or on GitHub.

**Costs:** each answer and each chat message is a short paid turn on your PC, a few cents.

**The limits, plainly.** It is plain HTTP on your private network. Over home Wi-Fi someone who can see the traffic
can read the PIN; Tailscale encrypts the link. Five wrong tries lock sign-in for 15 minutes; 3 lockouts in 24
hours turn phone access off until you turn it on at the PC. A message from the phone tells the coordinator to do
nothing destructive, pushed, deployed or live until you confirm at the PC. **Never forward the port on your
router.**

## 8. The agents' side: flows, the pipeline and hooks

### The pipeline

```
Request -> Coordinator -> [Planner] -> Agent 1 | Agent 2 | Agent 3 -> QA -> [Security] -> Push -> Output
                                        `-- no code changes --> Human task -> [Senior] -> Output
```

| Box | What it does | Set by |
| --- | --- | --- |
| Coordinator | Hands each request out, and merges. | `coordinator` |
| Planner (optional) | Plans and hands out tasks. Writes no code. | `pipeline.planner` |
| Producers | Write the code. | `pipeline.producers`, else `codingAgents` |
| QA | Tests every code change last, and is the only agent that pushes. | `pipeline.qa` |
| Security (optional) | Reviews the very commit QA passed. Never pushes. | `pipeline.security` |
| Human task | You: work only a person can do. Always drawn. | not a setting |
| Senior (optional) | Reviews work with no code to test (CI setup, console changes). | `pipeline.senior` |
| The chat agent | Answers questions, explains and reviews, straight from the Request. | `factory.chat.name` |

### Flow types

| Type | What it is | Route |
| --- | --- | --- |
| `build` | A code change | Request, coordinator, producer, QA, Push, Output |
| `review` | A code review of a ticket | Request, the chat agent, Output |
| `ask` | A question, an explanation or an investigation | Request, that agent, Human task, Output |

### What happens to a code change

1. The producer finishes, records the pull request (`flow pr`) and messages QA. It never pushes.
2. QA tests it and records passed or failed with a report.
3. **Passed:** QA pushes exactly the commit it tested, never forced, never to a protected branch. You then open the
   pull request with **Send** and your PIN.
4. **Failed:** the flow goes back to its producer with QA's report (one relay message, about $0.30).
5. **Stopped:** after `pipeline.maxReworks` (3) trips back, the flow is blocked and you decide.

### The commands agents run

All are `node tools/factory.mjs flow <command> … --by "<agent label>"`. The README has every option.

| To | Command |
| --- | --- |
| Start a flow | `flow new <id> "<title>" --type build\|review\|ask` |
| Add a step, a check or a note | `flow step`, `flow check`, `flow note` |
| Ask you something | `flow ask <flow> "<question>" --why "<why>"` |
| Record an answer you gave in its chat | `flow answered` |
| Update a step, or the flow | `flow status`, `flow set` |
| Attach proof | `flow evidence` (a commit, a diff, a test line, a screenshot, a link) |
| Tell the story | `flow say`, `flow say-clear` |
| Show the result | `flow result` (a screenshot), `flow diagram`, `flow change` (before and after) |
| Summarise and give test steps | `flow summary`, `flow test-step`, `flow test-clear` |
| Record work only you can do | `flow hand-step`, `flow hand-clear` |
| Write a page, when you asked | `flow page` |
| Record the pull request | `flow pr` |
| Change the route | `flow route` |
| Read back | `flow show`, `flow list`, `flow rules` |
| Answer the checklist before QA | `flow self-check` |
| QA only | `flow qa-start`, `flow qa`, `flow qa-push` |
| Planner only | `flow plan-start`, `flow plan` |
| Security only | `flow security-start`, `flow security` |
| Senior | `flow senior-ask` (any agent), `flow senior-start`, `flow senior` (Senior only) |

Other commands, `node tools/factory.mjs <command>`:

| Command | What it does |
| --- | --- |
| `mark <ticket> reviewed\|needs-review\|no-code\|not-codebase` | Sets a ticket's code review mark. |
| `show <ticket>` | Prints a ticket's code review mark and the flows it is in. |
| `term "<word>" "<explanation>"` | Defines a word for the glossary, for free. |
| `context add\|list\|remove` | Notes for the Prompt generator's Context panel. |
| `orchestration [--section <name>]` | The digest: the whole orchestration for an agent to read in one go. |
| `suggest`, `suggestions`, `suggest-drop` | The coordinator files, lists or takes back a suggestion. |
| `pr-pin` | You set the send PIN in a terminal. |
| `phone-setup`, `phone-pin` | You turn phone access on and set its PIN. |
| `decide` | The old way to ask a question. It makes an `ask` flow. |

### Three optional hooks

None is installed for you. Each is added to a Claude Code settings file, and each fails open: an error never traps
a session.

| Hook | Script | What it gives you |
| --- | --- | --- |
| The stop check | `tools/flow-gate.mjs` (Stop, SubagentStop) | An agent that committed is not let go until its flow has a story and a picture. |
| The waiting hook | `tools/waiting-hook.mjs` (Notification, PermissionRequest, Stop) | A session that stops for your permission or your reply shows as waiting on you, with a reply box. |
| The open-asks hook | `tools/open-asks-hook.mjs` (UserPromptSubmit) | When you message a session, it is reminded of its open questions, so an answer you give in chat is recorded. |

The user guide has the settings to paste for each.

### Briefs

`docs/agent-brief.md` is the brief for every agent. The roles have their own: `qa-agent-brief.md`,
`planner-agent-brief.md`, `security-agent-brief.md`, `senior-agent-brief.md`.

## 9. Settings reference (config.json)

`config.json` sits in the dashboard folder and is never committed. `config.example.json` shows every key. After
you edit it by hand, restart the dashboard to be sure it is read; `pr` and `remote` are read again by themselves. A
bad value keeps its default and warns in the server log.

| Key | What it sets | Default |
| --- | --- | --- |
| `repo` | The git repo the sessions work in. Required. | none |
| `port` | The port on 127.0.0.1. | 4317 |
| `sessionCwdMatch` | A session counts when its working folder contains this. | the repo folder name |
| `coordinator`, `coordinatorLabel` | The session that hands out work, and what the pages call it. | `Coordinator` |
| `codingAgents` | Session name to label, for sessions that write code. | none |
| `aliases` | Session name to label, for any other session. | none |
| `claudeDirs` | Extra Claude account folders to read sessions from. | `[]` |
| `claudeBin` | The Claude Code binary for headless turns. | the newest bundled with an IDE extension |
| `stopHour` | Local hour to stop at. Leave `null` under keep-alive. | `null` |
| `ticketPrefixes` | Ticket id prefixes, in rank order. | taken from the collections |
| `levels` | The branches the levels compare. | `followup`, `origin/dev`, `origin/stage`, `origin/main` |
| `reminders` | Daily reminders: `at`, `days` (`weekdays` or `daily`), `text`. | none |
| `factory.collections` | The ticket collections: `kind` (`switchboard` or `agent`), `tools`, `filter`, `plan`, `refreshMinutes`. | none |
| `factory.chat` | The chat agent: `name`, `model`, `mode` (`brief` or `fork`), `forkFrom`. | Independent, Opus 5.5, `brief` |
| `factory.relayModel` | The model that delivers your answers. | `claude-sonnet-5-5` |
| `factory.explainModel` | The model that explains words. | `claude-haiku-5-5` |
| `pipeline` | `qa`, `producers`, `protectedBranches`, `maxReworks` (3), `planner`, `security`, `senior`, `requireSelfCheck`. | QA only, no optional agents |
| `pr` | Send: `enabled`, `remote`, `bases`, `gh`, `protect`. The PIN hash is written for you. | off |
| `remote` | Phone access: `enabled`, `bind`, `port` (4318), `sessionHours` (4). Written by `phone-setup` and `phone-pin`. | off |
| `outputs` | Sign-off reminders: `max` (7), `warnAfterDays` (2). | 7 and 2 |
| `tokens.prices` | Dollars per million tokens, per model. | prices read on 2026-11-25 |
| `alerts` | `stuckFactor` (3), `stuckMinMinutes` (60), `stuckHours` (24), `spikeFactor` (4), `spikeMinTokens` (20 million), `contextTokens` (400,000), `dailyUsd`, `dailyTokens`. | on; daily limits off |
| `estimates` | `enabled`, `nearest` (8). | on |
| `quality` | `autoLessons`, `critic` (`off`, `manual`, `auto`), `areas`, `riskRules`. | on, `manual` |
| `learn` | `enabled`, `autoRetro`, `weekly`, `verdictAfterDays` (14), `model`, `retroModel`. | on, weekly off |
| `routing` | `rules`, `intakeModel`. | built-in rules, no model |
| `healing` | `enabled`, `repairs`. | both on |
| `insight.notifyMaster` | `off` or `urgent`. | `off` |
| `standup` | `author`, `name`, `project`, `base`, `ticketUrl`. | from git and the repo |

Never type a PIN into `config.json`. Set the send PIN on the Settings page or with `pr-pin`, and the phone PIN
with `phone-pin`.

## 10. What costs money

Reading git and session files is free. These start a headless Claude Code turn, billed to your Claude account.
The figures are measurements from one setup, not quotes. **Spend today** adds up what they cost.

| What | About |
| --- | --- |
| A chat message (Ask drawer, review, explain, pass a task) | $0.45 for the first of a light chat, a few cents after; about $7 for the first of a forked chat |
| An answer pushed to an agent, **Request test steps**, **Request a page** | $0.30 each (several within 30 seconds go as one) |
| A reply to a waiting session | a short paid turn, like an answer |
| A QA or Security failure sent back to its producer | $0.30 |
| **Ask the agent** about a word | $0.30 |
| **Explain** on text the glossary does not know | 1 cent or less |
| Learning a flow's new words | a fraction of a cent, at most 200 words a day |
| A ticket refresh | one turn per collection |
| Prompt generator | 10 cents first in an hour, 5 cents after |
| Standup creator | 11 cents |
| A lesson run after a failure | 1.4 cents |
| **Second opinion** on a plan | 1 cent |
| A retrospective | 1 cent |
| **Run Learn** | 11 cents |
| **Sort the unsure tickets** | 1 cent |
| An urgent note to the coordinator (only with `insight.notifyMaster: urgent`) | 1 to 3 cents, at most one every 30 minutes |
| A phone answer or chat message | a few cents |

Free: every page that only shows data, solo walkthroughs, Subagents, the Timeline, All projects, estimates and
alerts, the risk label, routing suggestions, the digest, Health, and all three hooks.

## 11. Where things are kept

Everything the dashboard keeps is in its own folder, never in your repo. `config.json` and `data/` are
git-ignored.

| Path | What it holds |
| --- | --- |
| `config.json` | Your settings. |
| `projects.json` | Your projects and which one is watched. |
| `data/flows/` | One file per flow. Solo walkthroughs are `solo-*.json`. |
| `data/trash/` | Deleted flows, until **Delete for good**. |
| `data/pages/` | Pages agents wrote for flows. |
| `data/sources/` | The saved ticket lists. |
| `data/projects/<id>/` | The data of every project but the first. |
| `data/glossary.json` | Words learned, defined by agents, or written by you. |
| `data/spend.jsonl` | Every paid turn the dashboard started. |
| `data/standup/` | Every stand-up, one file per day. |
| `data/script-log.json`, `data/script-context.json` | The Prompt generator's last 50 runs and its Context. |
| `data/lessons.json` | The lessons library. |
| `data/learn/` | Learn runs and rule-change verdicts. |
| `data/suggestions.json` | The coordinator's suggestions. |
| `data/agent-rules.json`, `data/agent-settings.json` | Each agent's specification, rules, model, files and notes. |
| `data/orchestration-bank.json` | Saved orchestration styles. |
| `data/waiting/` | Sessions waiting on you (written by the waiting hook). |
| `data/token-index.json`, `data/lens-cache/` | Caches for token counting. Safe to delete; they are rebuilt. |
| `data/heal-log.jsonl`, `data/heal-state.json` | Health repairs and switches. |
| `data/detected.json` | Other orchestrations seen on this PC. |

Kept in the browser only: your **I saw this** ticks, the alerts history, the theme, and which panels are open.

## 12. Safety rules

- **It reads; it does not write to your repo.** The only git command that changes anything is `git fetch`.
- **Send is off until you turn it on,** and each send needs your PIN typed. It pushes exactly the commit you
  reviewed and opens a pull request. It never forces, never merges.
- **Type your PIN only in your own browser,** never in a window an agent is driving. Five wrong tries lock Send
  for ten minutes.
- **The server answers this PC only** (127.0.0.1), and only pages of its own origin may write.
- **Run only agents you trust.** Any process on this PC can call the dashboard as you, and an agent with a shell
  can already run git itself.
- **Add `--blocked-origins 127.0.0.1:4317`** to the Playwright MCP server's arguments, so the chat agent's browser
  cannot drive the dashboard.
- **A flow's page is treated as hostile.** It runs in a locked frame. Never type a PIN, a password or a token into
  one.
- **A raw session line can hold a secret.** It is shown only when you press **Show raw**, only on this PC, and
  never on the phone.
- **Agents never complete, archive or delete a flow, and never verify a step.** Only you do.
- **The phone PIN guards the ability to instruct a coding agent.** Treat it like a password, and never forward the
  port.

## 13. Limits worth knowing

- The dashboard reads the **last 4 MB** of a session file (about 500 events). Very old work in a long session is
  not shown in the live view, the Timeline, Subagents or the steps of an agent.
- Which agent built a ticket, which task an event belongs to, and which flow tells a subagent's work are **worked
  out, not recorded**. Treat them as a strong hint.
- A waiting session is noticed when its last reply **ends with a question mark**. A question phrased without one is
  missed.
- **Usage figures** on the other-orchestrations cards are Claude Code's own cached ones and can lag by hours.
- **Cost figures are estimates** at your price table. Two projects whose folder names overlap can count the same
  sessions twice in the All projects strip.
- For a project that is **not watched**, solo walkthroughs and relay records are not written.
- A page an agent wrote shows only when the dashboard is open in a **browser tab of its own**, not in an editor's
  preview pane.
- The only ticket converter is for **Switchboard**. Any other tracker is an `agent` collection, refreshed by button.
- The dashboard is for **one person on one PC**. There are no accounts and no sharing.

## 14. When something looks wrong

| You see | Likely cause | Do this |
| --- | --- | --- |
| No agents show up | The sessions do not match `sessionCwdMatch`, or run under another Claude account. | Check the sessions run in your repo; add the other account's folder to `claudeDirs`. |
| A banner says the repo folder does not exist | `repo` is wrong. | Fix it in `config.json` and restart. |
| The port is in use | Another dashboard, or another program, is on it. | Stop it, or set another `port`. |
| An answer shows **not delivered** | The agent is not running, or its label matches no live session. | Start it again and press **retry**. |
| The chat says no conversation was found | The stored chat session is gone. | Nothing: the same message runs once as a new light chat. |
| The dashboard stops by itself at a set hour | `stopHour`. | Set it to `null`. |
| The Send bar says **Sending is off** | Send is off, or has no PIN. | Settings › Sending. |
| The Send bar says **blocked** | One of its checks failed. | Read the reasons listed under it. |
| `Changed since you reviewed it. Review again.` | The branch or the text changed after you opened the review. | Open the review again. |
| A flow says `route not set` | It was started before routes. | Ask its agent to run `flow route`. |
| A ticket refresh is **paused** | It failed 3 times in a row. | Fix the cause (the line shows the real error), then **Resume** on Health. |
| A project card says `counting` | Its token index is being built for the first time. | Wait. |
| An agent's page says `The steps cannot be read right now.` | The watched project's folder is not a git repository, or git could not list its worktrees. | Try again; check the folder. |
| `Reading…` on a look-inside page right after a start | The dashboard is taking its first look at the live sessions. | Wait up to 15 seconds. |
| The Page tab shows no page | The dashboard is open inside an editor's preview pane. | Open it in a browser tab. |
| Phone access turned itself off | 3 lockouts in 24 hours. | Turn it on again at the PC. |
| The phone cannot reach the page | The PC left the network phone access was set up on, so the listener closed. | Put the PC back on that network. |
| The tests fail with `config.json is missing` | The tests read it. | Copy `config.example.json` to `config.json`. |
| A stray dashboard copy is listed on Health | A test server was left running in a worktree. | Press **Stop** on its row. |

Still stuck? The [user guide](USER_GUIDE.md) explains each feature in full, and the [README](../README.md) has
every route and file.
