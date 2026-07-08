# Oncall Roster — Build Plan

## 1. Overview

A service that lets teams manage oncall rotations for their engineers. Each
team has a primary and secondary oncall at any time; when the primary's
shift ends, the former secondary is promoted to primary and a new secondary
is chosen. Engineers can register PTO; if PTO overlaps a scheduled oncall
shift, the system detects the conflict and suggests up to 5 swap candidates,
ranked by whoever has the **most recent** oncall shift ending after the
requester's PTO ends (i.e. the person "next due" is least preferred; someone
who just came off oncall and is due again soonest is most preferred — see
§6.2 for the precise ranking rule). Scheduling is auto-generated with a
fairness algorithm that balances total oncall load per engineer over time.

Ships as an **in-memory** implementation behind repository interfaces, so
swapping to Postgres/any real DB later is a matter of writing a new adapter,
not rewriting business logic.

See [RUNBOOK.md](RUNBOOK.md) for install/run instructions and example requests.

## 2. Goals / Non-Goals

**Goals**
- Team CRUD + membership management.
- Rotation configuration (shift length, rotation order) per team.
- Auto-scheduling of primary/secondary oncall with fairness guarantees.
- PTO registration with automatic conflict detection against the schedule.
- Swap suggestion engine (≤5 ranked candidates) when PTO conflicts with oncall.
- Swap execution (apply a suggested or manual swap, primary/secondary aware).
- Search: find a team, see who's currently primary/secondary oncall.
- Mock HTTP server exposing all of the above, backed by in-memory stores.
- Clean persistence boundary so the in-memory layer can be swapped for a
  real DB without touching services/routes.

**Non-goals (for this phase)**
- Auth/authz (stub with a header-based fake user for now).
- Notifications (Slack/email/PagerDuty integration) — out of scope, but the
  swap/schedule events are designed to be easy to hook into later.
- Per-team custom week-start days or arbitrary timezones beyond the default
  — see the Phase 13 amendment in §10 for the one timezone rule that *is*
  in scope: shifts are calendar-week-aligned to Mon 00:00-Sun 23:59:59 in
  Pacific time (`America/Los_Angeles`, DST-aware). ~~Multi-timezone shift
  boundary precision (use UTC day boundaries initially)~~ — superseded by
  Phase 13; UTC-midnight boundaries were the Phase 0-2 placeholder and are
  no longer correct once Pacific-time alignment is required.
- Persistent storage (explicitly deferred — see §8).

## 3. Domain Model

```
Team
 - id, name, description
 - rotationConfig: { shiftLengthDays, timezone }
   // timezone is an IANA zone name (default "America/Los_Angeles"), not a
   // fixed UTC offset — see §10 Phase 13 for why: DST-aware wall-clock
   // arithmetic is required to keep shift boundaries pinned to local
   // Mon 00:00 / Sun 23:59:59 year-round.
 - memberIds: EngineerId[]

Engineer
 - id, name, email
 - teamIds: TeamId[]

RotationSlot (one per team, ongoing sequence)
 - teamId
 - startDate, endDate           // one shift period
 - primaryEngineerId
 - secondaryEngineerId

PTO
 - id, engineerId, startDate, endDate, status (pending/approved)

SwapRequest
 - id, teamId, rotationSlotId, requestingEngineerId
 - reason (e.g. "PTO conflict")
 - candidateEngineerId (chosen suggestion or manual pick)
 - status: proposed | accepted | rejected | applied

FairnessLedger (derived, not stored directly)
 - per engineer: total oncall days assigned (all-time and trailing window)
   used as the scheduling weight.
```

Relationships: Team 1—N Engineer (via membership), Team 1—N RotationSlot
(time-ordered sequence), Engineer 1—N PTO, RotationSlot 1—N SwapRequest.

## 4. Architecture

See [`docs/architecture.svg`](docs/architecture.svg) for the diagram.

Layered, hexagonal-ish design:

```
HTTP Layer (mock server)
   → Controllers/Routes (thin, validation only)
      → Service Layer (business logic: fairness, swap ranking, conflict detection)
         → Repository Interfaces (TeamRepo, EngineerRepo, RotationRepo, PTORepo, SwapRepo)
            → In-Memory Adapters (current implementation)
            → [future] SQL/Prisma Adapters (drop-in replacement)
```

Key rule: **services never import a concrete repository implementation
directly** — they receive repository interfaces via constructor injection.
A `createInMemoryContext()` factory wires concrete in-memory repos into the
services today; a future `createPostgresContext()` wires DB-backed repos
into the *same* service classes with zero service-code changes.

## 5. Repository Interfaces (swap boundary)

```ts
interface TeamRepository {
  create(team: NewTeam): Promise<Team>;
  getById(id: string): Promise<Team | null>;
  search(query: string): Promise<Team[]>;
  addMember(teamId: string, engineerId: string): Promise<void>;
  list(): Promise<Team[]>;
}

interface EngineerRepository {
  create(engineer: NewEngineer): Promise<Engineer>;
  getById(id: string): Promise<Engineer | null>;
  list(): Promise<Engineer[]>;
}

interface RotationRepository {
  getSlotsForTeam(teamId: string, range?: DateRange): Promise<RotationSlot[]>;
  getCurrentSlot(teamId: string, atDate: Date): Promise<RotationSlot | null>;
  saveSlots(teamId: string, slots: RotationSlot[]): Promise<void>;
  updateSlot(slotId: string, patch: Partial<RotationSlot>): Promise<RotationSlot>;
}

interface PTORepository {
  create(pto: NewPTO): Promise<PTO>;
  getForEngineer(engineerId: string): Promise<PTO[]>;
  overlapping(engineerId: string, range: DateRange): Promise<PTO[]>;
}

interface SwapRepository {
  create(req: NewSwapRequest): Promise<SwapRequest>;
  updateStatus(id: string, status: SwapStatus): Promise<SwapRequest>;
  getById(id: string): Promise<SwapRequest | null>;
}
```

