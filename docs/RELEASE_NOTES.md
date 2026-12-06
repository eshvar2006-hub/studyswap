# Release notes — v1.0.0
- Browse sessions with live remaining places; book, list and cancel bookings.
- Server-side validation: unknown IDs, blank/invalid aliases, duplicates, exhausted/zero capacity, bad JSON/content-type/size.
- Persistent SQLite storage; `npm run reset` restores the seed.
- Loading, empty, error (with retry) and "session just filled" states; keyboard and phone friendly.
- Structured logs without personal data. 20 automated tests.
- Fixed B1 (oversize body dropped connection) and B2 (error wording).
- Known limits: single-process concurrency only; no auth; simulated times; local use only.
