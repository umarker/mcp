# Runs the uMarker MCP server over stdio. Set UMARKER_URL and UMARKER_API_KEY at run time; no secrets are baked in.
FROM node:22-alpine
WORKDIR /app
COPY package.json umarker-mcp.mjs server.json ./
USER node
ENTRYPOINT ["node", "umarker-mcp.mjs"]
