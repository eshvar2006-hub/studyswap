# StudySwap

A local peer-session booking app: browse study sessions, book a place, cancel it. Bookings persist in SQLite across restarts.
**Simulated / out of scope:** fictional aliases only, no login, payments, real calendar, or public hosting. Session times are "project days" in local time, display only.

Stack: Node.js (>= 22.13) · built-in `node:http` + `node:sqlite` · plain HTML/CSS/JS. **No npm install needed, no dependencies, no secrets or `.env`.**

## Run it (clean setup)
```bash
unzip studyswap.zip && cd studyswap
npm run reset      # creates data/studyswap.db and seeds S1/S2/S3 from data/sessions.csv
npm start          # http://127.0.0.1:3000   (PORT=4000 npm start to change port)
```
Open http://127.0.0.1:3000 — health check: `curl http://127.0.0.1:3000/health` → `{"status":"ok",...}`

## Reviewer walkthrough (book → restart → cancel)
1. `npm run reset && npm start`; open the page.
2. Type alias `Mango Owl`, click **Book** on *Resume review* → "1 of 2 places left".
3. Stop the server (Ctrl+C) and `npm start` again → booking and capacity are still there.
4. Click **Show my bookings**, then **Cancel** → "2 of 2 places left". Cancelling again via the API is a harmless no-op.

## Commands
| Command | What it does |
|---|---|
| `npm start` | Start server (local only, 127.0.0.1) |
| `npm run reset` | Wipe bookings, restore untouched seed from `data/sessions.csv` |
| `npm test` | 20 automated tests (API, validation, race, restart) |
Env vars: `PORT` (default 3000, `0` = random), `HOST` (default 127.0.0.1), `STUDYSWAP_DB` (db path), `QUIET=1` (no logs).

## Troubleshooting
- `Cannot find module 'node:sqlite'` → Node is too old; install Node 22.13+ (`node -v`).
- `EADDRINUSE` → `PORT=3001 npm start`.
- Want a fresh start → stop server, `npm run reset`.

## Docs
- `docs/API.md` – routes, validation, errors, request/response examples
- `docs/ARCHITECTURE.md` – entity diagram, structure, user stories, concurrency limits
- `docs/TEST_REPORT.md`, `docs/BUG_LOG.md`, `docs/REVIEW.md` (security + accessibility), `docs/RELEASE_NOTES.md`
- `docs/screens/` – screenshots

## Credits / disclosure
Built from the CareerSwami starter kit (sessions.csv, brief). Code written with AI assistance (Claude); tests were run for real and results are in the test report. No third-party code.