Every method is `async` from day one — even the in-memory adapters return
resolved Promises — so no calling code changes shape when the adapter
becomes a real DB call.

## 6. Core Algorithms

### 6.1 Fair Auto-Scheduling

Input: team roster, rotation config (shift length), horizon (e.g. next 90
days), each engineer's historical oncall day count (from FairnessLedger)
and *known future PTO*.

Algorithm (greedy weighted round-robin):
1. Compute `load[engineer] = total oncall days assigned in trailing 6 months`.
2. **Determine slot boundaries** (amended in §10 Phase 13): the first slot
   starts at local **Monday 00:00:00** in the team's `rotationConfig.timezone`
   (default `America/Los_Angeles`) on or before the requested `from` date,
   and each slot ends at local Monday 00:00:00 exactly one calendar week
   later (i.e. covers through **Sunday 23:59:59.999** local time). These
   boundaries are computed via timezone-aware wall-clock arithmetic ("what
   UTC instant is next Monday midnight in this zone"), **not** a fixed
   `7 * 24h` offset — during a US DST transition week the wall-clock week
   is still Monday-Sunday, but its actual UTC duration is 167h or 169h, not
   168h. This only applies to the default 7-day shift length; other
   `shiftLengthDays` values still align to local midnight but not
   specifically to Monday.
3. For each upcoming shift slot in chronological order:
   - Filter out engineers with approved PTO overlapping the slot.
   - Pick the eligible engineer with the **lowest** `load`; tie-break by
     whoever was oncall longest ago.
   - Assign as primary; repeat filter+pick (excluding the new primary) to
     assign secondary.
   - Increment `load` for both by the shift's actual day count (not
     necessarily exactly `shiftLengthDays`, per the DST note above) so the
     next iteration sees updated weights (keeps assignment fair across the
     whole horizon, not just against historical data).
4. Persist generated slots via `RotationRepository.saveSlots`.

This guarantees no one is double-booked over PTO, spreads load as evenly as
integer shift-lengths allow, and — as of Phase 13 — keeps every shift's
wall-clock boundary pinned to Mon 00:00-Sun 23:59:59 Pacific time regardless
of what instant `generateSchedule` is actually called at (fixing the "today
shows Unscheduled" artifact observed during Phase 10 verification, which was
caused by anchoring slot 0 to the exact call timestamp instead of a clean
boundary).

### 6.2 Swap Suggestion Ranking (≤5 candidates)

Triggered when a new/updated PTO overlaps an engineer's assigned
primary/secondary slot.

1. Find the conflicting `RotationSlot`.
2. Build the candidate pool: all other team members **not** on PTO during
   that slot, excluding the requester.
3. For each candidate, find their **next rotation slot whose start date is
   after the requester's PTO end date** — i.e. the shift where they'd
   naturally rotate on soonest following the requester's return.
4. Sort ascending by that next-slot start date (soonest-upcoming-oncall
   first) — the intuition: someone about to be oncall again anyway is a
   lower-disruption swap than someone whose next shift is far away, since
   the swap just reshuffles order rather than adding a shift to someone
   who wasn't expecting one soon.
5. Return the top 5. Fall back to fairness `load` ascending as a
   tie-breaker, then engineer id for determinism.
6. Each suggestion is exposed as a `SwapRequest` in `proposed` state; the
   requester (or team lead) accepts one, which flips the primary/secondary
   assignment on the slot and marks the request `applied`.

### 6.3 Primary → Secondary Promotion

When a rotation slot ends, the *next* slot's primary is set to the
*current* slot's secondary (continuity rule), and a new secondary is chosen
by the fairness algorithm (§6.1 step 2) from the remaining eligible pool.
This is computed at generation time (§6.1), not as a separate runtime step,
but is re-validated whenever a swap is applied to keep the "secondary
becomes next primary" invariant intact — a swap on slot N regenerates the
primary pointer for slot N+1 as a side effect.

## 7. Mock Server — API Surface

Framework: lightweight Node HTTP (Express) — swappable, not load-bearing.

```
POST   /engineers                    register engineer
GET    /engineers/:id

POST   /teams                        register team
GET    /teams/:id
GET    /teams?query=...              search teams by name
POST   /teams/:id/members             add engineer to team

GET    /teams/:id/oncall/current     current primary + secondary
GET    /teams/:id/oncall/schedule    upcoming schedule (paginated by date range)
POST   /teams/:id/oncall/generate    run auto-scheduler for a horizon

GET    /engineers/:id/oncall/schedule  this engineer's oncall shifts across
                                        every team they belong to (optional
                                        ?from=&to=), each entry tagged with
                                        role: "primary" | "secondary" — added
                                        in Phase 8 to power the UI's
                                        filter-by-username view (§12)

POST   /pto                          register PTO (triggers conflict check)
GET    /engineers/:id/pto

GET    /pto/:id/swap-suggestions     up to 5 ranked candidates (also
                                      auto-computed on PTO creation if
                                      conflict detected)
POST   /swap-requests                create a swap request (from a
                                      suggestion or manual candidate)
POST   /swap-requests/:id/accept     apply the swap
POST   /swap-requests/:id/reject
```

