# uMarker MCP server

<!--
  STATUS (2026-11-30): published on npm as @umarker/mcp (0.1.0 first). Install with `npx -y @umarker/mcp`.
  Not yet in the MCP registry (see "Publishing", step 3).
-->

An [MCP](https://modelcontextprotocol.io) server for [uMarker](https://umarker.com), the visual feedback
and bug reporting tool. It lets an AI coding agent (Claude Code, Cursor, or any MCP client) list the bug
reports in a uMarker project and read one as a **safe summary**, and, only if you switch it on, move a
report to a new status or leave a comment on it.

- On npm as [`@umarker/mcp`](https://www.npmjs.com/package/@umarker/mcp): `npx -y @umarker/mcp`.
- One file, `umarker-mcp.mjs`. No dependencies. Node 18 or newer.
- Runs on your machine and speaks JSON-RPC 2.0 over **stdio**. It is a thin wrapper around uMarker's
  key-authenticated REST API (`/api/v1`).
- **Read-only by default.** The two write tools are not registered unless you pass `--allow-writes`.
- **Never hands the agent visitor-written text.** See [Security](#security).

Full documentation: <https://docs.umarker.com/en/integrations/mcp-server/> (Arabic:
<https://docs.umarker.com/integrations/mcp-server/>).

## What you need

- A uMarker account on a plan that includes API access (Professional and above), and an API key from
  **Dashboard → API Keys**. A key is account-wide or scoped to one project; a project-scoped key is the
  simplest way to let an agent see a single project.
- Node.js 18 or newer.

## Configuration

| Variable | Required | Value |
| --- | --- | --- |
| `UMARKER_URL` | yes | The base URL of the uMarker **API**, e.g. `https://api.umarker.com`. Not the dashboard's address. The server appends `/api/v1` itself. Must be `https`; plain `http` is accepted for `localhost`, `127.0.0.1` and `[::1]` only. |
| `UMARKER_API_KEY` | yes | An `um_live_…` API key. Sent as `Authorization: Bearer …` on every request. |
| `UMARKER_MCP_ALLOW_WRITES` | no | `1` registers the write tools. Same as the `--allow-writes` flag. Unset: read-only. |

There are no other settings.

## Install

### Claude Code

```bash
claude mcp add umarker \
  -e UMARKER_URL=https://api.umarker.com \
  -e UMARKER_API_KEY=um_live_your_key_here \
  -- npx -y @umarker/mcp
```

To let the agent close reports after a fix, add a **second** entry in write mode and keep the first
one read-only:

```bash
claude mcp add umarker-write \
  -e UMARKER_URL=https://api.umarker.com \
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
        "UMARKER_URL": "https://api.umarker.com",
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
- environment: `UMARKER_URL`, `UMARKER_API_KEY`

### Running a local copy instead

`npx -y @umarker/mcp` downloads the package on first use. To keep a pinned copy, `npm pack @umarker/mcp`
gives you the tarball; the server is the single file `umarker-mcp.mjs` inside it, which runs as
`node /path/to/umarker-mcp.mjs` with the same arguments and environment.

## Tools

| Tool | Mode | Arguments | What it does |
| --- | --- | --- | --- |
| `list_projects` | read | none | The projects the API key can see. Use it to find a project id. |
| `list_reports` | read | `project_id` (required), `per_page` (default 25, cap 100), `page` | Reports in a project, newest first, as the safe summary. |
| `get_report` | read | `id` (required) | One report as the safe summary: status, priority, labels, the page host and path, browser and OS, counts of console messages and failed requests, failed request methods and status codes, pin positions, any linked issue, and a ready-to-use markdown block. |
| `update_report_status` | write | `id`, `status` | Moves a report to `new`, `in_progress`, `waiting`, `resolved` or `archived`. Registered only in write mode. |
| `add_comment` | write | `id`, `body` (max 5000 characters) | Adds a comment to a report, for example a summary of the fix or a PR link. Registered only in write mode. |

In read-only mode the two write tools do not exist: `tools/list` does not return them, and calling one
by name returns an "Unknown tool" error.

## Security

- **The API key leaves your machine only towards `UMARKER_URL`.** The server refuses to make any
  request if that URL is not `https` (except for a server on your own machine), because the key is sent
  with every request.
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
- **Ids are checked.** `id`, `project_id`, `per_page` and `page` must be positive integers; anything
  else is refused before a request is made.
- **Write tools are opt-in.** Start the server with `--allow-writes` (or `UMARKER_MCP_ALLOW_WRITES=1`)
  to register them. Running a read-only entry and a separate write entry lets you decide per task
  which one the agent gets.
- The key's own scope and your plan still apply: the server can do nothing the key cannot do through
  the REST API.

## Troubleshooting

- **Every call comes back empty (`{}`)**: `UMARKER_URL` is probably pointing at the dashboard instead
  of the API host.
- **`Set UMARKER_URL and UMARKER_API_KEY in the MCP server environment.`**: one of the two is missing.
- **`uMarker API 401: …`**: the key is missing, wrong or revoked.
- **`uMarker API 403: …`**: the API refused the key for this request, for example because the account's
  plan does not include API access or the project is outside the key's scope. The message after the
  status code is the API's own and names the reason.
- **`uMarker API 404: …`**: there is no such report for this key (a project-scoped key cannot see
  reports in other projects).

## Development

```bash
node test/mcp.test.cjs
```

The test starts the server against a mock API and drives it over stdio. Checked out inside the uMarker
monorepo (as its `mcp/` submodule) it also holds the `status` enum to the API's; standalone that one check is skipped.

## Publishing

For the maintainer.

1. Bump the version in `package.json`, `server.json` (twice) and `VERSION` in `umarker-mcp.mjs` (the test
   holds them equal), then `npm publish` from this folder (`publishConfig.access` is `public`; the
   `@umarker` npm organisation's 2FA is required).
2. The README is what npm shows, so a README change needs a version bump to reach npmjs.com.
3. `mcp-publisher login github --token "$(gh auth token)"` as an owner of the `umarker` GitHub organisation
   (the browser login cannot claim the org namespace), then `mcp-publisher publish`. `server.json` is the registry entry; its `name` must stay equal to
   `mcpName` in `package.json`, and both versions must match the published npm version.

## License

MIT. See [LICENSE](LICENSE).
