# WebDoctor AI

**A free, open-source check-up for your website, with the fixes explained in plain language.**

WebDoctor reads a site's public pages and checks six areas: links, images, speed, search (SEO), security and accessibility. Every problem comes with why it matters to a small business and how to fix it, and you get the report as a web page, a PDF and JSON. A fix plan puts the most urgent fixes first. Add your own Claude API key and Claude writes that plan for your site.

<!-- Add a screenshot here: docs/screenshot.png (the check-up page with a fix plan) -->

**Live demo:** coming soon (link placeholder).

## Features

- **Six areas, each scored 0 to 100**: broken links, image problems, speed, SEO, security headers and WCAG accessibility (axe-core).
- **Plain-language report**: what is broken, why it costs you customers, how to fix it, and the pages it was found on.
- **Three report formats**: a self-contained HTML page, a PDF (printed by Chromium, or built with pdfkit when no browser is available) and JSON that follows [`schema/report.schema.json`](schema/report.schema.json).
- **Fix plan**: free in template mode, written from the report itself. With your own Claude API key, Claude groups and orders the fixes for your site.
- **Safe to host in public**: refuses private and cloud-metadata addresses on every connection, follows robots.txt, never submits forms, and limits checks per visitor.
- **Runs anywhere**: a command-line tool, a small web server with a JSON API, a static front end for GitHub Pages, and a Docker image for a free Render web service.

## Bring your own Claude key

The check-up itself needs no key. The AI fix plan uses the visitor's own Claude API key:

