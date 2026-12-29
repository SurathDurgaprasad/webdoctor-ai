# Testing webdoctor

## How to run

```bash
npm ci
npm test            # vitest run: all suites
npm run test:site   # node --test: the static front end (needs no packages)
npm run typecheck   # tsc on src/ and on src + tests + scripts
npm run build       # compile to dist/
```

The same commands work on Windows, Linux and macOS. `npm test` needs a Playwright Chromium for one PDF test: `npx playwright install chromium` (CI uses `npx playwright install --with-deps chromium` on Ubuntu).

The suite makes no real network calls. `tests/helpers/no-network.ts` is a vitest setup file that patches `net`, `tls` and `http.Agent` so that any connection to a host other than localhost/127.0.0.1/::1 throws and is recorded. One test asserts that nothing was recorded. The fixture sites are served on random localhost ports by `tests/helpers/fixture-server.ts`. HTTPS uses a throwaway self-signed certificate made at test time with `selfsigned`; it is never written to disk. Test files run one at a time (`fileParallelism: false`) because the PDF and CLI tests start Chromium and child processes.

## What is covered

| File | Tests | Covers |
| --- | --- | --- |
| `tests/robots.test.ts` | 6 | robots.txt groups, Allow vs Disallow precedence, user-agent matching, Sitemap lines, empty file |
| `tests/scoring.test.ts` | 7 | 0-100 scoring, severity weighting, multi-URL penalty, clamping, category isolation, overall mean |
| `tests/broken-site.test.ts` | 45 | Every planted defect in `fixtures/broken-site/` is detected (list below), robots.txt is respected, no non-loopback connections, finding quality (severity, why/fix text, affected URLs), low scores, "not HTTPS" when the site is served over plain HTTP, critical finding when the start page returns 404 |
| `tests/clean-site.test.ts` | 3 | `fixtures/clean-site/` (HTTPS with all headers) crawls 3 pages, scores at least 90 in every area and at least 95 overall, and has no critical or high findings |
| `tests/reports.test.ts` | 7 | JSON validates against `schema/report.schema.json` (Ajv 2020) and the schema rejects a bad severity; HTML contains the target, score and every finding title, escapes page-derived text, and loads no external CSS or JS; PDF via Chromium (`%PDF-` header) and the forced pdfkit fallback |
| `tests/safety.test.ts` | 10 | SSRF guard: private/loopback/link-local/CGNAT/multicast addresses, schemes, embedded credentials, allow-list, unknown hosts (DNS is faked), and `fetchUrl` with `blockPrivate` refusing 127.0.0.1 and localhost before connecting |
| `tests/server.test.ts` | 7 | Web server with a fake audit: form and `/healthz` headers, private and bad addresses refused, queue then HTML/JSON/PDF downloads with CSP, no other files served, per-IP rate limit; with the real audit: the clean fixture end to end; `runAudit` with `blockPrivate` refuses a loopback site |
| `tests/api.test.ts` | 8 | JSON API for the front end: allowed CORS origins (GitHub Pages, localhost, extras; look-alike hosts refused), health check, preflight allowing `X-Anthropic-Key`, queue then job status and `report.json` with CORS, JSON errors, a Claude key sent in a header never appears in any response or log, `/app/` served with a CSP and nothing else from `site/` |
| `tests/site/plan.test.mjs` | 10 | Run with `npm run test:site` (`node --test`, no packages). Key storage (sessionStorage by default, localStorage only when remembered, Remove clears both), model choice, key format messages, template fix plan order and text, the Claude request (no key in it, structured output, fallbacks), the SDK client built from the visitor's key with a fake SDK, refusal and cut-off replies, API errors that never repeat the key, the page's script references and key dialog, and that `app.js` hands the key only to the Claude call |
| `tests/site/render.test.mjs` | 4 | Run with `npm run test:site`. `render.yaml` (the Render Blueprint for the free server) is one free Docker web service, builds `Dockerfile`, which listens on `${PORT:-7860}` as the `node` user, uses a health path (`/healthz`) the server really answers, sets `USE_SERVER_KEY` to `"0"` and holds no secrets |
| `tests/cli.test.ts` | 4 | `audit <url> --format html,pdf,json` writes all three files with empty stderr and exit code 0; invalid URL gives exit 2; unknown format gives exit 2; `--fail-under` gives exit 1 |

Planted defects in the broken fixture, each with its own assertion: 404 and 500 links (with the page they were found on), a link that times out, an image without alt, an oversized image (1.3 MB), an image without width/height, broken image sources (404 and an unreachable `http://localhost:1/`), a slow response (1.5 s), a heavy page (over 1 MB), too many requests (36), a render-blocking script, missing compression, missing caching headers, a missing title, a title that is too long, a missing meta description, multiple h1s, a missing h1, a missing canonical, a missing `lang`, a missing phone viewport tag, `noindex`, a missing sitemap, missing Open Graph tags, missing HSTS, CSP, X-Content-Type-Options, frame protection and Referrer-Policy, mixed content, cookies without Secure/HttpOnly/SameSite, axe image-alt, label, html-has-lang and link-name violations, skipped heading levels, low contrast (1.92:1) and "click here" link text. The robots-disallowed `/private/secret.html` must not be crawled or requested.

