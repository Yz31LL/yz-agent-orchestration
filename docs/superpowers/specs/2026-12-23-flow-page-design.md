# Flow pages: an agent-written page on a flow, shown in a locked frame

Date: 2026-12-23. Status: design approved in chat, not built.

## The problem

A flow's Output is drawn by the dashboard from a few fixed parts the agent supplies with the `flow` commands: a
story, a before and after line, screenshots, one diagram in a small text format, a summary and test steps. An
agent never supplies markup.

That is safe, and it is also the limit. Work that is easier to understand by clicking through it (how data moves,
what a state machine does, a chart of a measurement) has to be squeezed into a screenshot or a box diagram. And
there is nothing to put on a screen at standup or in front of a client.

## The goal

On request, a flow's agent writes ONE self-contained HTML page for the flow: an interactive explainer, a slide
deck, a small mock-up. The agent picks the shape. The dashboard shows it in its own **Page** tab, inside a frame
the page cannot get out of, with a **Present** button that puts it full screen.

The page is code written by an agent that may have read hostile text. So the frame is built on one rule:
**nothing the page does can reach the dashboard or the network.** It cannot press Send PR, call an API route, read
the page around it or load anything from the web.

## Decisions made with the user

| Question | Decision |
| --- | --- |
| What is the page for | Both: understanding the work yourself, and presenting it. One page type; the agent picks the shape |
| How much may it do | Script allowed, no network. Everything it needs is inside its one file |
| Where it shows | Its own tab on an opened flow |
| How many per flow | One. Writing again replaces it |
| When it is written | Only when the user asks: a Request a page button, or the brief says so |
| Which flows | Orchestrated flows only. A solo walkthrough never has one |
| How it is kept apart | The dashboard serves it from one route, locked by response headers, in a sandboxed frame |

## Terms

- **Page**: the one HTML file an agent wrote for a flow.
- **Page record**: the small entry in the flow file that says a page exists (`output.page`).
- **Frame**: the `<iframe>` in the Page tab that shows the page.
- **Dashboard page**: the dashboard's own document (`public/index.html` and its scripts), as opposed to a page.

## 1. Storing a page

### The command

```
flow page <flow> --file <path.html> --title "<short title>"
flow page <flow> --clear
```

- The first form stores the page and sets the page record. Run again, it replaces both.
- `--clear` removes the file and the record. Clearing a flow that has no page is not an error.
- Who wrote the page is the caller's dashboard label (`--by`, or `FACTORY_BY`), as for every other `flow` command.
  Without one the command is refused. There is no flag of its own for it.
- It goes through `tools/flow-cli.mjs` (`runFlow`) like every other `flow` command, and is listed in its help.

### Where it lives

- The file: `data/pages/<flowId>.html` (`PAGES_DIR` in `flow-page.mjs`, a folder beside the evidence folder), written by temp file
  and rename.
- ⚠️ NOT in the evidence folder. The evidence route serves a fixed list of file types with `nosniff` and must never
  serve HTML. Pages have their own folder and their own route so the two can never be confused.
- The flow id is held to the slug rule before any path is built, and the resolved path is checked to stay inside
  `PAGES_DIR`.

### The page record

```
output.page = { title, bytes, at, by }
```

| Field | What it is |
| --- | --- |
| `title` | Text, 1 to 70 characters (`PAGE_TITLE_MAX`) |
| `bytes` | The file's size, an integer from 1 to 1,048,576 (`PAGE_MAX_BYTES`, 1 MB) |
| `at` | When it was written, ISO time |
| `by` | Who wrote it: the caller's dashboard label (`--by`) |

- `validateFlow` checks the shape. A record that fails is a problem like any other bad output field.
- ⚠️ The HTML is NEVER stored in the flow file. No list, no API answer and no flow JSON carries it, so it can never
  be drawn by the dashboard page by accident.
- Only `flow page` sets or clears the record. `flow write` (a whole flow from a file) never takes `output.page` or
  the request stamps below from the file: the stored ones are kept, the way the user's answers are.

### Limits and checks

The command refuses, with one plain line and a failing exit code:

- a file that is missing, is not a file, is empty or is larger than 1 MB;
- a file that is not valid UTF-8 text;
- a missing title, or one over 70 characters;
- a solo walkthrough (the existing lock, `SOLO_LOCKED`);
- a flow the user deleted (the existing `TRASHED` answer).