All handlers are thin: parse/validate → call service → serialize. No
business logic in route handlers.

## 8. In-Memory DB → Real DB Migration Path

- In-memory adapters store data in `Map<string, T>` inside a singleton
  `InMemoryStore`, seeded fresh per process (a `reset()` method supports
  test isolation).
- Because all repository methods are async and return plain serializable
  DTOs (no ORM-specific objects leak past the repository boundary),
  swapping in Prisma/Drizzle/raw SQL later means:
  1. Implement the same repository interfaces against real tables.
  2. Swap the factory (`createInMemoryContext` → `createPostgresContext`)
     in the server bootstrap.
  3. No changes to services, routes, or algorithms.
- Recommended real-DB target when the time comes: Postgres via Prisma,
  given the relational nature of Team/Engineer/RotationSlot/PTO.

## 9. Project Structure

```
oncall-roster/
  docs/
    architecture.svg
  scripts/
    seed.ts              # builds its own context + starts a pre-seeded server
  src/
    errors.ts            # NotFoundError, BadRequestError — shared error taxonomy
    domain/
      types.ts           # Team, Engineer, RotationSlot, PTO, SwapRequest, DateRange
    repositories/
      interfaces.ts
      in-memory/
        store.ts
        team.repo.ts
        engineer.repo.ts
        rotation.repo.ts
        pto.repo.ts
        swap.repo.ts
    services/
      scheduling.service.ts   # §6.1, §6.3; gains getScheduleForEngineer in Phase 8
      swap.service.ts         # §6.2, §6.3
      team.service.ts
      engineer.service.ts
      pto.service.ts
    api/
      server.ts            # mounts routes + the central error-handling middleware
      schemas.ts           # zod request-body schemas
      validate.ts          # validateBody(schema) middleware
      context.ts           # createInMemoryContext() DI wiring
      routes/
        teams.routes.ts
        engineers.routes.ts    # gains GET /engineers/:id/oncall/schedule in Phase 8
        oncall.routes.ts
        pto.routes.ts
        swap.routes.ts
    index.ts
  test/
    scheduling.service.test.ts
    pto.service.test.ts
    swap.service.test.ts
    api.e2e.test.ts
  vitest.config.ts        # scopes root `npm test` to test/**, excluding web/
  web/                    # Phase 9-12 — frontend, own package.json (Vite + React + TS)
    src/
      api/
        client.ts          # thin fetch wrapper + ApiError (§12.2)
        types.ts            # mirrors the backend domain types (dates as string)
        endpoints.ts         # one typed function per §7 route
      hooks/
        useEngineers.ts      # fetch-once + id->Engineer lookup map
        useTeams.ts           # fetch-once + id->Team lookup map
      utils/
        engineerColor.ts      # deterministic id -> HSL color
        calendar.ts            # pure day-expansion helpers (§12.4), unit-tested
        calendar.test.ts
      pages/
        TeamCalendarPage.tsx    # grid calendar view for a selected team (§12.4)
        EngineerSchedulePage.tsx # filter/view oncall shifts by username (§12.5)
        PtoAndSwapPage.tsx       # register PTO, view suggestions, act on swaps
      components/
        TeamSearch.tsx
        EngineerSearch.tsx
        CalendarGrid.tsx         # the reusable month-grid component (§12.4)
        ShiftCell.tsx            # single day cell: primary (top) + secondary (below)
      App.tsx                    # "By Team" / "By Engineer" / "PTO & Swaps" toggle
      App.css
      index.css
      main.tsx
    index.html
    package.json
    vite.config.ts          # includes the `test` block vitest reads for calendar.test.ts
    tsconfig.json
  BUILD_PLAN.md
  RUNBOOK.md
  package.json
  tsconfig.json
```

## 10. Implementation Steps (execute in this order)

Each phase is meant to be completed and verified before starting the next —
services in later phases import repositories/types from earlier phases, so
building out of order means stubbing things you'll immediately redo. Every
phase ends with a concrete verification you can actually run.

### Phase 0 — Scaffold ✅ DONE

- [x] `npm init -y`; set `"type": "module"` in `package.json`.
- [x] `npm install express uuid`
- [x] `npm install -D typescript tsx vitest supertest @types/express @types/node @types/supertest`
- [x] `tsconfig.json` — target ES2022, module NodeNext, strict true, outDir `dist`.
- [x] `package.json` scripts: `"dev": "tsx src/index.ts"`, `"build": "tsc"`,
      `"test": "vitest run"`, `"seed": "tsx scripts/seed.ts"`.
- [x] `src/domain/types.ts` — `Team`, `Engineer`, `RotationSlot`, `PTO`,
      `SwapRequest`, `DateRange`, plus `New*` input types (§3).
- [x] `src/repositories/interfaces.ts` — the five repository interfaces (§5).
- [x] `src/repositories/in-memory/store.ts` — `InMemoryStore` class wrapping
      one `Map<string, T>` per entity, plus `reset()`.
- [x] `src/repositories/in-memory/team.repo.ts`, `engineer.repo.ts`,
      `rotation.repo.ts`, `pto.repo.ts`, `swap.repo.ts` — each implements its
      interface against `InMemoryStore`, every method `async`.
