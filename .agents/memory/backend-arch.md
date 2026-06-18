---
name: ElhamChat backend architecture
description: How the frontend and backend are wired together in this Expo+Express project
---

# Backend Architecture

## Setup
- **Backend**: `backend/server.js` — Express + Socket.io + pg (PostgreSQL) on port 3001
- **Frontend**: Expo Metro dev server on port 18115 (→ external port 80 via .replit)
- **Database**: Replit managed PostgreSQL via DATABASE_URL secret

## Key Decision: Metro Proxy
`metro.config.js` uses `config.server.enhanceMiddleware` + `http-proxy-middleware` to forward all `/api/*` requests to `http://localhost:3001`. This means:
- No CORS issues (same origin for the Expo web app)
- No need to expose port 3001 externally
- `EXPO_PUBLIC_DOMAIN=$REPLIT_DEV_DOMAIN` works as-is

**Why:** Expo web app cannot easily reach a different domain for API calls without CORS headers. Proxying through Metro avoids this entirely.

**How to apply:** If moving to production build, you'll need a real reverse proxy (nginx/Caddy) to replicate this behavior.

## Socket.io
- Backend listens on `/api/socket.io` path
- SocketContext.tsx uses `transports: ["polling"]` on web (Platform.OS === "web") to avoid WebSocket proxy complexity through Metro
- Native (iOS/Android) uses `["polling", "websocket"]`

## better-sqlite3 NOT usable
- Native node module fails to compile in Replit (no node-gyp / python-headers)
- Always use `pg` (PostgreSQL) for the backend database
