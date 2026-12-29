---
title: WebDoctor AI
emoji: 🩺
colorFrom: indigo
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: Free website check-up with plain-language fixes
---

# WebDoctor AI

Free, open-source website check-up: broken links, images, speed, search (SEO),
security and accessibility, explained in plain language, with HTML, PDF and JSON
reports.

- `/` is a simple form that runs a check (no JavaScript needed).
- `/app/` is the full app: live checks, the sample report, and a fix plan. The fix
  plan works in template mode for free; add your own Claude API key in the page to
  have Claude write it. Your key stays in your browser and goes only to the Claude
  API. This Space never receives it.
- `/api/health`, `POST /api/audit`, `GET /api/jobs/<id>` are the JSON API the
  GitHub Pages front end uses.

Only check websites you own or manage. Public pages are read, robots.txt is
followed and forms are never submitted. Each visitor can start a few checks an
hour.

Source code, licence and setup: https://github.com/SurathDurgaprasad/webdoctor-ai
