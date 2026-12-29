# Hosting webdoctor (WebDoctor AI)

The hosted product is `src/server.ts`: a web form where a customer enters their address, a queue that runs the audit, and the finished HTML, PDF and JSON reports. The landing page in `site/` is a static page that can be hosted anywhere.

Nothing here has been deployed yet. Every step that needs an account (GitHub, Render, a domain, payments) is for the owner to do.

## Run the server locally

```bash
npm install
npm run serve                          # tsx, no build step; http://localhost:8080
# or the production way
npm run build && npm start             # node dist/server.js
```

On Windows PowerShell, set variables with `$env:WEBDOCTOR_ALLOW_PRIVATE="1"; npm run serve`. On Linux/macOS: `WEBDOCTOR_ALLOW_PRIVATE=1 npm run serve`.

To try it against a local fixture, start one with `npm run demo` (it writes reports and stops) or serve `fixtures/clean-site/` with any static server, then run the server with `WEBDOCTOR_ALLOW_PRIVATE=1`. Without that variable the server refuses `localhost`, private and link-local addresses, by design.

## Server settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8080 | Port to listen on. |
| `WEBDOCTOR_DATA` | `data/jobs` | Folder for each job's reports. In the Docker images: `/tmp/webdoctor-jobs`. |
| `WEBDOCTOR_MAX_PAGES` | 10 | Pages crawled per audit. |
| `WEBDOCTOR_CONCURRENCY` | 2 | Audits run at the same time; the rest wait in a queue. |
| `WEBDOCTOR_RATE_PER_HOUR` | 5 | Audits one client IP may start per hour. |
| `WEBDOCTOR_TIMEOUT_MS` | 10000 | Timeout for each request during an audit. |
| `WEBDOCTOR_MAX_JOBS` | 200 | Finished jobs kept; older ones are deleted with their files. |
| `WEBDOCTOR_ALLOWED_HOSTS` | (none) | Comma-separated hostnames. If set, only these may be audited ("customer-authorised sites only"). |
| `WEBDOCTOR_ALLOW_PRIVATE` | off | `1` allows private and loopback targets. Only for local testing. |
| `WEBDOCTOR_TRUST_PROXY` | on | Uses the first `X-Forwarded-For` address for the rate limit. Set `0` when the server is reached directly, not through a proxy. |
| `WEBDOCTOR_CHROMIUM_PATH` | (none) | Chromium used to print the PDF (otherwise Playwright's, then the pdfkit fallback). |

## Safety built in

- Targets must be http or https, with no user name or password in the address. Hosts that are, or resolve to, loopback, private, link-local (cloud metadata), CGNAT or multicast addresses are refused before the job is queued, and again on every connection and redirect during the audit (`blockPrivate` in `src/http.ts`), which also closes the DNS-rebinding gap.
- robots.txt is followed, the page budget is fixed, external links are checked with HEAD, and forms are never submitted. The audit never runs a page's JavaScript.
- Per-IP rate limit, a 4 KB limit on the form body, a job queue with fixed concurrency. Reports are served with `Content-Security-Policy: default-src 'none'`, `nosniff` and `no-referrer`.

## Docker images

| Image | File | PDF made by | Memory |
| --- | --- | --- | --- |
| Quick check | `Dockerfile` | pdfkit fallback (no browser) | fits 512 MB |
| With Chromium | `Dockerfile.browser` | Playwright's Chromium, same look as the HTML report | about 1 GB |

```bash
docker build -t webdoctor .
docker run --rm -p 8080:8080 webdoctor
docker build -f Dockerfile.browser -t webdoctor-browser .
```

Both images compile TypeScript in a build stage (`npm run build`) and run `node dist/server.js`.

## Render

`render.yaml` is a Render Blueprint for a Docker web service in Singapore, with `/healthz` as its health check and deploys that wait for the GitHub checks (`autoDeployTrigger: checksPass`).

| Stage | Image | Render plan | Cost (Render's list price, Dec 2026) |
| --- | --- | --- | --- |
| 1. Free quick check | `Dockerfile` | `free` (512 MB, sleeps when idle) | $0 |
| 2. Chromium PDFs | `Dockerfile.browser` | a plan with at least 1 GB RAM | check Render's current price list |

1. Push the repository to GitHub.
2. In Render, choose New > Blueprint and pick the repository. Render reads `render.yaml`.
3. For stage 2, change `dockerfilePath` and `plan` in `render.yaml` and sync the Blueprint.

Reports are kept in `/tmp` and in memory, so they disappear when the service restarts or sleeps. Add a database and object storage before selling monitoring plans.

## CI

`.github/workflows/ci.yml` runs on every push: `npm ci`, installs Playwright's Chromium (the PDF test needs it), `npm run typecheck`, `npm test`, `npm run build`, the compiled CLI's `--help`, and `npm run demo`, on Node 22 and 24. The demo report is uploaded as the `demo-report` artifact. A second job builds both Docker images and checks that the quick-check image answers `/healthz` and serves the form.

## Landing page

`site/index.html` is a static landing page with the list of checks, how an audit works and the proposed prices. Its sample report frame loads `site/report.html`, which you make with:

```bash
npm run site:sample     # runs the demo on fixtures/broken-site and copies the report to site/report.html
```

Host `site/` on any static host (GitHub Pages, Cloudflare Pages). The page loads the Archivo font from Google Fonts.

## Next steps to go live (owner)

1. Let the GitHub workflow run and fix anything it turns up.
2. Persist jobs (SQLite or Postgres) instead of memory; add accounts, a payment checkout, scheduled monitoring and email alerts.
3. Add a domain-ownership check (DNS TXT record or meta tag) before full audits and monitoring.
