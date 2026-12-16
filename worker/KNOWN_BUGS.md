# Known bugs / checks (run before every push)

`npx wrangler dev` (local) → `npm test` must print **ALL API TESTS PASSED**. Then check this list last:

| # | Bug that happened before | How it is checked |
|---|---|---|
| 1 | Rating text "4" instead of "4.0" (JS port differed from Python) | Python ↔ JS parity check: 280 leads, 0 mismatches |
| 2 | Re-importing the Call Log made duplicate calls | test: "re-import calls makes no duplicates" |
| 3 | A new search could overwrite a lead's saved Status / Notes | test: "new search keeps saved status" |
| 4 | Same business saved twice by a second search | test: "second save adds 0 (dedupe)" |
| 5 | Old app version stayed open on the same port (Streamlit only) | n/a on Workers |
| 6 | API open without login | test: "no cookie = 401" |
| 7 | Changing database_id in wrangler.toml makes a fresh empty LOCAL db | run `npx wrangler d1 migrations apply ravion-leads --local` again |
| 8 | `src/app.html` on the PC got a change outside git (Ravion Hub shell.js line) | diff the PC copy before overwriting it; keep that line |
| 9 | WhatsApp templates: empty list / unknown types | test: "empty template list refused", "unknown type dropped" |
| 10 | Wrong videos to a business type (e.g. rent-a-car videos to a tattoo shop) | one message per type, no fallback; test: "per-type messages saved (rent a car ≠ tattoo)" |
| 11 | Video links must play on phones (range requests) | test: "video plays with range (public link)" |
| 12 | Shop auto-reply buried the real message | "① Hi" first, then "② Message + videos"; test: "Hi-first setting saved" |
| 13 | WhatsApp preview showed lead-finder.ravionstudio1.workers.dev | uploaded videos go out as go.nopeq.com/w/... watch pages with NopeQ og:image; test: "watch page has NopeQ preview" |