- **Verify:** ✅ `npx tsc --noEmit` passes with zero errors.

### Phase 1 — Team & Engineer management ✅ DONE

- [x] `src/services/team.service.ts` — `createTeam`, `getTeam`, `searchTeams`,
      `addMember` (validates engineer exists before adding).
- [x] `src/services/engineer.service.ts` — `createEngineer`, `getEngineer`.
- [x] `src/api/context.ts` — `createInMemoryContext()`: instantiates the
      store, all repos, and all services; returns one object the routes
      pull from (this is the DI seam called out in §4).
- [x] `src/api/server.ts` — `createServer(context)` returning an Express
      app with JSON body parsing and route mounting.
- [x] `src/api/routes/teams.routes.ts`, `engineers.routes.ts` — thin
      handlers per §7.
- [x] `src/index.ts` — `createServer(createInMemoryContext()).listen(PORT)`.
- **Verify:** ✅ ran `npm run dev`, exercised create engineer → create team →
  add member → search → get-by-id → 404-on-missing via curl; all correct.
  See [RUNBOOK.md](RUNBOOK.md) for the exact commands.
- **Verify:** `npm run dev`, then:
  `curl -X POST :3000/engineers -d '{"name":"A","email":"a@x.com"}'`,
  `curl -X POST :3000/teams -d '{"name":"Payments"}'`,
  `curl :3000/teams?query=pay` — all return the expected JSON.

### Phase 2 — Fair auto-scheduling ✅ DONE

- [x] `src/services/scheduling.service.ts` — `generateSchedule(teamId, horizonDays, from?)`
      implementing §6.1 (load tracking seeded from any existing slots in the
      trailing 6-month window, PTO filter, greedy pick, load increment per
      iteration) **and** §6.3's continuity rule (each slot's primary is the
      previous slot's secondary unless that engineer has a PTO conflict, in
      which case it falls back to the fairness pick); `getCurrentSlot(teamId, atDate?)`;
      `getSchedule(teamId, range?)`.
- [x] `src/api/routes/oncall.routes.ts` — `GET current`, `GET schedule`,
      `POST generate` per §7. Mounted in `server.ts` alongside the teams router.
- [x] `src/api/context.ts` updated to wire `RotationRepository`, `PTORepository`,
      and `SchedulingService` (PTO repo is needed here, ahead of Phase 3, purely
      for the eligibility check inside scheduling).
- **Verify:** ✅ `test/scheduling.service.test.ts` (6 tests, all passing) covers
  load-balance, PTO exclusion, continuity promotion, continuity fallback on PTO
  conflict, and the two error paths (team not found, <2 members). Also verified
  live: seeded a team of 5 via curl/fetch, generated a 70-day/10-slot schedule,
  confirmed load landed at exactly 28 days per engineer (perfectly even), and
  confirmed `current`/`schedule`/404 responses.

### Phase 3 — PTO & conflict detection ✅ DONE

- [x] `src/services/pto.service.ts` — `registerPTO(input)`: persists the PTO,
      then checks every team the engineer belongs to via
      `RotationRepository.getSlotsForTeam` for slots where the engineer is
      primary/secondary and the slot overlaps; returns
      `{ pto, conflictingSlots }` (plural — an engineer can belong to
      multiple teams, or a long PTO can span more than one shift) so
      callers know whether to fetch swap suggestions next.
- [x] `src/api/routes/pto.routes.ts` — `POST /pto`, `GET /engineers/:id/pto`.
- **Verify:** ✅ `test/pto.service.test.ts` (5 tests) plus a live curl/fetch
  walkthrough — registered PTO for the engineer primary on slot0, confirmed
  `conflictingSlots` names that exact slot; confirmed no conflict for an
  out-of-range PTO.

### Phase 4 — Swap suggestions & execution ✅ DONE

