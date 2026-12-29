# webdoctor

webdoctor is a command-line website auditor built with Node.js and TypeScript. It crawls a site's own pages, respects `robots.txt`, and checks six areas: links, images, speed, SEO, security and accessibility. Each problem gets a severity, a plain-English "why it matters" and "how to fix it" written for a non-technical small-business owner, and the list of affected URLs. Each area gets a score from 0 to 100.

It runs as a command-line tool and as a small web server with a form (`npm run serve`, see [HOSTING.md](HOSTING.md)). It writes three kinds of report:

- **HTML**: a single self-contained page that works offline.
- **PDF**: the HTML report printed by Playwright's Chromium. If Chromium can't start, webdoctor builds a plainer PDF with pdfkit instead.
- **JSON**: machine-readable output that follows [`schema/report.schema.json`](schema/report.schema.json) (JSON Schema 2020-12).

## Setup

Requirements: Node 20 or newer (built and tested on Node 24, Windows 11). Everything installs into the project folder. Nothing is installed globally.

```bash
npm install          # Playwright is pinned; it does not download browsers by itself
npm run build        # compiles src/ to dist/
```

To make PDFs, webdoctor needs a Chromium. It first tries Playwright's default browser. If that is missing, it looks in Playwright's browser cache (`%LOCALAPPDATA%\ms-playwright`, `~/.cache/ms-playwright`) for any `chromium-*` or `chromium_headless_shell-*` revision. You can also point `WEBDOCTOR_CHROMIUM_PATH` at a Chrome or Chromium executable. If no browser is found, the pdfkit fallback is used.

## Usage

```bash
node bin/webdoctor.js audit https://example.com --out report --format html,pdf,json
# or, without building:
npm run audit -- https://example.com --out report --format html,pdf,json
```

| Option | Default | Meaning |
| --- | --- | --- |
| `-o, --out <dir>` | `report` | Output folder. Files are named `report.html`, `report.pdf` and `report.json`; `report.schema.json` is copied next to the JSON. |
| `-f, --format <list>` | `html,json` | Any of `html`, `pdf`, `json`, separated by commas. |
| `--max-pages <n>` | 20 | Most HTML pages to crawl on the same origin. |
| `--timeout <ms>` | 10000 | Timeout for each request. A link that takes longer is reported as "never finishes loading". |
| `--concurrency <n>` | 6 | Number of requests made in parallel. |
| `--no-links` | | Skip checking `<a href>` targets. |
| `--no-external` | | Don't request links or files on other domains. |
| `--insecure` | off | Accept self-signed TLS certificates. Use it only for local testing. |
| `--fail-under <score>` | | Exit with code 1 if the overall score is below this value (useful in CI). |
| `-q, --quiet` | | Print only the summary. |

Exit codes: `0` success, `1` score below `--fail-under`, `2` usage error (bad URL, unknown format), `3` unexpected error.

To try it on the bundled fixtures without any network (it starts a local HTTPS server, audits it and stops the server):

```bash
npm run demo                # broken fixture  -> output/broken-site/report.{html,pdf,json}
npm run demo -- clean-site  # clean fixture   -> output/clean-site/...
```

## What is checked

