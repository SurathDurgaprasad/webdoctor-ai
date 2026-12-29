# Contributing to WebDoctor AI

Thanks for helping. Bug reports, new checks, clearer wording and fixes are all welcome.

## Before you start

- Open an issue first for a large change, so we can agree on the approach.
- Be kind and specific in issues and reviews.

## Working on the code

```bash
npm ci
npm run serve          # http://localhost:7860/app/
npm run typecheck
npm test               # vitest suites (one PDF test needs: npx playwright install chromium)
npm run test:site      # front-end tests, no packages needed
```

- The tests make no real network calls; fixtures are served on localhost. Keep it that way.
- A new check needs a rule in `src/rules.ts` with a plain-English `why` and `fix` written for a small-business owner, a planted defect in `fixtures/broken-site/`, and a test that finds it.
- Keep the front end a static page with no build step and no inline scripts (the `/app/` CSP blocks them).
- Never log, store or send a visitor's Claude key anywhere but the Claude API call they asked for.
- Fixture data must be invented: example.com addresses and +91 90000 000XX numbers.

## Translations

Any Telugu, Hindi or Tamil string must be listed in [`NATIVE_REVIEW.md`](NATIVE_REVIEW.md) with the status "needs native-speaker review". Native speakers who can review those strings are especially welcome.

## Pull requests

- One topic per pull request, with tests for what changed.
- Say what you ran and what passed.
- By contributing you agree that your work is released under the MIT licence in [LICENSE](LICENSE).
