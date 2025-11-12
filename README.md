
# Real-Time Analytics Dashboard (Demo)

This repository contains a minimal, functional demo of a real-time analytics dashboard:
- Node.js server (Express + Socket.io) for ingestion, rolling windows, and broadcast
- React client (Chart.js) rendering live-updating chart
- MongoDB persistence
- Synthetic load generator

## Quick start (local, without Docker)
Requirements: Node 18+, npm, MongoDB (or use docker-compose)

1. Start MongoDB (default expects at mongodb://localhost:27017)
2. Server:
   ```
   cd server
   npm install
   npm start
   ```
3. Client:
   ```
   cd client
   npm install
   npm start
   # open http://localhost:3000
   ```
4. Generate load:
   ```
   node ../loadgen.js
   ```

## With Docker Compose
A basic `docker-compose.yml` is included to bring up Mongo and the server for demo.

## Features implemented (minimal)
- WebSocket ingestion with REST fallback
- Rolling windows (1s/5s/60s) computed in-memory and compacted/persisted
- Delta broadcasts to dashboards
- JWT-protected sockets/REST (demo secret)
- Basic rate-limiting and payload-size protections
- Replay-on-reconnect (request-replay)
- Load generator for E2E demo

This is intentionally a compact starter implementation for a college practical. See inline comments in server/index.js for areas to expand (Redis for idempotency, persistent jobs, improved clock-skew handling, tests).
