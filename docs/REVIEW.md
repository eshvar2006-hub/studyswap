# Security & accessibility review (self-review, not an external audit)

## Security
| Area | Finding |
|---|---|
| Secrets | None used. No `.env`, tokens or keys; `.gitignore` excludes db files. |
| Injection | All SQL uses prepared statements. UI builds DOM with `textContent` only (no `innerHTML`), so aliases can't inject markup. Alias allow-list rejects `<`, `>`, quotes (T07). |
| Input limits | JSON-only, 4 KB body cap (413), alias ≤ 24 chars. |
| Path traversal | Static server confines to `public/` and an extension allow-list (T19). |
| Headers | CSP (`default-src 'self'`), nosniff, X-Frame-Options DENY, no-store, no-referrer. |
| Network | Binds to 127.0.0.1 by default. |
| Logs | Log booking/session IDs and status only — never aliases or request bodies. |
| Known gaps | No auth (by brief): anyone who can reach the server can list a given alias's bookings or cancel by booking ID. No CSRF/rate limiting. Fine for local demo only. |

## Accessibility
- Semantic landmarks, one `h1`, headings per section, skip link, `lang="en"`.
- Alias input has a visible `<label>` and hint (`aria-describedby`); invalid state uses `aria-invalid` and focus moves to it.
- Status messages in an `aria-live="polite"` region; load failures use `role="alert"` with a **Try again** button.
- Buttons are native `<button>`s with descriptive `aria-label`s ("Book Algebra"), ≥ 44px tall, visible 3px focus ring; usable by keyboard alone.
- Full state is conveyed by text ("Full"), not colour alone. Light/dark themes via `prefers-color-scheme`. Layout verified at 390px and 1000px width.
- Not done: no screen-reader test with a real assistive tech; contrast checked by eye only.
