# Hosting WebDoctor AI for free

WebDoctor has two parts:

- **The server** (`src/server.ts`): the audit runner. It has a plain form at `/`, a JSON API at `/api/*`, the reports at `/jobs/<id>/report.{html,pdf,json}`, and the front end at `/app/`. It runs on a free **Hugging Face Space** (Docker SDK, CPU basic).
- **The front end** (`site/`): a static page. It runs on **GitHub Pages**, and points at the server through `site/config.js`.

Neither part needs an API key. The optional AI fix plan runs in each visitor's browser with the visitor's own Claude key, sent straight to the Claude API; the server never receives one. Nothing here costs money. Nothing has been deployed yet: the account steps below are for the repository owner.

## Run the server locally

```bash
npm ci
npm run serve                          # tsx, no build step; http://localhost:7860
# or the production way
npm run build && npm start             # node dist/server.js
```

Open http://localhost:7860/app/ for the full app. On Windows PowerShell, set variables with `$env:WEBDOCTOR_ALLOW_PRIVATE="1"; npm run serve`. On Linux/macOS: `WEBDOCTOR_ALLOW_PRIVATE=1 npm run serve`.

Without `WEBDOCTOR_ALLOW_PRIVATE=1` the server refuses `localhost`, private and link-local addresses, by design. Use it only to check a local fixture.