| Area | Checks (rule ids) |
| --- | --- |
| Links | start page fails to load (`site-start-page-failed`), 4xx/5xx (`link-broken`), timeouts (`link-timeout`), unreachable hosts (`link-unreachable`) |
| Images | missing alt (`image-missing-alt`), files over 300 KB (`image-oversized`), missing width/height (`image-missing-dimensions`), broken src (`image-broken`) |
| Speed | server response over 800 ms, page weight over 1 MB, more than 30 requests, render-blocking `<script>` in `<head>`, text files over 1 KB sent without gzip/br, static files without Cache-Control max-age or Expires |
| SEO | title missing or not 10-60 characters, meta description, exactly one h1, canonical, `lang`, phone viewport tag (`seo-viewport-missing`), robots `noindex` (meta tag or X-Robots-Tag), `sitemap.xml` (or the one named in robots.txt), Open Graph og:title, og:description and og:image |
| Security | HTTPS, HSTS, CSP, X-Content-Type-Options, X-Frame-Options or CSP frame-ancestors, Referrer-Policy, mixed content (http:// files or form actions on https pages), cookie flags Secure, HttpOnly and SameSite |
| Accessibility | axe-core (WCAG 2.0/2.1 A and AA tags) run inside jsdom, plus built-in checks for heading order, colour contrast (where colours are computable from inline styles) and vague link text ("click here"). If axe-core cannot run, built-in checks for alt text, form labels, `lang`, page title and link names are used instead. |

**Scoring.** Each area starts at 100. Every finding subtracts points by severity (critical 30, high 15, medium 7, low 3, info 0). A finding that affects many URLs costs more, up to twice as much, with diminishing returns. The overall score is the mean of the six area scores. See `src/scoring.ts`.

## Web server and hosting

```bash
npm run serve                 # form on http://localhost:8080 (tsx, no build)
npm run build && npm start    # production: node dist/server.js
```

The server queues audits, rate-limits each client and refuses private, loopback and cloud-metadata addresses on every connection (SSRF guard in `src/safety.ts`). `Dockerfile`, `Dockerfile.browser`, `render.yaml`, the CI workflow and the landing page in `site/` are described in [HOSTING.md](HOSTING.md).

## Environment variables

No API keys or secrets are needed. Copy `.env.example` if you want to override defaults. The server's settings are listed in [HOSTING.md](HOSTING.md). webdoctor reads these from the process environment (it does not load `.env` files itself):

| Variable | Purpose |
| --- | --- |
| `WEBDOCTOR_CHROMIUM_PATH` | Chromium or Chrome executable used for the PDF. Optional. |
| `WEBDOCTOR_USER_AGENT` | User-Agent sent while crawling. robots.txt rules are matched against it. Optional. |

## Architecture

```
src/
  cli.ts            commander CLI; validates arguments, lazy-loads the heavy modules
  server.ts         web form, job queue, rate limit, report downloads (npm run serve / npm start)
  safety.ts         SSRF guard: target validation and a public-only DNS lookup for http.ts
  audit.ts          runAudit(): crawl -> fetch sub-resources and links -> sitemap -> checks -> scores
  crawler.ts        same-origin BFS crawl, robots.txt aware, parses pages with jsdom
  http.ts           node:http/https client: raw headers, every Set-Cookie, bytes on the wire, timeouts
  robots.ts         robots.txt parser (groups, Allow/Disallow, * and $, Sitemap)
  rules.ts          rule catalogue: severity + plain-English title/why/fix, thresholds
  context.ts        AuditContext and FindingCollector (merges repeated occurrences per rule)
  scoring.ts        0-100 score per area and overall
  checks/           links, images, speed, seo, security, accessibility (axe-core + built-in rules)
  report/html.ts    self-contained HTML report
  report/pdf.ts     Chromium PDF (finds a cached Playwright Chromium) with a pdfkit fallback
  report/json.ts    JSON output, matching schema/report.schema.json
fixtures/
  broken-site/      site with planted defects (+ _server.json: headers, delays, generated files)
  clean-site/       well-built site that should score high
tests/              vitest suites; helpers/fixture-server.ts serves fixtures over HTTP or HTTPS
site/               static landing page (checks, how it works, proposed prices)
scripts/            demo.ts (serve, audit and stop), shot.cjs and printshot.cjs (screenshots for manual review)
```

## Languages and native review

The product contains no Telugu, Hindi or Tamil text. [`NATIVE_REVIEW.md`](NATIVE_REVIEW.md) lists 0 strings. Any such string added later must be listed there with the status "needs native-speaker review".

## Sample data

Every business, person, phone number (+91 90000 000XX) and email address (example.com) in the fixtures is invented.

## Testing

See [TESTING.md](TESTING.md). Run the tests with `npm test`.
