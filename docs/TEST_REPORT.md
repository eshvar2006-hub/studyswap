# Test report

Run: `npm test` on Node v22.23.5, 2026-12-06. Real runs against a real HTTP server and SQLite (in-memory; T20 uses a temp file and two real server processes).

```
PASS 1 - T01 health endpoint reports ok
PASS 2 - T02 seed: S1/S2/S3 with capacities 3/2/4 from sessions.csv
PASS 3 - T03 session details; unknown / malformed id gives 404
PASS 4 - T04 booking succeeds (201) and reduces remaining capacity by one
PASS 5 - T05 exhausted capacity: third booking of 2-place session is 409 session_full
PASS 6 - T06 duplicate active alias/session rejected (case/space-insensitive); other session allowed
PASS 7 - T07 invalid input: blank / missing / wrong-type / overlong / bad-char alias and missing sessionId -> 400
PASS 8 - T08 unknown sessionId -> 404 and nothing stored
PASS 9 - T09 malformed JSON -> 400; wrong content type -> 415; oversized body -> 413
PASS 10 - T10 cancel releases a place exactly once; repeat cancel is idempotent
PASS 11 - T11 cancel unknown / malformed booking id -> 404
PASS 12 - T12 after cancelling, the same alias can rebook; a full session reopens
PASS 13 - T13 zero-capacity session cannot be booked (server-side)
PASS 14 - T14 race for the last place: 8 concurrent requests -> exactly 1 success
PASS 15 - T15 duplicate clicks: 6 concurrent identical bookings -> exactly 1 stored
PASS 16 - T16 booking ids are unique
PASS 17 - T17 GET /bookings?alias= lists only that alias' active bookings; alias required
PASS 18 - T18 reset restores seed and removes bookings
PASS 19 - T19 static: path traversal blocked, unknown route 404, wrong method 405, security headers set
PASS 20 - T20 restart persistence: booking survives a server restart; cancel works afterwards
# tests 20
# pass 20
# fail 0
# duration_ms 366.303831
```

Evidence for required checks: zero-capacity = T13; server-side validation = T05–T09, T11 (requests bypass the UI); duplicate clicks = T15; last-place race = T14; restart = T20; cancel releases once = T10. UI states (loading/empty/error/booked/full/cancel) were exercised manually in headless Chromium; screenshots in docs/screens/. Not tested: multi-process load, real screen readers.
