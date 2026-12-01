# Contributing to the uMarker MCP server

## Development

```bash
node test/mcp.test.cjs
```

The test starts the server against a mock API and drives it over stdio.

## Publishing

For the maintainer.

1. Bump the version in `package.json`, `server.json` (twice) and `VERSION` in `umarker-mcp.mjs` (the test
   holds them equal), then `npm publish` from this folder (`publishConfig.access` is `public`; the
   `@umarker` npm organisation's 2FA is required).
2. The README is what npm shows, so a README change needs a version bump to reach npmjs.com.
3. `mcp-publisher login github --token "$(gh auth token)"` as an owner of the `umarker` GitHub organisation
   (the browser login cannot claim the org namespace), then `mcp-publisher publish`. `server.json` is the registry entry; its `name` must stay equal to
   `mcpName` in `package.json`, and both versions must match the published npm version.
