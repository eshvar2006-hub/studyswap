# Bug log
| ID | Found by | Cause | Fix | Regression test | Remaining risk |
|---|---|---|---|---|---|
| B1 | Manual `curl` of 6 KB body (before: status `000`, connection dropped) | Body-limit code called `req.destroy()` before any response was sent | Send `413` JSON error with `Connection: close`, then close socket (`src/app.js`) | T09 (413 + error code) | Very large streamed bodies are still read-and-discarded until the socket closes |
| B2 | UI test | Blank alias error showed raw lower-case API text ("alias must not be blank") | Capitalise/punctuate server messages in `friendly()` (`public/app.js`) | Manual UI check | Cosmetic only |

No failures were found in the 20 automated tests once written; do not read that as proof there are no bugs — see Remaining risk in ARCHITECTURE.md (multi-process concurrency untested).
