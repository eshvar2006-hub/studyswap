# API contract
Base URL `http://127.0.0.1:3000`. JSON in/out. Errors always: `{"error":{"code","message","details?"}}`.

| Route | Success | Errors |
|---|---|---|
| `GET /health` | 200 `{status:"ok",service,time}` | – |
| `GET /sessions` | 200 `{sessions:[Session]}` ordered by day/time | – |
| `GET /sessions/{id}` | 200 `{session}` | 404 `not_found` (unknown or malformed id) |
| `POST /bookings` `{sessionId, alias}` | 201 `{booking, session}` | 400 `validation_error` / `invalid_json`, 404 `not_found`, 409 `session_full` / `duplicate_booking`, 413, 415 |
| `POST /bookings/{id}/cancel` | 200 `{booking, session, alreadyCancelled}` (idempotent) | 404 `not_found` |
| `GET /bookings?alias=` | 200 `{bookings:[active only]}` | 400 if alias missing/invalid |

Wrong method on a known route → 405 with `Allow` header. Unknown route → 404.

**Session** `{id, title, projectDay, time, capacity, booked, remaining}` — `remaining = capacity - active bookings` (derived, so it can't drift).
**Booking** `{id:"B-<10 hex>", sessionId, alias, status:"active"|"cancelled", createdAt, cancelledAt}`

## Validation (server-side, always)
- `sessionId`: required non-empty string, must match an existing session.
- `alias`: string, trimmed + inner whitespace collapsed, 1–24 chars, letters/numbers/space/`. _ -` only. Duplicate check is case-insensitive.
- Body: must be `Content-Type: application/json`, valid JSON object, ≤ 4 KB.
- Duplicate = same alias already has an **active** booking for that session (cancelled ones don't count).
- Capacity: active bookings must be < capacity (capacity 0 ⇒ never bookable).

## Examples
```
POST /bookings {"sessionId":"S2","alias":"Mango"}
201 {"booking":{"id":"B-f0df0343c1","sessionId":"S2","alias":"Mango","status":"active","createdAt":"2026-12-06T13:30:54.818Z","cancelledAt":null},
     "session":{"id":"S2","title":"Resume review","projectDay":9,"time":"17:00","capacity":2,"booked":1,"remaining":1}}

POST /bookings {"sessionId":"S2","alias":"mango"}      → 409 {"error":{"code":"duplicate_booking","message":"mango already has an active booking for this session"}}
POST /bookings {"sessionId":"S2","alias":"Third"} (full)→ 409 {"error":{"code":"session_full","message":"This session is full"}}
POST /bookings {"sessionId":"S9","alias":"X"}          → 404 {"error":{"code":"not_found","message":"Session not found","details":{"field":"sessionId"}}}
POST /bookings {"sessionId":"S1","alias":"  "}         → 400 {"error":{"code":"validation_error","message":"alias must not be blank","details":{"field":"alias"}}}
POST /bookings/B-f0df0343c1/cancel → 200 {"booking":{...,"status":"cancelled"},"session":{...,"remaining":2},"alreadyCancelled":false}
(same call again)                  → 200 {...,"alreadyCancelled":true}   (no extra place released)
```

## Schema (SQLite) — see `src/db.js`
`sessions(id PK, title, project_day, time, capacity CHECK >= 0)` ·
`bookings(id PK, session_id FK, alias, alias_key, status CHECK in (active,cancelled), created_at, cancelled_at)` ·
`UNIQUE INDEX one_active_booking ON bookings(session_id, alias_key) WHERE status='active'`.
Seed: `data/sessions.csv` (S1 Algebra Day 8 16:00 cap 3 · S2 Resume review Day 9 17:00 cap 2 · S3 Python Day 10 16:00 cap 4).
