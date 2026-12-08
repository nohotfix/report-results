# NoHotfix — Report results

Report your automated test results to [NoHotfix](https://nohotfix.com) in **one CI step**. No npm install, no change to your test code beyond one annotation per test.

> NoHotfix records what your CI reported; it does not run or verify your tests.

## Quick start

```yaml
- name: Run tests
  run: npx playwright test --reporter=junit   # any runner that emits JUnit XML

- name: Report results to NoHotfix
  if: always()                                  # report passes AND failures
  uses: nohotfix/report-results@v1
  with:
    token: ${{ secrets.NOHOTFIX_INGEST_TOKEN }}
    junit: results.xml
    environment: production
```

That's it. The commit is auto-detected (`GITHUB_SHA`) and recorded as attribution, the disposition prints in the job's **step summary**, an unknown test key never fails your build, and a matrix/sharded build just adds the same step to each shard.

## Setup (one time)

1. In NoHotfix → **Settings → Integrations**, create a CI token (shown once). Add it as a repository secret, e.g. `NOHOTFIX_INGEST_TOKEN`.
2. Give each automated test its NoHotfix **`ci_key`** by putting `[nhf:<ci_key>]` in the test name:
   ```ts
   test("checkout completes [nhf:checkout.smoke]", async () => { /* … */ });
   ```
3. Make your runner emit JUnit XML (built-in for Playwright/Vitest; `jest-junit` for Jest; a JUnit reporter for Cypress).

## Inputs

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `token` | ✅ | — | NoHotfix CI ingest token (store as a secret). |
| `junit` | ✅ | — | Path or glob to the JUnit report(s). Globs + multiple files supported. |
| `environment` | ✅ | — | The environment the results are for (e.g. `production`). Never defaulted. |
| `commit` | | `GITHUB_SHA` | Commit the results were produced from. Optional attribution: results without a commit are still accepted. For PR builds pass `${{ github.event.pull_request.head.sha }}`. |
| `component` | | — | The component these tests belong to (its key, e.g. `quote-api`). Optional attribution; it never creates a component. |
| `api-url` | | NoHotfix production | Override for staging / self-hosted. |
| `idempotency-key` | | content-addressed | Per-file content hash — safe for matrix shards and retries. Override only if you have a reason. |
| `fail-on-error` | | `false` | Fail the step on operational errors (auth/network/malformed/no-file). An unknown `ci_key` is **never** an error. |
| `auth` | | `token` | Only `token` is supported today (OIDC is a future option). |

## Outputs

`accepted`, `ignored`, `applied-to-library`, `applied-to-open-runs`, and `disposition-json` (the full aggregated disposition).

## Behavior

- **Sharded / matrix builds** — add the same step to each job; results union with no manual report-merging.
- **Resilient by default** — an unknown/stale `ci_key`, an empty report, or a partial suite is reported honestly but **never fails your job**. Operational errors (bad token, unreachable API) are warnings unless you set `fail-on-error: true`.
- **Idempotent** — re-running a workflow does not double-apply or corrupt state.
- **Matched by key, environment and time** — a result feeds an in-progress run when its `ci_key` and `environment` match and it arrives after the run started. The `commit` and `component` are recorded as attribution; they are not part of the match.

## The `environment` label

`environment` names **which deployment target** your test run is about (`production`, `staging`, …). It is part of how NoHotfix matches a result to a run — a result feeds an in-progress run when its **`ci_key`** and **`environment`** match and it was received **after the run started** — so it scopes the gate: results reported against `staging` never feed a `production` run (no cross-environment greens).

**Where it comes from:** in NoHotfix you define environments under **Settings → Environments**, and a **run** is given one of them when it's started. The string you pass here must **match that run's environment** (ignoring case and surrounding whitespace) for the results to feed that run's Go/No-Go gate. A run with no environment set is never matched.

```yaml
with:
  environment: production   # must equal the run's environment, character-for-character
```

Two cases worth distinguishing:

- **Test "last run" + Recent CI results timeline + readiness** — the environment is simply recorded with the result; it shows up there regardless.
- **A run's Go/No-Go gate** — requires the `environment` of an in-progress run, and a result received after that run started.

Tip: standardize on one spelling (e.g. always `production`) so your CI step and your runs never drift. There is no default — you must set it, precisely so a result can't silently satisfy the wrong environment's gate.

## Pull requests

On `pull_request`, `GITHUB_SHA` is the ephemeral merge commit. To attribute the results to the PR head instead, pass it explicitly:

```yaml
with:
  commit: ${{ github.event.pull_request.head.sha }}
```

## Reporting a deployment

The same repository ships a second action, `nohotfix/report-results/deployment`, that tells NoHotfix which version of a component you just deployed to an environment. Add it as the last step of your deploy job:

```yaml
- name: Report deployment to NoHotfix
  uses: nohotfix/report-results/deployment@v1
  with:
    token: ${{ secrets.NOHOTFIX_INGEST_TOKEN }}
    environment: staging
    component: quote-api
    version: ${{ steps.tag.outputs.version }}   # optional; defaults to GITHUB_SHA
```

> A deployment is a **claim attributed to your CI token**. NoHotfix records what your pipeline said was deployed; it does not verify what is actually running.

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `token` | ✅ | — | NoHotfix CI ingest token (the same secret as for results). |
| `environment` | ✅ | — | The environment you deployed to. Matched to an environment your organisation manages, ignoring case. |
| `component` | ✅ | — | The component key (letters, digits, `.`, `_`, `-`; 1–100 characters). |
| `version` | | `GITHUB_SHA` | The version deployed: a tag, a build number or a commit. |
| `commit` | | `GITHUB_SHA` | The commit the deployed version was built from. |
| `url` | | this workflow run | A link to the deployment. |
| `api-url` | | NoHotfix production | Override for staging / self-hosted. |
| `dry-run` | | `false` | Check the token and the environment with a ping, print the report it would send, send nothing. |
| `fail-on-error` | | `false` | Fail the step on operational errors (auth/network/malformed). |

**Outputs:** `outcome` (`recorded`, `unchanged` or `ignored`), `kind` (`first_record` or `change`), `previous-version`, `reason`, `disposition-json`.

**It never fails your deploy for a NoHotfix-side reason.** An `ignored` outcome (unknown environment, retired component, component limit) is a warning and never fails the step, even with `fail-on-error: true`. Network errors, 5xx and 429 are retried, then reported as a warning; 401/403/400 are warnings unless you set `fail-on-error: true`.

## Pointing at a non-production instance

```yaml
with:
  api-url: http://localhost:3001   # or your staging host
```

## Development & releasing (maintainers)

This repository is the **source of truth** for the Action.

```sh
npm install
npm run typecheck && npm run lint && npm test
npm run build      # two ncc bundles: src/main.ts -> dist/index.js, src/deployment-main.ts -> dist/deployment/index.js
```

- **`dist/` is not committed to `main`** — it is built and attached to each release tag (build-on-release). `main` holds source only; customers reference published tags (`@v1`), never `@main`.
- **CI** (`.github/workflows/ci.yml`) runs typecheck + lint + tests + a build, plus self-tests that prove both actions stay green against an unreachable API.

### Cutting a release

A release is **human-initiated**; the workflow does the mechanical part — no manual `dist` commit, no cross-repo steps:

```sh
gh release create v1.1.0 --generate-notes
```

`.github/workflows/release.yml` (on a published release) builds `dist/`, attaches it to the release tag, and moves the major tag (`v1`) to it. It runs inside this repo with the built-in `GITHUB_TOKEN`.

## Docs & tooling for contributors

Working on the Action itself (not just using it)? This repo is self-contained — start with
[`CLAUDE.md`](CLAUDE.md) for orientation and the module map, then [`docs/`](docs/README.md) for the
architecture, the JUnit-dialect matrix, resilience/testing/release principles, and the ingestion-contract
mirror. Claude Code agents + commands (`/add-example`, `/verify`, `/contract-check`, `/release`) live in
[`.claude/`](.claude).