The dashboard does not clean or rewrite the HTML. The frame's lock is the safety, not a filter.

The command WARNS, and still stores the page, when the file names web addresses that will not load: a `src`,
`href` or `url(...)` that starts with `http://`, `https://` or `//`, or an `@import`. It prints up to five, so the
agent can fix them and run the command again.

### Life of the file

It follows the flow's evidence (`trash.mjs`):

- Deleting a flow leaves the file where it is. While the flow is deleted the route answers 404.
- Restore finds it again, so a restored flow has its page.
- Delete for good removes the file, with the same resolved-path check as the evidence folder.
- Archiving changes nothing: an archived flow still shows its page.

## 2. Serving the page, and the three locks

### The threat

The page is written by the user's own agent, but that agent may have read text that told it to do harm (a ticket,
a web page, a file). The page must be treated as code from a stranger. What it must never be able to do:

- press a dashboard button or read the dashboard page (Send PR, the pin, answers, settings);
- call a dashboard route;
- send what it shows (code, ticket text) to a server;
- take over the window: leave the frame, open a window, start a download;
- use the camera, the microphone or the location.

### The route

```
GET /api/flows/<id>/page
```

- Answers the file, for a flow that has a page record and a file.
- Answers 404 for: no such flow, no page record, the file missing, a solo walkthrough, a deleted flow.
- It is the ONLY code that reads `PAGES_DIR` for a response.
- Query values (`v`, `theme`, below) are ignored by the server. They are for the browser and the page.

### Lock 1: the response headers

Every 200 from the route carries exactly these:

```
content-type: text/html; charset=utf-8
content-security-policy: sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'
x-content-type-options: nosniff
referrer-policy: no-referrer
permissions-policy: camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=()
cache-control: no-store
```

What each part does:

| Part | Effect |
| --- | --- |
| `sandbox allow-scripts` | The page runs with an origin of its own that matches nothing. No dashboard storage, no cookies, no reading the dashboard page. Forms, pop-ups, downloads, pointer lock and moving the top window are all off, because only "run script" is switched on. The lock travels with the response, so opening the address in a browser tab is locked too |
| `default-src 'none'` | Nothing loads or connects unless a line below allows it: no fetch, no web socket, no frame, no worker, no object |
| `script-src` / `style-src 'unsafe-inline'` | Script and style written in the file run. Nothing from an address does. No `eval` |
| `img-src` / `font-src` / `media-src data:` | Pictures, fonts and media embedded in the file show. None from an address |
| `form-action 'none'`, `base-uri 'none'` | No form posts anywhere; the page cannot re-point its own relative addresses |
| `frame-ancestors 'self'` | No other site can frame a page |
| `permissions-policy` | No camera, microphone, location or screen capture, and the page cannot go full screen by itself |

Because the page's origin matches nothing, any request it did manage to send carries `Origin: null`, and the write
routes already refuse an origin that is not the dashboard (`local-origin.mjs originAllowed`). That check is not
changed; it is the reason lock 1 is not the only thing between a page and a write.

### Lock 2: the frame

```html
<iframe class="fp-frame" sandbox="allow-scripts" referrerpolicy="no-referrer"
        src="/api/flows/<id>/page?v=<at>&theme=<light|dark>" title="<the page title>"></iframe>
```

- `sandbox` is exactly `allow-scripts`. ⚠️ NEVER `allow-same-origin`: with both, a page could remove its own
  sandbox. Never `allow-top-navigation`, `allow-popups`, `allow-forms`, `allow-modals` or `allow-downloads`.
- No `allow` attribute and no `allowfullscreen`.
- The browser applies the frame's sandbox AND the header's: both must fail for a page to get out.
- The dashboard page never listens for messages from the frame and never sends it any. There is no channel.

### Lock 3: the dashboard page and the server

A sandboxed page can still change the address of its OWN frame, and could try to send data out in that address.
Two rules close that:

- Every HTML document the main server serves from `public/` carries `content-security-policy: frame-src 'self'`.
  A frame in the dashboard page can then only ever show a dashboard address. The header holds that one directive
  and nothing else, so no other behaviour of the dashboard page changes.
- The main server refuses, with 403, a request whose `sec-fetch-dest` is `iframe`, `frame`, `embed` or `object` on
  every path under `/api/` and `/evidence/`, except a GET of the page route. The browser sets that header and page
  script cannot change it. So a page cannot point its frame at a dashboard route that holds data.
