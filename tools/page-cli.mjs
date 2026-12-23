// The page command agents run, behind `node tools/factory.mjs flow …`:
//
//   page <flow> --file <path.html> --title "<short title>"     store the flow's ONE page (again: replace it)
//   page <flow> --clear                                        remove it
//
// A page is one self-contained HTML file, written ONLY when the user asked for one (the Page tab's Request a page,
// or the brief). The dashboard shows it in a locked frame (page-lock.mjs): nothing in it loads from the web, so a
// page that names web addresses is stored with a warning, for the agent to fix and store again. The shape and the
// limits are flow-page.mjs's; flows.mjs validates the record on every write.
//
// Like the other Output commands, this returns { out, code, err? } and never prints: tools/flow-cli.mjs registers it
// (pageCommands) and tools/factory.mjs prints. A deleted flow and a solo walkthrough are refused by runFlow's guard
// before this is reached.

import path from 'node:path'

import { checkPageFile, PAGE_TITLE_MAX, removePage, storePage, webAddresses } from '../flow-page.mjs'
import { readFlow, validateFlow, writeFlow } from '../flows.mjs'

const fail = out => ({ out, code: 1 })
const ok = (out, err = '') => (err ? { out, code: 0, err } : { out, code: 0 })

function load(id) {
  const flow = readFlow(id)
  if (!flow) throw new Error(`No flow ${id}`)
  return flow
}

/** The page part of `flow show`'s Output block (stderr): what is stored, and a request no page has answered yet. */
export function pageBlock(flow) {
  const out = flow.output || {}
  const p = out.page
  const lines = [p ? `  page: ${JSON.stringify(p.title)}, ${p.bytes} bytes, by ${p.by} at ${p.at}` : '  page: none (written only when the user asks for one)']
  // a request counts until a page is written after it; one the relay could not deliver is said as not sent
  if (out.pageRequestedAt && !(p && p.at >= out.pageRequestedAt)) {
    lines.push(out.pageRequestError
      ? `  the request for a page at ${out.pageRequestedAt} was not sent (${out.pageRequestError})`
      : `  the user asked for a page at ${out.pageRequestedAt}: write it and store it with flow page`)
  }
  return lines
}

/** The command, given the CLI's refusal for a missing name (tools/flow-cli.mjs NO_NAME). */
export function pageCommands(noName) {
  function page(f, { by, cwd }) {
    if (!by) return fail(noName)
    const flow = load(f._[0])
    if (f.clear) {
      if (f.file !== undefined || f.title !== undefined) return fail('page takes --file and --title, or --clear, not both')
      if (flow.output?.page === undefined) return ok(`${flow.id}: no page to clear`)
      flow.output = { ...flow.output }
      delete flow.output.page
      const problems = validateFlow(flow)
      if (problems.length) return fail(problems.join('\n'))
      // the record first: a file with no record is never served, a record with no file would say the page is missing
      writeFlow(flow)
      removePage(flow.id)
      return ok(`${flow.id}: page cleared`)
    }
    if (f.file === undefined || f.file === '') return fail('page needs --file <path.html> and --title "<short title>", or --clear')
    const title = typeof f.title === 'string' ? f.title.trim() : ''
    if (!title) return fail('page needs --title "<short title>"')
    if (/[\r\n]/.test(title) || title.length > PAGE_TITLE_MAX) return fail(`the title must be one line of at most ${PAGE_TITLE_MAX} characters`)
    const src = path.resolve(cwd, String(f.file))
    const checked = checkPageFile(src)
    if (checked.error) return fail(checked.error)
    flow.output = { ...flow.output, page: { title, bytes: checked.bytes, at: new Date().toISOString(), by } }
    // the WHOLE flow is checked before the file is copied, so a refused write never leaves a stray page
    const problems = validateFlow(flow)
    if (problems.length) return fail(problems.join('\n'))
    storePage(flow.id, src) // the file first: the record must never name a page that is not there
    writeFlow(flow)
    const web = webAddresses(checked.text)
    return ok(`${flow.id}: page stored, ${checked.bytes} bytes`, web.length
      ? `Warning: this page names web addresses, and nothing loads from the web in a page: ${web.join(', ')}. Embed what it needs and run flow page again.`
      : '')
  }

  return { page }
}
