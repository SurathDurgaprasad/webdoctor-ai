# WebDoctor AI

Website quality auditor for small businesses. Give it a URL; it crawls the
site (same origin, robots.txt respected, page budget), runs link, image,
phone, speed, security, search, spelling and accessibility checks, and writes
a plain-English report: what is wrong, what it costs the business, how to fix
it, plus technical evidence and reproduction steps for the developer.

Outputs: `report.html`, `report.pdf`, `report.json` (machine-readable, for CI or a dashboard).

## Quick start

```bash
npm install                      # Node >= 22.18 (runs TypeScript directly, no build step)
npm run fixture                  # deliberately broken test site on http://127.0.0.1:4173/
node src/cli.ts http://127.0.0.1:4173/ --allow-private --pdf --business "Sunrise Bakery" --out out
npm test                         # 14 tests, including an end-to-end audit of the fixture
npm run serve                    # web form on http://localhost:8080
```

## Two engines

| | `--engine static` (default) | `--engine browser` |
|---|---|---|
| Needs | Node only | Node + Chromium (`npx playwright install chromium`) |
| Broken links, images, CSS, JS files | yes | yes |
| Viewport, fixed-width layouts | yes | yes |
| Spelling, placeholder text, SEO, HTTPS, insecure forms | yes | yes |
| axe-core accessibility | yes, in jsdom (no colour contrast) | yes, full, in Chromium |
| Desktop + mobile (Pixel 7) screenshots | no | yes |
| Overlapping buttons/links, with a marked screenshot | no | yes |
| Sideways scrolling on phones, tap-target size | no | yes |
| JavaScript console errors, failed requests | no | yes |
| Lighthouse mobile performance score | no | yes (`WEBDOCTOR_LIGHTHOUSE=0` to skip) |

The static engine never executes page JavaScript (jsdom `runScripts: 'outside-only'`), so it is safe to point at untrusted sites from a shared server.

**Status of the browser engine:** written and type-checked, but not yet run.
The build workspace could not download a Chromium binary. Run it once on any
machine with Chromium before relying on it:
`node src/cli.ts http://127.0.0.1:4173/ --allow-private --engine browser --out out-browser`.
Expected extra findings on the fixture: the "Order now" button hidden under the
promo banner, the `trackOrder` console error, the menu table overflowing on mobile,
and low-contrast text on the menu page.

## AI diagnosis (optional)

`--ai` rewrites the report's diagnosis paragraph with Claude (`claude-opus-5-6`,
low effort, server-side refusal fallbacks on). Only issue titles, severities and
page counts are sent, never page content, so text on an audited site cannot
steer the model. Any failure falls back to the built-in deterministic diagnosis.

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Override the model with `WEBDOCTOR_MODEL`. Claude Opus 5.6 needs 30-day data retention on the Anthropic account. Not yet run against the live API.

## Safety built in

- SSRF guard: only http/https, no embedded credentials, and any host resolving to loopback, private, link-local (cloud metadata), CGNAT or multicast ranges is refused. Every redirect hop is re-checked, and in browser mode every browser request is routed through the same guard.
- `--allow-private` / `WEBDOCTOR_ALLOW_PRIVATE=1` exist only for auditing your own local fixture.
- Optional host allow-list (`allowedHosts`) for "customer-authorised sites only" plans.
- Polite crawling: robots.txt, page budget, HEAD for external links, one fetch per resource per run.
- Read-only: forms are never submitted.
- Web form: per-IP rate limit, request size limit, job queue with fixed concurrency, reports served with a strict CSP and `nosniff`.

## Layout

```
src/
  cli.ts, server.ts          entry points
  audit.ts                   orchestrator (crawl → checks → score)
  crawl.ts, fetcher.ts       BFS crawler, SSRF-safe fetch, robots.txt
  safety.ts                  URL / IP validation
  checks/                    static checks (links, images, mobile, performance, security, seo, content, a11y)
  browser/                   Playwright engine, in-page overlap/overflow detection, Lighthouse
  report/                    impact catalogue, scoring, grouping, HTML, PDF, AI diagnosis
fixtures/site/               "Sunrise Bakery" test site with planted defects
test/                        node:test suites + fixture server
samples/sunrise-bakery/      sample report (HTML, PDF, JSON)
```

## Scoring

Each rule's penalty is its severity weight (critical 15, high 8, medium 3, low 1)
times `1 + log2(occurrences)`, capped at 3× the weight, so a rule repeated on 50
pages cannot sink the score alone. Score = `100 × e^(−penalty/120)`.

## Configuration (server)

| Variable | Default | |
|---|---|---|
| `PORT` | 8080 | |
| `WEBDOCTOR_ENGINE` | static | `browser` for the full check |
| `WEBDOCTOR_MAX_PAGES` | 10 | |
| `WEBDOCTOR_CONCURRENCY` | 2 | audits in parallel |
| `WEBDOCTOR_RATE_PER_HOUR` | 5 | per client IP |
| `WEBDOCTOR_DATA` | data/jobs | report storage |
| `CHROMIUM_PATH` | Playwright's | custom Chromium |

## Deploy (Render)

`render.yaml` is a Render Blueprint for a Docker web service in Singapore.

| Stage | Image | Render plan | Cost (Render's list price, Dec 2026) |
|---|---|---|---|
| 1. Free quick check | `Dockerfile` (Node only) | `free` (512 MB, sleeps when idle) | $0 |
| 2. Paid full check | `Dockerfile.browser` (Playwright + Chromium) | `1c-2g` (1 CPU, 2 GB) | $25/month |

1. Push this folder to a GitHub repository.
2. In Render, choose New > Blueprint and pick the repository. Render reads `render.yaml`.
3. Deploys wait for the GitHub checks to pass (`autoDeployTrigger: checksPass`).

`.github/workflows/ci.yml` runs type-checks and tests, builds both images, and runs
the browser engine against the fixture, failing if the overlap, console-error,
mobile-overflow or contrast defects are not found. The browser report is uploaded
as a build artifact.

Reports are kept in `/tmp` and in memory, so they disappear when the service
restarts. Add a database and object storage before selling monitoring plans.

## Next steps to go live

1. Let the GitHub workflow run the browser engine and fix anything it turns up.
2. Persist jobs (SQLite/Postgres) instead of in-memory; add accounts, Razorpay checkout, scheduled monitoring and email alerts.
3. Domain-ownership check (DNS TXT or meta tag) before full audits and monitoring.