- [x] `src/services/swap.service.ts`:
      - `getSuggestions(ptoId)` implementing §6.2 (candidate pool, next-slot
        lookup, sort, top-5 cap, fairness tie-break). **Candidate pool
        excludes both the requester and whoever already holds the other
        role on the conflicting slot** — see the regression note below.
      - `createSwapRequest(...)` (validates the requester is actually on the
        slot and the candidate isn't already on it), `acceptSwap(id)`
        (mutates the slot's primary/secondary per the swap, then re-applies
        the §6.3 continuity rule to the following slot), `rejectSwap(id)`,
        `getSwapRequestById(id)`.
- [x] `src/api/routes/swap.routes.ts` — routes per §7, plus
      `GET /pto/:id/swap-suggestions`.
- **Verify:** ✅ `test/swap.service.test.ts` (11 tests) + `test/api.e2e.test.ts`.
  Live walkthrough: fetched suggestions, accepted the top one, confirmed the
  slot's primary/secondary flipped and the next slot's primary followed the
  new secondary.
- **Bug found & fixed during verification:** the first live walkthrough
  produced a slot with the *same* engineer as both primary and secondary.
  Root cause: `getSuggestions` only excluded the requester, not the other
  role's current occupant, so the existing secondary could be "suggested"
  to replace the primary. Fixed by excluding both
  `conflictingSlot.primaryEngineerId` and `conflictingSlot.secondaryEngineerId`
  from the candidate pool, and added a matching defensive check in
  `createSwapRequest`. Both fixes are covered by regression tests in
  `test/swap.service.test.ts`.

### Phase 5 — Mock server polish ✅ DONE

- [x] Request validation via `zod` (`src/api/schemas.ts` + `src/api/validate.ts`,
      a `validateBody(schema)` middleware) on every route body that accepts
      one. A typed error taxonomy (`src/errors.ts`: `NotFoundError`,
      `BadRequestError`) replaced ad hoc `res.status(...)` calls and
      message-regex sniffing, so every error path — validation failures,
      not-found lookups, business-rule violations, malformed JSON, and truly
      unexpected errors — now flows through one handler in `server.ts`
      returning a consistent `{ error: { message, code } }` envelope
      (`NOT_FOUND` / `BAD_REQUEST` / `INTERNAL_ERROR`).
- [x] `scripts/seed.ts` — since the in-memory store is per-process, the seed
      script builds its own context, seeds 3 teams (5-8 engineers each) with
      a 90-day schedule, and starts the server on that pre-seeded context
      (rather than seeding a separately-running `npm run dev` process, which
      can't share memory with a second process).
- [x] Fixed a latent Phase 0 bug found while build-testing this phase:
      `package.json`'s `"main"` pointed at `dist/index.js`, but `rootDir: "."`
      (needed so `tsc` also covers `scripts/` and `test/`) actually emits to
      `dist/src/index.js`. Corrected `main` and added a `start` script.
- **Verify:** ✅ `npm run seed`, then exercised every endpoint in §7 by hand:
  happy paths, a bad-email validation 400, a PTO-end-before-start validation
  400, a malformed-JSON-body 400, and 404s for missing team/engineer — all
  consistent envelopes, no unhandled exceptions in the server log. Also
  confirmed `npm run build` produces a working `dist/src/index.js`.

### Phase 6 — Automated tests ✅ DONE

- [x] `test/scheduling.service.test.ts` — load-variance assertion, PTO never
      double-booked, deterministic tie-breaks. *(Done ahead of schedule in
      Phase 2, alongside the scheduler itself — see Phase 2 above.)*
- [x] `test/pto.service.test.ts` — conflict detection, no-conflict case,
      engineer-not-found, PTO listing. *(Added in Phase 3, not originally
      called out as a separate Phase 6 item, but the service warranted its
      own coverage.)*
- [x] `test/swap.service.test.ts` — ≤5 cap, sort order, requester/PTO'd
      engineers excluded from candidates, plus two regression tests for the
      primary+secondary-collision bug described in Phase 4.
- [x] `test/api.e2e.test.ts` (supertest) — full happy path: register team +
      engineers → generate → register conflicting PTO → fetch suggestions →
      accept → assert schedule + promotion invariant; plus 404/400 envelope
      checks.
- **Verify:** ✅ `npm test` — 26 tests, all green, across 4 test files.

### Phase 7 — Deferred (do not build yet)

Real DB adapter (Postgres/Prisma implementing §5's interfaces), auth/authz,
notifications. Tracked here so scope creep during Phases 0-6 gets deferred
to this line instead of half-built along the way. **Phases 8+ below (the
frontend UI) do not depend on anything in this Phase 7 list and can proceed
independently of it.**

### Phase 8 — Backend prep for the UI ✅ DONE

- [x] `SchedulingService.getScheduleForEngineer(engineerId, range?)`: for
      each `teamId` in the engineer's `teamIds`, calls
      `rotationRepo.getSlotsForTeam(teamId, range)`, keeps only slots where
      the engineer is primary or secondary, tags each with
      `role: "primary" | "secondary"` (`EngineerScheduleEntry` = `RotationSlot`
      + `role`), merges across teams, sorts by `startDate`. Mirrors the
      multi-team fan-out already used in `PTOService.registerPTO` (Phase 3).
      Required adding `EngineerRepository` as a fourth constructor dependency
      of `SchedulingService` (updated in `context.ts` and the Phase 2 test
      setup helper).
- [x] `GET /engineers/:id/oncall/schedule` (optional `?from=&to=`) in
      `engineers.routes.ts`, wired through `SchedulingService`.
- [x] CORS enabled via the `cors` package: `app.use(cors({ origin: process.env.CORS_ORIGIN ?? "*" }))`
      in `server.ts` — permissive by default for local dev, lockable per
      environment via `CORS_ORIGIN`.
- **Verify:** ✅ 3 new unit tests in `test/scheduling.service.test.ts`
  (multi-team tagging + sort order, range filtering, engineer-not-found).
  Live walkthrough: an engineer on 2 teams' `oncall/schedule` returned 4
  entries spanning both team ids with correct `primary`/`secondary` roles;
  range filtering (`?from=&to=`) correctly narrowed results; 404 for a
  missing engineer. Confirmed CORS headers on both a plain `GET` (`Origin`
  header present) and a preflight `OPTIONS` request, and confirmed
  `CORS_ORIGIN` correctly locks the allowed origin down when set.

### Phase 9 — UI scaffold + team search / current oncall ✅ DONE

- [x] Scaffolded `web/` with Vite + React + TypeScript (`react-ts` template),
      its own `package.json` (see §12.2 for why it's kept separate).
- [x] `web/src/api/client.ts` — thin fetch wrapper (`VITE_API_BASE_URL`,
      defaulting to `http://localhost:3000`), JSON helpers, an `ApiError`
      class carrying `{ message, code, status }` so pages can branch on
      `code`. `web/src/api/types.ts` mirrors the backend's domain types
      (dates as `string`, since they cross JSON) and `endpoints.ts` wraps
      every route in §7 as a typed function.
- [x] `web/src/components/TeamSearch.tsx` — search box against
      `GET /teams?query=`, list results, select a team.
- [x] `web/src/pages/TeamCalendarPage.tsx` — combined with Phase 10 below
      rather than shipped as a separate plain-text skeleton first, since
      both were built in the same pass.
- **Verify:** ✅ see Phase 10's verify — covers this together.

### Phase 10 — Grid Calendar View ✅ DONE

The main deliverable of this UI round: a month-grid calendar showing
primary/secondary oncall per day for a selected team. Full design in §12.4.

- [x] `web/src/utils/calendar.ts` — the pure day-expansion logic pulled out
      of the component so it's unit-testable: `monthGridRange`,
      `daysInRange`, `slotForDay` (same half-open interval convention as the
      backend, `slot.startDate <= day < slot.endDate`), `isSameUTCDay`.
- [x] `web/src/components/CalendarGrid.tsx` — fetches
      `GET /teams/:id/oncall/schedule` for the visible month's padded grid
      range; renders a 7×N grid; a cell is marked `block-start` (left
      accent border) when its slot id differs from the previous day's,
      giving multi-day shifts a visual grouping without complex
      multi-row border-merging logic; today highlighted; prev/next month
      navigation re-fetches; out-of-month padding days are dimmed.
- [x] `web/src/components/ShiftCell.tsx` — primary name prominent (bold,
      top), secondary name below (muted); consistent per-engineer color via
      `engineerColor()`, a deterministic id→HSL-hue hash.
- [x] Wired into `TeamCalendarPage` alongside the "currently oncall" banner
      from Phase 9.
- **Verify:** ✅ 11 unit tests in `web/src/utils/calendar.test.ts` (grid
  padding in both directions, 7-day-multiple grid size, slot boundary
  inclusive/exclusive handling, multi-day grouping, unscheduled gaps).
  Live browser walkthrough via Playwright against the seeded server:
  selected "Payments", confirmed the 7-day shift blocks rendered
  identically across each block with correct primary (bold)/secondary,
  confirmed the "currently oncall" banner matched the grid, then — after
  registering a PTO conflict and accepting a swap (Phase 12) — reloaded and
  confirmed the grid picked up the new primary while the unaffected
  secondary and the following week's assignments stayed unchanged.
  **Found and noted during this walkthrough:** "today"'s cell showed
  "Unscheduled" even though the "currently oncall" banner was correct,
  because the seed script generates schedules starting from the exact
  current timestamp rather than a clean day boundary, so the first slot
  doesn't cover the early hours of its own start day. This is the same
  root cause the Mon-00:00–Sun-23:59 PST alignment requirement (added
  after this phase) fixes — see the amendment at the end of §10.

### Phase 11 — Filter/view oncall shifts by username ✅ DONE

- [x] `web/src/components/EngineerSearch.tsx` — client-side substring
      filter (name or email) over `GET /engineers` (no new list-search
      endpoint — see §12.5 for why).
- [x] `web/src/pages/EngineerSchedulePage.tsx` — on selecting an engineer,
      calls `GET /engineers/:id/oncall/schedule` (Phase 8) and renders a
      chronological list: role badge ("Primary"/"Secondary"), team name,
      date range, using that engineer's calendar color.
- [x] `web/src/App.tsx` — top-level "By Team" / "By Engineer" / "PTO &
      Swaps" toggle.
- **Verify:** ✅ live browser walkthrough: filtered the engineer search to
  a single seeded engineer, selected them, and confirmed the rendered
  shift list (role, team, dates) matched what the calendar and the
  `GET /engineers/:id/oncall/schedule` response showed for that engineer.

### Phase 12 — PTO & swap UI flows ✅ DONE

- [x] `web/src/pages/PtoAndSwapPage.tsx` — PTO registration form
      (`POST /pto`) showing `conflictingSlots`; when conflicts exist,
      fetches `GET /pto/:id/swap-suggestions` and renders each with a
      "Propose swap" action (`POST /swap-requests`); a locally-tracked
      pending-requests list with Accept/Reject (`POST /swap-requests/:id/accept`
      / `/reject`) that updates status in place.
- **Verify:** ✅ full live walkthrough via Playwright against the seeded
  server: registered PTO for the current primary that conflicted with
  their own shift, got 3 ranked suggestions, proposed a swap with the
  top-ranked candidate, accepted it, and confirmed (a) the request's
  status flipped to "applied" and its Accept/Reject buttons disappeared,
  and (b) reloading the Phase 10 grid showed the new primary with the
  secondary and following week untouched — matching the continuity rule
  (§6.3), since the swap only changed the primary role.

**Note on test-suite isolation found during this work:** `web/` and the
root API package are two separate npm packages, but running `npm test` at
the root was accidentally also picking up `web/src/utils/calendar.test.ts`
(vitest's default include glob isn't scoped to a package by itself). Added
a root `vitest.config.ts` restricting `include` to `test/**/*.test.ts` so
the two suites stay properly separated, per §12.2's intent.

### Phase 13 — Week-aligned (Mon 00:00-Sun 23:59 PST) scheduling

Amends Phase 2's scheduler (already shipped) to pin shift boundaries to
calendar weeks in Pacific time, per §6.1 step 2. This is a correctness
change to the algorithm, not a new feature — no new endpoints or domain
fields.

- [ ] Add a timezone-aware date dependency (`date-fns-tz` or `luxon`) to
      the root package — vanilla `Date` can do UTC arithmetic but cannot
      correctly compute "local midnight in an IANA zone" across DST
      transitions, which this requires.
- [ ] `src/repositories/in-memory/team.repo.ts` — change
      `DEFAULT_TIMEZONE` from `"UTC"` to `"America/Los_Angeles"`.
- [ ] `src/services/scheduling.service.ts` — replace the fixed
      `from.getTime() + i * shiftLengthDays * DAY_MS` slot-boundary math
      with: (a) snap `from` down to the most recent local Monday 00:00:00
      in `team.rotationConfig.timezone` (or `from` itself if it's already
      exactly that instant), producing the true `slot 0` start; (b) compute
      each subsequent slot's start as "the next local Monday 00:00:00 after
      the previous slot's start" via the timezone library, not a flat
      168-hour add. Non-7-day `shiftLengthDays` values keep local-midnight
      alignment (via the same library) without the Monday-specific snap.
      `computeInitialLoad`'s day-count math must use the slot's *actual*
      elapsed hours (÷24) rather than assuming every slot is exactly
      `shiftLengthDays` long, since DST weeks aren't.
- [ ] `scripts/seed.ts` — no code change expected (it already just calls
      `generateSchedule(team.id, 90, new Date())`), but re-verify its
      output now starts on a Monday.
- [ ] `test/scheduling.service.test.ts` — the existing fixture date
      `2026-01-01T00:00:00.000Z` is a **Thursday**, not a Monday; once this
      phase lands, `generateSchedule` will silently snap it forward to the
      following Monday, which would silently change what several existing
      assertions are checking (they currently assume `from` *is* slot 0's
      start). Update fixtures to already-Monday dates (e.g.
      `2026-01-05T00:00:00.000Z`, a Monday) so the tests keep asserting
      what they meant to, and add new cases: slot 0 starts at Monday
      00:00:00 Pacific for a non-Monday, non-midnight `from`; a schedule
      generated across a US DST transition (e.g. spring-forward in March)
      has every slot still starting/ending at local Monday/Sunday midnight
      despite the UTC offset shift mid-schedule.
- [ ] `web/src/utils/calendar.ts` — switch the grid week convention from
      Sun-Sat to **Mon-Sun** (`WEEKDAY_LABELS`, and `monthGridRange`'s
      padding math, which currently pads back to the preceding Sunday and
      forward to the following Saturday) so each calendar grid row lines up
      with exactly one oncall shift block, matching the new Monday-start
      shifts. Update `calendar.test.ts` accordingly.
- **Verify:** unit tests above pass, including the DST-transition case;
  live check that `npm run seed` now produces a schedule whose first slot
  starts at Monday 00:00:00 Pacific (not the exact seed-script timestamp),
  which also resolves the "today shows Unscheduled" artifact noted in
  Phase 10; visually confirm in the browser that the calendar grid's weeks
  now run Monday-Sunday and align with the shift blocks with no
  `block-start` border landing mid-row.

## 11. Testing Strategy

- Unit-test the fairness scheduler with synthetic rosters (verify load
  variance stays within one shift-length across engineers, verify PTO is
  never double-booked). ✅ Implemented in `test/scheduling.service.test.ts`
  (Phase 2) — also covers the continuity-rule fallback when a would-be
  promoted secondary has a PTO conflict, which wasn't called out explicitly
  before implementation but falls directly out of §6.3.
- Unit-test swap ranking against hand-constructed rotation timelines
  (verify ≤5 results, verify sort order, verify requester/PTO'd engineers
  excluded). ✅ Implemented in `test/swap.service.test.ts` (Phase 4) — also
  covers excluding the conflicting slot's *other* role-holder from the
  candidate pool (a real bug caught during Phase 4 live verification, not
  anticipated when this plan was written) and the accept/reject/re-accept
  lifecycle.
- Unit-test PTO conflict detection across a team's generated schedule,
  including the no-conflict case and engineer-not-found. ✅ Implemented in
  `test/pto.service.test.ts` (Phase 3) — added beyond the original plan
  because the multi-team conflict search in `PTOService` warranted direct
  coverage independent of the swap flow.
- E2E test: register team + engineers → generate schedule → register PTO
  that conflicts → fetch suggestions → accept a swap → assert schedule
  reflects new primary/secondary and the promotion invariant still holds.
  ✅ Implemented in `test/api.e2e.test.ts` (Phase 6, via supertest), plus
  404/400 error-envelope checks exercising the Phase 5 validation layer.
- Frontend: unit-test the day-expansion logic against hand-constructed
  `RotationSlot[]` (correct primary/secondary per day, correct handling of
  a slot boundary landing exactly on a calendar cell, correct grouping of
  consecutive same-slot days) — this is the one piece of real client-side
  logic in the UI and is worth covering independent of manual browser
  checks. ✅ Implemented in `web/src/utils/calendar.test.ts` (Phase 10, 11
  tests, run via `web`'s own `npm test`) against the pure helpers extracted
  into `web/src/utils/calendar.ts`. Everything else in Phases 9-12 is thin
  fetch-and-render, verified manually (a live Playwright walkthrough of the
  seeded app) rather than with a full component-test setup, to keep
  frontend tooling proportional to the UI's actual complexity.
- Unit-test week-alignment (Phase 13, not yet built): a non-Monday,
  non-midnight `from` still produces a slot 0 starting at local Monday
  00:00:00 Pacific; a schedule spanning a US DST transition keeps every
  slot's wall-clock boundary at Monday/Sunday midnight even though the
  slot's UTC duration is 167h or 169h that week instead of 168h; the
  frontend calendar grid's Mon-Sun week padding matches the new backend
  boundary convention.

## 12. Frontend UI — Goals & Design

Implementation is tracked as Phases 8-12 in §10. This section is the design
those phases build against.

### 12.1 Overview

A UI on top of the existing HTTP API — no backend rewrite, one small
additive endpoint (§12.6). It lets anyone:
- Search for a team and see a month-grid calendar of its oncall roster,
  primary and secondary per day.
- Search for an engineer by name ("username") and see their upcoming
  oncall shifts across every team they belong to.
- Register PTO, see ranked swap suggestions, and act on swap requests.

### 12.2 Tech stack

- **Vite + React + TypeScript**, in `web/` as its own `package.json`,
  independent of the root API package. Kept separate so the API's
  dependency tree and `npm test`/`npm run build` at the root are unaffected
  by frontend tooling, and so the UI can be deployed independently later.
- **No component library or CSS framework.** The calendar grid is simple
  enough to hand-roll with CSS Grid; the point of this phase is the
  calendar itself, not adopting a design system.
- **No state-management library.** Page-level `useState`/`useEffect` plus
  the thin `api/client.ts` fetch wrapper covers this surface area. Add one
  later only if actual data-sharing needs justify it — not preemptively.

### 12.3 Non-goals (UI phase)

- No auth/login. Engineer "identity" for PTO/swap actions is picked from a
  search box, matching the backend's own no-auth stance (§2).
- No mobile-specific layout; responsive-enough, not a design goal.
- No offline/PWA support.
- No new backend persistence — the UI is a pure client of the existing API
  plus the one small Phase 8 addition.

### 12.4 Grid Calendar View design

The main deliverable (Phase 10): a month-view calendar (7 columns, up to 6
rows) for one selected team. Shipped in Phase 10 with Sun-Sat weeks; Phase
13 switches this to **Mon-Sun** to match the Mon 00:00-Sun 23:59 PST shift
alignment, so each grid row lines up with exactly one oncall shift block.

- **Data source:** `GET /teams/:id/oncall/schedule?from=<month start>&to=<month end>`
  returns `RotationSlot[]` (`startDate`, `endDate`, `primaryEngineerId`,
  `secondaryEngineerId`) — the existing Phase 2 endpoint. No backend change
  needed for the grid itself.
- **Day-expansion algorithm (client-side):** for each visible date `d`,
  find the slot where `slot.startDate <= d < slot.endDate` — the same
  half-open interval convention the backend already uses everywhere (see
  `rangesOverlap` in `src/domain/types.ts`) — and read its primary/secondary
  for that cell. A multi-day shift therefore renders identically across
  every day it covers.
- **Visual grouping:** consecutive days belonging to the same slot share a
  border treatment (no border between them, one outer border around the
  run) so a 7-day shift reads as one block, not 7 independent-looking
  cells.
- **Cell content** (`ShiftCell.tsx`): primary engineer's name prominent
  (bold, top); secondary's name below it (muted, smaller). Each engineer
  gets a consistent color derived deterministically from their id (hash →
  hue), so the same person is recognizable across cells and, later, across
  the by-engineer view (§12.5).
- **Today** gets a distinct highlight (border/background).
- **Month navigation** (prev/next) re-fetches the schedule for the new
  range; no client-side caching needed given how cheap the endpoint is.
- **Empty state:** if `generateSchedule` hasn't been run for the visible
  range, cells render as "unscheduled" rather than blank or erroring.

### 12.5 Filter/view oncall shifts by username

- An engineer search box (`EngineerSearch.tsx`, Phase 11) filters the
  `GET /engineers` list client-side by name/email substring. No new
  list-search endpoint — engineer counts per org are expected to be small
  enough that client-side filtering is simpler than adding a redundant
  `?query=` route duplicating `TeamRepository.search`'s pattern for a list
  that doesn't need it.
- Selecting an engineer calls `GET /engineers/:id/oncall/schedule`
  (§12.6, Phase 8) — the one small backend addition this UI phase needs.
  An engineer's oncall shifts span every team they belong to, and the
  existing team-scoped `oncall/schedule` endpoint can't answer "when is
  this person oncall" without the UI making one call per team and merging
  client-side. Doing that merge once in `SchedulingService` (which already
  has repo access to do it) is a smaller, more correct change than
  duplicating the fan-out in the frontend.
- Rendered as a chronological list: date range, team name, and a role
  badge ("Primary" / "Secondary"), reusing the same per-engineer color from
  the calendar view for visual continuity.
- A top-level "By Team" / "By Engineer" toggle switches between the Phase
  10 grid and this list, sharing date-range controls where it makes sense.

### 12.6 API touchpoints summary

- No changes to any existing endpoint's contract.
- One new endpoint: `GET /engineers/:id/oncall/schedule` (optional
  `?from=&to=`), returning each of the engineer's slots tagged with
  `role: "primary" | "secondary"` and `teamId` (§7, Phase 8).
- One new non-functional requirement: CORS enabled on the Express app so
  `web/`'s dev server (a different port) can call it (Phase 8).