## Latest run (2026-12-27)

```
> webdoctor@0.1.0 test
> vitest run

 RUN  v5.1.2 C:/Users/durgaprasad.surath/Downloads/SURATH Projects/webdoctor

 Test Files  6 passed (6)
      Tests  71 passed (71)
   Duration  25.62s
```

**71 passed, 0 failed, 0 skipped**, in 6 test files. `npm run typecheck` exited with 0 errors and `npm run build` succeeded in the same session.

That run used the laptop's own `src/report/` files, which `.gitignore` kept out of git. The ones in this repository were written again on 2026-12-29 for the same API (`renderHtml`, `toJson`, `writePdf`), so they can differ from the laptop's. That run was also before the server, SSRF guard and viewport check were added. The suite now has **89 tests in 8 files**. It has not yet been run with vitest after these changes.

### Partial run without dependencies (2026-12-29, Linux, Node 22.24)

`node_modules` was not installed on that machine, so vitest, jsdom and Playwright were not available. With a small vitest-to-`node:test` shim and jsdom/pdfkit/Playwright stubbed out (not part of the repo):

- `tests/safety.test.ts`: 10 passed, 0 failed.
- `tests/server.test.ts`: 6 passed, 1 failed. The failure is "audits the clean fixture end to end", which needs the real jsdom.
- A type check of `src/`, `tests/` and `scripts/` with TypeScript 6.0 and stub types for the missing packages showed no errors in the new or changed files.

Run `npm install && npm run typecheck && npm test` before relying on the numbers above.

## Open-source branch run (2026-12-29, Linux, Node 22.24, no `node_modules`)

Packages could not be installed on this machine, so vitest, jsdom, axe-core, pdfkit, Playwright and selfsigned were not available.

- `npm run test:site`: **10 passed, 0 failed**.
- With a small vitest-to-`node:test` shim kept outside the repository: `tests/api.test.ts` 8 passed, `tests/robots.test.ts` 6 passed, `tests/safety.test.ts` 10 passed, `tests/scoring.test.ts` 7 passed, and the five fake-audit tests of `tests/server.test.ts` (run from a temporary copy without the jsdom and selfsigned imports) 5 passed. 0 failed.
- Not run here (their packages are missing): `broken-site`, `clean-site`, `reports`, `cli`, and the real-audit parts of `server`.
- `src/server.ts` and `tests/api.test.ts` type-check with TypeScript 6.0 and `@types/node`; the only error left in those two files is the missing `vitest` package.
- `node --check` passes for `site/app.js`, `site/plan.js` and `site/config.js`.

CI runs the full suite with packages installed.

## Manual checks done (2026-12-27)

- Ran `npm run demo` (broken fixture, overall 48/100, 37 findings) and `npm run demo -- clean-site` (100/100, 0 findings). Both PDFs were rendered by Chromium. The broken-site PDF is about 450 KB and 17 A4 pages.
- Screenshotted the HTML report at 1280 px and 390 px wide, and in print media (`scripts/shot.cjs`, `scripts/printshot.cjs`), and reviewed them. Two fixes came out of that review: the summary sentence now names the two weakest areas instead of listing all six, and the print layout keeps two columns instead of falling back to the mobile layout.
- Checked that the compiled CLI (`node bin/webdoctor.js --help`) runs after `npm run build`, and that a usage error returns quickly with exit code 2.
- Mutation check: disabling the mixed-content check made exactly one test fail ("detects mixed content"); the change was then reverted.

## Known gaps

- Contrast is checked only where both colours come from inline `style` attributes. axe's `color-contrast` rule is turned off because jsdom has no layout or canvas. Contrast set in stylesheets is not checked.
- Pages are not rendered in a browser: JavaScript-built content, lazy-loaded images and CSS background images are not seen, and "render-blocking" covers only `<script>` tags in `<head>` without async, defer or type=module.
- Response time is the server's time to answer on this machine, not a real-user metric such as LCP or CLS.
- The HTTPS check looks only at the start URL's scheme. It does not check whether http:// redirects to https://, and it does not check certificate expiry.
- External links are checked with HEAD (falling back to GET on 403/405/501). Some sites treat automated requests differently from browsers, so a few results can be false positives.
- Only the first `Sitemap:` line in robots.txt is checked. Sitemap contents are not compared with the crawled pages.
- The PDF has only been checked for size, page count and a print-media screenshot. Its pages were not rendered one by one, because no PDF rasteriser such as poppler is installed.
- The PDF test needs a cached Playwright Chromium. If none is installed, `writePdf` falls back to pdfkit and the "renders a PDF with Playwright Chromium" test fails by design, to make that visible.
- On a heavily loaded machine, the first load of jsdom has taken up to about 50 s. Timeouts are generous (180 s per test), but a very slow machine could still time out.

## Run on Linux with packages installed (2026-12-29)

Node 24.24, Python 3.13, on a cloud machine with each project's listed packages installed.

`npm ci`, then `npm run typecheck`: no errors. `npm test`: 8 files, 89 tests, 88 passed. The 1 failure is "renders a PDF with Playwright Chromium" (it fell back to pdfkit, as designed, because no Chromium could be downloaded). `npm run build`: passed.