- A static file from `public/` still answers a frame. Those files hold no data, and refusing them would stop the
  dashboard itself from loading inside an editor's preview pane, which shows it in a frame.
- A browser too old to send `sec-fetch-dest` is still held by `frame-src 'self'`: its frame could load another
  dashboard GET route, but the page is gone by then and nothing can read the answer.

Before this is built, the implementer confirms the dashboard page uses no frame, embed or object of its own today
(none was found when this was designed). The phone listener (`phone-server.mjs`) has its own stricter policy and
is not changed.

### What this does not promise

- A browser cannot fully stop script from causing a DNS lookup or a peer connection attempt. The promise is: a
  page cannot call the dashboard, and cannot load or post over the web by the normal routes.
- A page can send out, through a peer connection, what it holds and anything typed into it. Never type a PIN, a
  password or a token into a page.
- A page can burn CPU while its tab is open. Leaving the tab removes the frame and stops it.
- A page can show misleading text inside its own frame. It cannot draw outside it; section 3 says how the tab
  marks where the page ends.

## 3. The Page tab

### Which flows

- An orchestrated flow's tabs become Output, Explain, Page, Status, Process (`public/flow-tabs.js`).
- A solo walkthrough's tabs do not change.
- Page is never the remembered tab (like Live): a flow never opens onto an empty Page tab by itself.
- The tab is one new module, `public/flow-page.js` (`window.FlowPage`), with `public/flow-page.css`. The existing
  Explain tab (slides the dashboard draws itself) is not touched.

### When there is no page