## Server settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 7860 | Port to listen on (7860 is what Hugging Face Spaces expects). |
| `WEBDOCTOR_DATA` | `data/jobs` | Folder for each job's reports. In the Docker images: `/tmp/webdoctor-jobs`. |
| `WEBDOCTOR_MAX_PAGES` | 10 | Pages crawled per audit. |
| `WEBDOCTOR_CONCURRENCY` | 2 | Audits run at the same time; the rest wait in a queue. |
| `WEBDOCTOR_RATE_PER_HOUR` | 5 | Audits one client IP may start per hour. |
| `WEBDOCTOR_TIMEOUT_MS` | 10000 | Timeout for each request during an audit. |
| `WEBDOCTOR_MAX_JOBS` | 200 | Finished jobs kept; older ones are deleted with their files. |
| `WEBDOCTOR_ALLOWED_HOSTS` | (none) | Comma-separated hostnames. If set, only these may be audited. |
| `WEBDOCTOR_ALLOW_PRIVATE` | off | `1` allows private and loopback targets. Only for local testing. |
| `WEBDOCTOR_TRUST_PROXY` | on | Uses the first `X-Forwarded-For` address for the rate limit. Set `0` when the server is reached directly, not through a proxy. |
| `WEBDOCTOR_CORS_ORIGINS` | (none) | Extra comma-separated browser origins allowed to call `/api/*`. `https://surathdurgaprasad.github.io` and `http://localhost:*` are always allowed. |
| `WEBDOCTOR_SITE_DIR` | `./site` if it exists | Folder served at `/app/`. Only the front end's own files are served. |
| `WEBDOCTOR_CHROMIUM_PATH` | (none) | Chromium used to print the PDF (otherwise Playwright's, then the pdfkit fallback). |

## JSON API

| Request | Answer |
| --- | --- |
| `GET /api/health` | `{"ok":true,"service":"webdoctor","maxPages":10,"ratePerHour":5}` |
| `POST /api/audit` with `{"url":"https://www.example.com"}` | `202` and the job, or `400`/`429` with `{"error": "..."}` |
| `GET /api/jobs/<id>` | `{"id","url","state","score","error","files":{"html","pdf","json"}}`; `state` is `queued`, `running`, `done` or `failed` |

Browsers from the allowed origins get CORS headers on these and on `report.json`. Preflight requests allow `content-type` and `x-anthropic-key`; the server ignores that header, never stores or logs it, and does not use any Claude key.

## Safety built in

- Targets must be http or https, with no user name or password in the address. Hosts that are, or resolve to, loopback, private, link-local (cloud metadata), CGNAT or multicast addresses are refused before the job is queued, and again on every connection and redirect during the audit (`blockPrivate` in `src/http.ts`), which also closes the DNS-rebinding gap.
- robots.txt is followed, the page budget is fixed, external links are checked with HEAD, and forms are never submitted. The audit never runs a page's JavaScript.
- Per-IP rate limit, a 4 KB limit on request bodies, a job queue with fixed concurrency. Reports are served with `Content-Security-Policy: default-src 'none'`, `nosniff` and `no-referrer`; `/app/` has its own CSP that allows only Google Fonts, esm.sh (the Claude SDK) and api.anthropic.com.

## Docker images

| Image | File | PDF made by | Memory |
| --- | --- | --- | --- |
| Quick check | `Dockerfile` | pdfkit fallback (no browser) | fits 512 MB |
| With Chromium | `Dockerfile.browser` | Playwright's Chromium, same look as the HTML report | about 1 GB |

```bash
docker build -t webdoctor .
docker run --rm -p 7860:7860 webdoctor
docker build -f Dockerfile.browser -t webdoctor-browser .
```

Both images compile TypeScript in a build stage, make the sample report for `/app/` from the broken test fixture, run as the `node` user (uid 1000), listen on `${PORT:-7860}` and contain no secrets.

## Hugging Face Space (the server)

The free CPU basic hardware has enough memory for either image. A free Space sleeps after a while without visitors and wakes on the next visit, which can take a minute; the front end waits and says so. Reports live in `/tmp` and in memory, so they disappear when the Space restarts or sleeps.

1. On huggingface.co, create a new Space: SDK **Docker**, hardware **CPU basic (free)**. Note its name, for example `your-name/webdoctor-ai`.
2. Create a Hugging Face access token with write access.
3. In this GitHub repository, add the secret `HF_TOKEN` (the token) and the variable `HF_SPACE` (`your-name/webdoctor-ai`).
4. Run the **deploy-hf-space** workflow from the Actions tab. Pick `quick` (Node only) or `browser` (Chromium PDFs). It copies `hf-space/README.md` over `README.md` in the pushed copy, so the Space gets its settings card (`sdk: docker`, `app_port: 7860`).

If the secret or the variable is missing, the workflow stops with a notice and pushes nothing.

## GitHub Pages (the front end)

`.github/workflows/pages.yml` runs on every push to `main` and by hand. It installs from `package-lock.json`, runs `npm run site:sample` to make `site/report.html` and `site/sample-report.json`, and publishes `site/`. The deploy job is skipped while the repository is private.

1. Make the repository public.
2. In Settings > Pages, set the source to **GitHub Actions**.
3. Optional: add the repository variable `WEBDOCTOR_API_BASE` with the Space's URL, for example `https://your-name-webdoctor-ai.hf.space`. The workflow writes it into `site/config.js`, and the page runs live checks against the Space. Without it, the page runs in demo mode: the sample check-up, the sample report and its fix plan.

The page uses relative paths, so it works under `https://surathdurgaprasad.github.io/webdoctor-ai/`. It loads its fonts from Google Fonts and, only when a visitor asks for an AI plan, the Claude SDK from esm.sh.

## CI

`.github/workflows/ci.yml` runs on every push: `npm ci`, installs Playwright's Chromium (the PDF test needs it), `npm run typecheck`, `npm test`, `npm run test:site`, `npm run build`, the compiled CLI's `--help`, and `npm run demo`, on Node 22 and 24. The demo report is uploaded as the `demo-report` artifact. A second job builds both Docker images and checks that the quick-check image answers `/healthz`, serves the form, `/app/` and `/api/health`.

## Ideas for later

- Keep jobs in a small database instead of memory, so reports survive a restart.
- A domain-ownership check (DNS TXT record or meta tag) before checking a site.
- Scheduled re-checks with an email when something breaks.
