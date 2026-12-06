# Architecture

## User stories
1. As a learner I can see sessions and how many places are left.
2. As a learner I can book a place with a fictional alias.
3. As a learner I can see and cancel my bookings, which frees the place.
4. As a learner I get a clear message (not a dead end) when something fails or the session just filled.

## Entities
```mermaid
erDiagram
  SESSION ||--o{ BOOKING : "has"
  SESSION { text id PK  text title  int project_day  text time  int capacity }
  BOOKING { text id PK  text session_id FK  text alias  text alias_key  text status  text created_at  text cancelled_at }
```
Rule: at most `capacity` ACTIVE bookings per session; one ACTIVE booking per (session, alias).

## Structure
```
browser (public/: index.html, app.js, style.css)
   │ fetch JSON
src/app.js     HTTP routing, body limits, error mapping, security headers, static files
src/service.js business rules + validation (the only place that writes bookings)
src/db.js      SQLite schema, seed from data/sessions.csv, reset
data/studyswap.db  (git-ignored, created on first run)
```

## Concurrency: what is and isn't guaranteed
- Booking = check duplicate + check capacity + insert inside one `BEGIN IMMEDIATE` transaction on a single SQLite connection; Node runs the handler synchronously, so requests are serialised. Test T14/T15 fire 8 and 6 simultaneous requests: exactly one succeeds.
- A partial unique index backs the duplicate rule at the database level.
- **Limit:** guaranteed for ONE server process on a local SQLite file. Running several server processes against the same file relies on SQLite's write lock (`BEGIN IMMEDIATE`, 3 s busy timeout) and was not load-tested. Not production-ready; no auth, rate limiting or multi-host support.
- The UI disables buttons while a request is in flight, but that only reduces duplicate clicks; the server is the real guard.