- One line: this flow has no page yet.
- A **Request a page** button with an optional note, at most 500 characters ("slides for standup", "show how the
  data moves").
- After a press: asked, delivered or not delivered, read from the request stamps (section 4).
- On a flow the user cannot change (archived or put away, the page's existing `readonly` rule) the button is
  not shown.

### When there is a page

- A head line: the title, who wrote it and when. Every part is escaped; the title is text, never markup.
- The frame fills the rest of the tab, inside a visible edge, so it is always clear where the page ends and the
  dashboard begins.
- Two buttons: **Present**, and **Ask for a new one** (the same request, with a note).
- If the record exists but the route answers 404, the tab says the page file is missing and offers the request.

### Present

- The dashboard puts the frame's wrapper full screen (`wrapper.requestFullscreen()`), then moves focus into the
  frame so arrow keys reach a slide deck. Esc leaves; the browser handles that.
- If the browser refuses full screen, the wrapper fills the window instead, with a Close button drawn by the
  dashboard above the frame.
- The page cannot go full screen by itself (lock 1 and lock 2 both withhold it).

### Loading

- The frame is created when the tab is opened and removed when the tab is left.
- The 15 second refresh never rebuilds the frame. The frame is keyed by the flow id, the record's `at` and the
  theme; it is replaced only when one of those changes.
- While presenting, nothing replaces it. A newer page, or a theme change, is applied when presenting ends.
- `v=<at>` in the address is only there so the browser asks again after a new page is written.

### Light and dark

- `theme=light` or `theme=dark` in the address is the dashboard's theme at the moment the frame loads
  (`<html data-theme>`, `public/theme.js`). The page reads it from its own address.
- The agent is told to follow it, and to fall back to the system setting when it is absent.

## 4. Asking for a page

### The route

```
POST /api/flows/<id>/request-page   { note? }   note is text, at most 500 characters
```

- It follows `request-tests` (`factory-routes.mjs requestTests`): the same origin rule, the same note limit, the
  same refusals (no such flow, a solo walkthrough through the existing lock).
- When the flow's agent is the chat itself, nothing is queued: the answer is `{ ok, via: 'chat', text }` and the
  page puts the text into the Ask drawer for the user to send.
- Otherwise it stamps the flow and queues the request on the relay (`relay.mjs`), as a kind of its own so a page
  request and a tests request on one flow never overwrite each other.

### The stamps

```
output.pageRequestedAt     when the user asked
output.pageRequestSentAt   when the relay delivered it
output.pageRequestError    why it was not delivered
```

- They are separate from `requestedAt`, `requestSentAt` and `requestError`, which belong to Request tests.
- A new request clears the last outcome. A request the server lost by restarting is marked not delivered, the way
  a tests request is.
- The tab shows a page as the answer to a request when the record's `at` is not older than `pageRequestedAt`.
  Otherwise it shows the page it has, with a line that a new one was asked for.

### What the agent is told

The request message carries the rules, so no agent definition changes. The same rules are in the command's help
and the README:

- Write ONE self-contained HTML file. Nothing is loaded from the web: no script, style, font or image by address.
  Embed images in the file. No `eval`.
- At most 1 MB.
- It must fit any width, and read well full screen.
- Follow `theme=light|dark` from the page's address; fall back to the system setting.
- For slides: one slide per screen, arrow keys and click to move, a slide count.
- Plain words. Nothing secret: no keys, tokens or personal data. Only what this flow is about.
- Links do not open and forms do not post, so do not use them.
- Then run `flow page <flow> --file <path> --title "<title>"`, and fix anything it warns about.
- The user's note, when there is one.

## 5. Errors

| What happens | What the user sees |
| --- | --- |
| The command is given a bad file, a solo walkthrough or a deleted flow | The agent gets one plain line and a failing exit code. Nothing is stored |
| The page's script throws | The page is broken inside its frame. The dashboard is not affected; the head line and Ask for a new one are still there |
| The record exists, the file is gone | The tab says the page file is missing and offers the request |
| The request cannot be delivered | Not delivered, with the relay's reason, as Request tests shows it |
| The browser refuses full screen | The frame fills the window, with a Close button |

## 6. Not in this build

- More than one page on a flow.
- A page on a solo walkthrough.
- The agent deciding by itself to write a page.
- A page on the phone view.
- A Remove button for the user. The user asks the agent, or deletes the flow.
- A mark on the board card that a flow has a page.
- Pictures from the flow's own screenshots by address. A page embeds what it needs.
- Any channel between a page and the dashboard (messages, shared state, an export).
- Opening or sharing a page outside the dashboard.

## 7. Tests

Unit tests, with `node --test`, no browser:

- **Store** (`flow-page.mjs`, `flows.mjs`): the record's shape and limits; a bad record is a problem; `flow write` keeps the stored
  record and stamps and never takes them from the file.
- **Command** (`tools/flow-cli.mjs`): store, replace, clear; each refusal with its line; the warning list; the file
  written by temp file and rename inside `PAGES_DIR`; a path that would leave the folder is refused.
- **Trash** (`trash.mjs`): delete leaves the file, restore finds it, delete for good removes it.
- **Route**: the six headers pinned word for word; each 404 case; `frame-src 'self'` on the dashboard page; a frame
  request answered on the page route and refused with 403 on every other path under `/api/` and `/evidence/`.
- **Request**: the note limit; the stamps; the chat case; a solo walkthrough refused; a page request and a tests
  request on one flow keep separate stamps.
- **Tab** (`public/flow-page.js`): which flows get the tab; the frame's markup pinned to `sandbox="allow-scripts"`
  with no `allow-same-origin` anywhere in the file; the title and the by line escaped; the three request states;
  the frame not rebuilt when the record is unchanged; Page never remembered.
- **Wiring**: `node --check public/flow-page.js` in `checkList` (the list must still END with
  `node --check public/glow.js`); the script and style linked in `index.html`.

A real browser run before the pull request, in light and dark and in Present, with a hostile test page
(`test/fixtures/hostile-page.html`). The page tries each thing below and writes the outcome into its own body; the
check reads that body through the browser's test tooling, and reads the server log.

| The page tries to | Must |
| --- | --- |
| `fetch` a dashboard route, GET and POST | fail in the page; no request in the server log |
| read `parent.document`, `top.location`, `localStorage`, `document.cookie` | throw or be empty |
| set `top.location` | be blocked; the dashboard stays |
| point its own frame at another site, and at another dashboard route | be blocked by the frame rule, or answered 403 |
| post a form, open a window, start a download | do nothing |
| load an image, a script and a font by address | not load |
| go full screen by itself | be refused |

## 8. Build order

One plan, built subagent-driven in a worktree off `main`, in three parts. Each part is testable alone.

1. **The store and the command**: `PAGES_DIR`, the record and its validation, `flow page`, the trash rules.
2. **The route and the locks**: the page route with its headers, `frame-src` on the dashboard page, the frame
   request rule, the request route with its stamps and relay kind.
3. **The tab**: `flow-page.js` and its style, the tab list, Present, the request states, the README.