1. Open **Your Claude key** in the page header and paste a key from [platform.claude.com/settings/keys](https://platform.claude.com/settings/keys).
2. Leave **Remember on this device** unticked to keep the key only until the tab closes (sessionStorage), or tick it to keep it in this browser (localStorage). **Remove key** deletes it.
3. Press **Write the plan with Claude** on any report.

How the key is handled:

- The key stays in your browser. The page calls the Claude API directly from your browser with the official SDK ([`@anthropic-ai/sdk`](https://www.npmjs.com/package/@anthropic-ai/sdk) 1.25.0, loaded from esm.sh), so the WebDoctor server never receives it and nothing stores it on a server.
- It is sent only with your own fix-plan requests, never put in a URL and never logged.
- Usage is billed to your own Anthropic account.
- Models: Claude Opus 5.6 (default), Claude Sonnet 5.6 or Claude Haiku 5.5, chosen in the same dialog.
- Without a key the page says **Template mode** and the plan is built from the report's own text.

Only the report's findings (titles, explanations, scores and a few example addresses) go to Claude, not the pages themselves.

## Run it locally

You need Node.js 20 or newer and git.

```bash
git clone https://github.com/SurathDurgaprasad/webdoctor-ai.git
cd webdoctor-ai
npm ci
npm run serve
```

Then open http://localhost:7860/app/ for the full app, or http://localhost:7860/ for the plain form. `npm run serve` runs the TypeScript directly with tsx; for production use `npm run build && npm start`. Set `PORT` to use another port.

To see the sample report and its fix plan in the app, make them once (this audits the bundled broken test site on localhost):

```bash
npm run site:sample   # writes site/report.html and site/sample-report.json
```

The server refuses `localhost` and private addresses by design. To check your own local test site, start the server with `WEBDOCTOR_ALLOW_PRIVATE=1`.

### Command line

```bash
npm run build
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

Try it on the bundled fixtures:

```bash
npm run demo                # broken fixture  -> output/broken-site/report.{html,pdf,json}
npm run demo -- clean-site  # clean fixture   -> output/clean-site/...
```

PDFs: webdoctor tries Playwright's Chromium, then any cached `chromium-*` revision, then `WEBDOCTOR_CHROMIUM_PATH`. With no browser it builds a plainer PDF with pdfkit. Run `npx playwright install chromium` for the printed look.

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

## Run the tests

```bash
npm ci
npx playwright install chromium   # one PDF test checks the Chromium path on purpose
npm run typecheck
npm test                          # vitest: audit, reports, safety, server and API suites
npm run test:site                 # node --test: fix plan, key storage and page checks (no packages needed)
```

See [TESTING.md](TESTING.md) for what each suite covers.

## Deploy for free

Two pieces, both on free plans with no card:

| Piece | Where | How |
| --- | --- | --- |
| Front end (`site/`) | GitHub Pages | `.github/workflows/pages.yml` publishes `site/` on every push to `main` once the repository is public. |
| Server (audit runner) | Render, free web service (Docker) | `render.yaml` (a Render Blueprint) builds `Dockerfile` and redeploys on every push to `main`. |

Short version (details in [HOSTING.md](HOSTING.md)):

1. Deploy the server on Render (next section).
2. Set the repository variable `WEBDOCTOR_API_BASE` to the Render URL (`https://webdoctor-ai.onrender.com`) and re-run the **pages** workflow, so the Pages front end runs live checks against it.
3. In the repository settings, set GitHub Pages to deploy from **GitHub Actions**.

### Deploy the backend free on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/SurathDurgaprasad/webdoctor-ai)

1. Sign up at render.com with your GitHub account. No card is needed.
2. Press the button above, or in the Render dashboard choose **New > Blueprint**.
3. Pick this repository and press **Apply**. Render reads `render.yaml`: one free Docker web service built from `Dockerfile`, health check `/healthz`, no secrets, `USE_SERVER_KEY=0` (visitors bring their own Claude key).
4. Check `https://webdoctor-ai.onrender.com/healthz` answers `ok` (Render shows the exact URL).

The free plan in plain words: 750 free hours a month per workspace, shared by all your free services (a sleeping service uses none); it sleeps after 15 minutes without visitors and takes about a minute to wake; there is no lasting disk, so reports vanish on a restart, redeploy or sleep; and when the hours run out Render suspends the service until next month instead of charging, as long as no payment method is on the account. **Don't add a payment method if you want it to stay free.** The free plan's 512 MB RAM is too little for `Dockerfile.browser`, so PDFs come from the pdfkit fallback rather than Chromium.

Point the GitHub Pages front end at it: in Settings > Secrets and variables > Actions > Variables, add the repository variable `WEBDOCTOR_API_BASE` = `https://webdoctor-ai.onrender.com` (your Render URL, no trailing slash), then re-run the **pages** workflow from the Actions tab.

`site/config.js` holds `apiBase`. Empty means the same origin: right when the server serves the page at `/app/`. On GitHub Pages with no `apiBase`, the page runs in demo mode with the sample report and its fix plan.

## Project structure

```
src/
  cli.ts            commander CLI; validates arguments, lazy-loads the heavy modules
  server.ts         web form, JSON API with CORS, job queue, rate limit, report downloads, /app/
  safety.ts         SSRF guard: target validation and a public-only DNS lookup for http.ts
  audit.ts          runAudit(): crawl -> fetch sub-resources and links -> sitemap -> checks -> scores
  crawler.ts        same-origin BFS crawl, robots.txt aware, parses pages with jsdom
  http.ts           node:http/https client: raw headers, every Set-Cookie, bytes on the wire, timeouts
  robots.ts         robots.txt parser (groups, Allow/Disallow, * and $, Sitemap)
  rules.ts          rule catalogue: severity + plain-English title/why/fix, thresholds
  context.ts        AuditContext and FindingCollector (merges repeated occurrences per rule)
  scoring.ts        0-100 score per area and overall
  checks/           links, images, speed, seo, security, accessibility (axe-core + built-in rules)
  report/           HTML, PDF (Chromium or pdfkit) and JSON reports
site/
  index.html        the front end: sample check-up, live check, fix plan, key settings
  app.js            page logic; talks to the server set in config.js
  plan.js           template fix plan, Claude request and key storage (no DOM, unit tested)
  config.js         apiBase for the WebDoctor server
render.yaml         Render Blueprint for the free server (Docker, /healthz)
fixtures/           broken-site (planted defects) and clean-site (should score high)
tests/              vitest suites; tests/site/ runs with node --test
scripts/            demo.ts (serve, audit and stop), screenshot helpers for manual review
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). The product has no Telugu, Hindi or Tamil text today; any such string added later goes in [`NATIVE_REVIEW.md`](NATIVE_REVIEW.md) for a native-speaker review, and help with those reviews is welcome too.

Every business, person, phone number (+91 90000 000XX) and email address (example.com) in the fixtures is invented.

## Licence

MIT. See [LICENSE](LICENSE).
