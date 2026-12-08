# CLAUDE.md — `nohotfix/report-results`

Orientation for a contributor or an AI agent working in this repo. Read this first, then jump to
[`docs/`](docs/README.md) for depth and to [`.claude/`](.claude) for the agents/commands.

## What this repo is

A **GitHub Action** with two entry points. `nohotfix/report-results` reports automated test results to
NoHotfix in one CI step; `nohotfix/report-results/deployment` reports that a component was deployed to
an environment (a claim attributed to the CI token — NoHotfix records it, never verifies it). It parses a runner's **JUnit XML**, pulls each test's `[nhf:<ci_key>]`
annotation, and POSTs the results to the NoHotfix **056 ingest endpoint**. It is **stateless**: NoHotfix
records what CI reported; the Action does not run or verify tests, and holds no state of its own.
Results feed a run by `ci_key` + environment + time; the `commit` and `component` are attribution.

**Its role in the product.** This Action is the **permanent universal fallback** on-ramp. The first-party
reporters (`nohotfix/ci-reporters`) give a nicer per-runner experience, but *any* runner that can emit
JUnit XML can report through this Action forever. Its value is breadth of **verified JUnit dialects** —
see [`docs/junit-dialects.md`](docs/junit-dialects.md).

**Golden rule:** a NoHotfix-side problem (bad token, unreachable API, unknown `ci_key`, an ignored
deployment) is reported
honestly but **never red-fails the customer's build** unless they opt in with `fail-on-error: true`.
See [`docs/resilience.md`](docs/resilience.md).

## Module map (`src/`)

The flow is: **inputs → parse JUnit (server-side) → extract `ci_key` (server-side) → idempotency →
submit → disposition/step-summary**. Note the Action ships the **raw XML** to the server, which does the
JUnit parse and `ci_key` extraction — there is no client-side XML parser here.

| Module | Responsibility |
|---|---|
| `src/main.ts` | Results orchestrator. Resolves config, expands the `junit` glob, submits each file, aggregates, publishes, and routes every problem through the warn-vs-fail `gate()`. |
| `src/deployment.ts` | Deployment entry logic: `resolveDeploymentConfig()` (version/commit default `GITHUB_SHA`, url defaults to the run URL), dry run via `GET /api/ci/ping?environment=`, `POST /api/ci/deployments`, outputs. An `ignored` outcome never fails the step. |
| `src/deployment-main.ts` | ncc entry for the deployment bundle (`void runDeployment()`). |
| `src/transport.ts` | `requestWithRetry()` — shared bearer-auth request; bounded retry on network/5xx/429 honoring `Retry-After`; never throws. |
| `src/gate.ts` | `gate()` — the shared warn-by-default / fail-on-error switch. |
| `src/inputs.ts` | `resolveConfig()` — reads/validates the Action inputs (`ConfigError` on misconfig). `commit` defaults to `GITHUB_SHA` and is optional (no error when absent); `component` optional; **never defaults `environment`**. Shared input helpers. |
| `src/submit.ts` | `submitFile()` — POSTs one file's raw XML to `/api/ci/results?environment=[&commit=][&component=]` (absent values omitted) with a bearer token + idempotency key. Owns the `Disposition` response type. |
| `src/disposition.ts` | `aggregate()` (union per-file results) + `renderSummary()` (the step-summary markdown) + `publishDisposition()` (write summary + set outputs). |
| `src/idempotency.ts` | `deriveIdempotencyKey()` — content-addressed `sha256((commit ?? '')\0environment\0bytes)` so matrix shards union and true retries dedupe. |
| `src/errors.ts` | The operational-error taxonomy (`auth`/`malformed`/`rate_limited`/`server`/`network`/`no_file`) + `kindForStatus()` + `isRetriable()`. |
| `src/constants.ts` | `DEFAULT_API_BASE_URL`, retry bounds (`MAX_ATTEMPTS`, `BASE_BACKOFF_MS`). |
| `action.yml` | The results manifest — inputs/outputs; `runs.main = dist/index.js` (node20). |
| `deployment/action.yml` | The deployment manifest; `runs.main = ../dist/deployment/index.js` (node20). |
| `examples/{playwright,vitest,jest,cypress}` | Standalone example apps proving each runner's JUnit dialect carries a `ci_key`. |

## House rules

- **Toolchain:** npm + [`@vercel/ncc`](https://github.com/vercel/ncc). Node ≥20. TypeScript `strict`.
- **Scripts** (`package.json`): `npm run build` (two ncc bundles: `src/main.ts` → `dist/index.js`,
  `src/deployment-main.ts` → `dist/deployment/index.js`) ·
  `npm run typecheck` (`tsc --noEmit`) · `npm run lint` (`eslint src`) · `npm test` (`vitest run`).
- **`dist/` is never committed to `main`.** It is `.gitignore`d and built **on release** and attached to
  the release tag (build-on-release). Do **not** stage or commit `dist/`. See
  [`docs/releasing.md`](docs/releasing.md).
- **Tests run under Vitest** and cover only `src/**/*.spec.ts` — the `examples/` run under their own
  runners, never Vitest.
- Verify locally with `/verify` (`npm ci && npm run build && npm run typecheck && npm run lint && npm test`).

## Where to look

- **`docs/`** — start at [`docs/README.md`](docs/README.md). Shared principles (what-is-nohotfix,
  ingestion-contract, conventions, resilience, testing, releasing) + repo-specific
  ([`architecture.md`](docs/architecture.md), [`junit-dialects.md`](docs/junit-dialects.md)).
- **`.claude/agents/`** — `action-maintainer` (internals + release), `junit-dialect-expert` (per-runner
  JUnit + `ci_key`), `contract-drift-auditor` (payload vs 056).
- **`.claude/commands/`** — `/add-example <runner>`, `/verify`, `/contract-check`, `/release <version>`.

The **ingestion contract** is canonical in NoHotfix feature 056; this repo carries a *thin mirror* only
([`docs/ingestion-contract.md`](docs/ingestion-contract.md)) plus a `/contract-check` drift guard. Every
other doc is self-contained — you never need to open `nohotfix.com` to work here.
