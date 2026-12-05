# uMarker MCP server

[![umarker/mcp MCP server](https://glama.ai/mcp/servers/umarker/mcp/badges/score.svg)](https://glama.ai/mcp/servers/umarker/mcp)

An [MCP](https://modelcontextprotocol.io) server for [uMarker](https://umarker.com), the visual feedback
and bug reporting tool. It lets an AI coding agent (Claude Code, Cursor, or any MCP client) find bug reports (filter by
status, priority, label, assignee, words and dates, in one project or across all), read one as a **safe summary**,
and, only if you switch it on, triage them (status, priority, labels, assignee), comment, file new reports and
resolve with a note.

- On npm as [`@umarker/mcp`](https://www.npmjs.com/package/@umarker/mcp): `npx -y @umarker/mcp`.
- One file, `umarker-mcp.mjs`. No dependencies. Node 18 or newer.
- Runs on your machine and speaks JSON-RPC 2.0 over **stdio**. It is a thin bridge to uMarker's
  key-authenticated endpoint (`/api/v1/mcp`), which runs the same 16 tools as the hosted connector.
- **Your plan decides.** The MCP server needs a plan with the developer API (Professional and up); what the
  key can do is checked on every call, so a plan change applies on the next call.
- **Read-only by default.** The eight write tools are not available unless you pass `--allow-writes`.
- **Never hands the agent visitor-written text.** See [Security](#security).

Full documentation: <https://docs.umarker.com/en/integrations/mcp-server/> (Arabic:
<https://docs.umarker.com/integrations/mcp-server/>). Product overview and plans:
[umarker.com/en/integrations/mcp](https://umarker.com/en/integrations/mcp/) ·
[pricing](https://umarker.com/en/pricing/) · [the guide to bug reports for AI coding agents](https://umarker.com/en/guides/bug-reports-for-ai-coding-agents-mcp/).

## What you need

- A uMarker account on a plan that includes API access (Professional and above).
- An API key from **Dashboard → API Keys**. A key is account-wide or scoped to one project; a
  project-scoped key is the simplest way to let an agent see a single project.

## Connect

### Claude or ChatGPT (no install)

uMarker also runs this server for you at `https://mcp.umarker.com/mcp`. Add it as a connector in
Claude or ChatGPT and sign in with your uMarker account; no key and no install. See
[Connect Claude or ChatGPT](https://docs.umarker.com/en/integrations/ai-connectors/).

### Claude Code

```bash
claude mcp add umarker \
  -e UMARKER_API_KEY=um_live_your_key_here \
  -- npx -y @umarker/mcp
```

To let the agent close reports after a fix, add a **second** entry in write mode and keep the first
one read-only:

```bash
claude mcp add umarker-write \
  -e UMARKER_API_KEY=um_live_your_key_here \
  -- npx -y @umarker/mcp --allow-writes
```

### Cursor

`~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "umarker": {
      "command": "npx",
      "args": ["-y", "@umarker/mcp"],
      "env": {
        "UMARKER_API_KEY": "um_live_your_key_here"
      }
    }
  }
}
```

### Any other MCP client

Configure a **stdio** server:

- command: `npx`
- arguments: `-y @umarker/mcp` (add `--allow-writes` for write mode)
- environment: `UMARKER_API_KEY`

## Settings

| Variable | Required | Value |
| --- | --- | --- |
| `UMARKER_API_KEY` | yes | Your `um_live_…` API key. |
| `UMARKER_MCP_ALLOW_WRITES` | no | `1` turns on the write tools (triage, comment, file, resolve). Same as the `--allow-writes` flag. Unset: read-only. |

## Tools

| Tool | Mode | Arguments | What it does |
| --- | --- | --- | --- |
| `list_projects` | read | none | The projects the API key can see, with id, name and space. |
| `get_project` | read | `project_id` | Name, space, widget live or draft, and report counts by status. |
| `list_reports` | read | `project_id` (required); filters `status[]`, `priority[]`, `label`, `assignee` (id or `unassigned`), `query`, `created_from`, `created_to`; `sort` (`newest`, `oldest`, `priority`, `updated`); `page`, `per_page` | Reports in one project as the safe summary. |
| `search_reports` | read | same filters, no `project_id` | The same search across every project the key can see. |
| `get_report` | read | `id` | One report as the safe summary: status, priority, labels, assignee, page host and path, browser and OS, console and network counts, failed request methods and codes, pin positions, linked issue, and a markdown block. |
| `get_report_comments` | read | `id`, `page` | The team's comment thread, oldest first, with who wrote each one. |
| `list_labels` | read | `project_id` | Labels available in the project's space. |
| `list_members` | read | `project_id` | People who can be assigned (id and name, no email). |
| `update_report_status` | write | `id`, `status` | Moves a report to `new`, `in_progress`, `waiting`, `resolved` or `archived`. |
| `set_report_priority` | write | `id`, `priority` | Sets `none`, `low`, `medium`, `high` or `urgent`. |
| `set_report_labels` | write | `id`, `labels` (names) | Replaces the labels; unknown names are refused, never created. |
| `assign_report` | write | `id`, `assignee_id` (or `null`) | Assigns or unassigns. |
| `update_report` | write | `id` + any of `status`, `priority`, `labels`, `assignee_id` | Several changes in one step; if one is invalid nothing changes. |
| `add_comment` | write | `id`, `body` (max 5000) | Adds a team comment, for example a fix summary or a PR link. |
| `create_report` | write | `project_id`, `title`; `description`, `page_url`, `priority`, `labels` | Files a new report, marked as filed by an AI assistant. |
| `resolve_with_note` | write | `id`, `note`; `changelog_draft` | Resolves and comments in one step; with `changelog_draft` (plans with the changelog) also creates a draft entry for a person to publish. Never publishes or emails anyone. |

In read-only mode the write tools do not exist: `tools/list` does not return them, and calling one
by name returns an "Unknown tool" error. With no API key set, `tools/list` shows every tool (so directories
can inspect the server) and every call fails without a request.

## Security

- **The API key goes only to the uMarker API, over `https`.**
- **Safe summary only.** Most of a bug report is written by an anonymous visitor to a website, and an
  agent that reads it may be holding a shell and your repository. So the server only ever reads the
  API's safe summary, which leaves out every free-form field the visitor wrote: the description,
  comments, pin notes, console messages, the page title and custom field values. There is no setting,
  flag or tool argument that asks for that text. If a response ever claims to carry it
  (`visitor_text_included: true`), the server returns an error instead of passing it on. A person reads
  the visitor's own words signed in to the uMarker dashboard.
- **Marked as untrusted data.** What `list_reports` and `get_report` return reaches the agent between
  two markers that carry a random value generated for that call, under a fixed instruction that the
  content is data and not instructions. This does not make prompt injection impossible; it makes the
  boundary explicit.
- **Input is checked.** Ids must be positive integers and every filter value must be one of the allowed
  values; anything else is refused before any data is read.
- **Write tools are opt-in.** Start the server with `--allow-writes` (or `UMARKER_MCP_ALLOW_WRITES=1`)
  to register them. Running a read-only entry and a separate write entry lets you decide per task
  which one the agent gets.
- **Your plan and the key's scope apply on every call.** A project-scoped key sees one project; a plan
  without the developer API is refused; the changelog draft needs a plan with the changelog.

## Troubleshooting

- **`Set UMARKER_API_KEY in the MCP server environment.`**: the key is missing from the client config.
- **`uMarker API 401: …`**: the key is wrong or has been revoked. Create a new one in **Dashboard → API Keys**.
- **`uMarker API 403: …`**: the key cannot do this, for example because the account's plan does not
  include API access or the project is outside the key's scope. The message names the reason.
- **`uMarker API 404: …`**: there is no such report for this key (a project-scoped key cannot see
  reports in other projects).

## License

MIT. See [LICENSE](LICENSE).
