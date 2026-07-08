# Runbook — Oncall Roster

How to install, run, and exercise the app locally. See
[BUILD_PLAN.md](BUILD_PLAN.md) for architecture and implementation status.

## Prerequisites

- Node.js 20+ (repo tested with Node 26)
- npm

## Install

```bash
npm install
```

## Run server + client together (quickstart)

Two separate processes, in two terminals — the API and the `web/`
frontend are independent npm packages (see §12.2 of BUILD_PLAN.md) and
each needs its own `npm install` the first time.

```bash
# terminal 1 — API, pre-seeded with 3 demo teams (repo root)
npm install
npm run seed

# terminal 2 — frontend (web/)
cd web
npm install
npm run dev
```

Then open **http://localhost:5173**. The UI talks to the API on
`http://localhost:3000` automatically (CORS is open by default — see
below). Use the top toggle to switch between **By Team** (grid calendar),
**By Engineer** (search by username), and **PTO & Swaps**.

Swap `npm run seed` for plain `npm run dev` in terminal 1 if you'd rather
start from an empty API and create teams/engineers yourself through the UI
or curl.

## Run the dev server

```bash
npm run dev
```

Starts the API on `http://localhost:3000` (override with `PORT=xxxx npm run dev`).
Data is in-memory and resets every time the process restarts.

## Run with demo data pre-loaded

```bash
npm run seed
```

Since the in-memory store lives inside one process, seeding a *separate*
`npm run dev` process wouldn't share any data with it. Instead `npm run seed`
builds its own context, creates 3 teams (5-8 engineers each) with a 90-day
schedule already generated, and starts the server on that pre-seeded data —
use this instead of `npm run dev` when you want something to immediately
poke at. It prints the created team ids and names on startup; `GET /teams`
also lists them.

## Build / typecheck

```bash
npm run build       # tsc -> dist/src, dist/scripts, dist/test
npm start           # node dist/src/index.js (run the build output)
npx tsc --noEmit    # typecheck only, no output
```

## Tests

```bash
npm test
```

Runs the vitest suite (`test/*.test.ts`): `scheduling.service.test.ts`
(fairness, PTO exclusion, continuity, and — as of Phase 8 — the
per-engineer multi-team schedule), `pto.service.test.ts` (conflict
detection), `swap.service.test.ts` (suggestion ranking, accept/reject
lifecycle, two regression tests — see BUILD_PLAN.md Phase 4), and
`api.e2e.test.ts` (full HTTP happy path via supertest). 29 tests total.

## CORS

The API allows cross-origin requests by default (`origin: "*"`) so the
`web/` dev server (a different port) can call it directly. Lock it down
with:

```bash
CORS_ORIGIN=http://localhost:5173 npm run dev
```

## Frontend (web/) reference

For running it alongside the API, see the quickstart above. A few more
details on the `web/` package itself:

```bash
cd web
npm run build       # tsc -b && vite build -> web/dist
npm test            # vitest run — day-expansion / calendar-grid logic
```

Point it at a different API origin with `VITE_API_BASE_URL` (defaults to
`http://localhost:3000`). The UI has three views (toggle at the top): **By
Team** (search a team, see a month grid calendar of its primary/secondary
oncall per day), **By Engineer** (search an engineer by name/email, see
their upcoming shifts across every team they're on), and **PTO & Swaps**
(register PTO, see ranked swap suggestions on conflict, propose and
accept/reject swaps).

## Implemented API (Phases 0-8 — the full §7 surface)

```bash
# --- engineers & teams ---

curl -X POST localhost:3000/engineers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Alice","email":"alice@x.com"}'

curl -X POST localhost:3000/teams \
  -H 'Content-Type: application/json' \
  -d '{"name":"Payments"}'

curl -X POST localhost:3000/teams/<teamId>/members \
  -H 'Content-Type: application/json' \
  -d '{"engineerId":"<engineerId>"}'

curl "localhost:3000/teams?query=pay"     # case-insensitive substring search
curl localhost:3000/teams
curl localhost:3000/engineers
curl localhost:3000/teams/<teamId>
curl localhost:3000/engineers/<engineerId>

# --- oncall scheduling ---

# generate a fair oncall schedule for a team (needs >=2 members added first)
curl -X POST localhost:3000/teams/<teamId>/oncall/generate \
  -H 'Content-Type: application/json' \
  -d '{"horizonDays":90,"from":"2026-01-01T00:00:00.000Z"}'

curl "localhost:3000/teams/<teamId>/oncall/current"   # optional ?at=<ISO date>, defaults to now
curl "localhost:3000/teams/<teamId>/oncall/schedule?from=2026-01-01T00:00:00.000Z&to=2026-02-01T00:00:00.000Z"

# this engineer's oncall shifts across every team they belong to, each
# tagged { role: "primary" | "secondary" } — optional ?from=&to=
curl "localhost:3000/engineers/<engineerId>/oncall/schedule"

# --- PTO ---

curl -X POST localhost:3000/pto \
  -H 'Content-Type: application/json' \
  -d '{"engineerId":"<engineerId>","startDate":"2026-01-01T00:00:00.000Z","endDate":"2026-01-08T00:00:00.000Z","status":"approved"}'
# -> { "pto": {...}, "conflictingSlots": [...] }  (empty array if no conflict)

curl "localhost:3000/engineers/<engineerId>/pto"

# --- swaps ---

curl "localhost:3000/pto/<ptoId>/swap-suggestions"   # up to 5 ranked candidates

curl -X POST localhost:3000/swap-requests \
  -H 'Content-Type: application/json' \
  -d '{"teamId":"<teamId>","rotationSlotId":"<slotId>","requestingEngineerId":"<engineerId>","reason":"PTO conflict","candidateEngineerId":"<candidateId>"}'

curl -X POST localhost:3000/swap-requests/<swapRequestId>/accept
curl -X POST localhost:3000/swap-requests/<swapRequestId>/reject
```

### Errors

Every error response has the shape:

```json
{ "error": { "message": "...", "code": "NOT_FOUND" | "BAD_REQUEST" | "INTERNAL_ERROR" } }
```

`404`/`NOT_FOUND` for missing resources (team, engineer, PTO, swap request,
rotation slot). `400`/`BAD_REQUEST` for request-body validation failures
(bad email, PTO end before start, missing required fields), business-rule
violations (fewer than 2 team members, candidate already on the slot,
accepting a non-proposed swap), and malformed JSON bodies. `500`/`INTERNAL_ERROR`
for anything unexpected (also logged server-side).

## Stopping the server(s)

`Ctrl+C` in each foreground terminal, or if started in the background:

```bash
pkill -f "tsx src/index.ts"    # npm run dev (API)
pkill -f "tsx scripts/seed.ts" # npm run seed (API, pre-seeded)
pkill -f "vite"                # npm run dev inside web/ (frontend)
```

## Troubleshooting

- **Port already in use**: run with a different port —
  `PORT=3001 npm run dev` (or `PORT=3001 npm run seed`) for the API, or
  `npm run dev -- --port 5174` inside `web/` for the frontend.
- **Frontend can't reach the API** (network errors in the browser
  console): confirm the API is actually running first — the quickstart
  above starts it in terminal 1 before the frontend in terminal 2. If the
  API is on a non-default port, set `VITE_API_BASE_URL` (e.g.
  `VITE_API_BASE_URL=http://localhost:3001 npm run dev` inside `web/`) to
  match.
- **Stale data mid-session**: the in-memory store only resets on process
  restart; stop and re-run to get a clean slate.
