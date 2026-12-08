# Architecture — the stateless Action (two entry points)

`report-results` is a **stateless GitHub Action** with two entry points sharing one transport:

- **Results** (`uses: nohotfix/report-results@v1`, `action.yml` → `dist/index.js`) — ships a runner's
  JUnit report to `POST /api/ci/results` and reports back what the server did.
- **Deployment** (`uses: nohotfix/report-results/deployment@v1`, `deployment/action.yml` →
  `../dist/deployment/index.js`) — reports that a component is at a version on an environment, via
  `POST /api/ci/deployments`. A deployment is a claim attributed to the CI token; NoHotfix records it and
  does not verify it.

It holds no state, runs no tests, and parses no XML itself. It is the **permanent universal fallback**: any runner that emits JUnit can report through it forever
([`what-is-nohotfix.md`](what-is-nohotfix.md)).

## The results flow

```
inputs ─▶ expand junit glob ─▶ (per file) derive idempotency key ─▶ submit raw XML ─▶ aggregate ─▶ disposition
  │            │                       │                                │                  │            │
inputs.ts   main.ts               idempotency.ts                    submit.ts       disposition.ts  disposition.ts
                                                                        │                              │
                              server parses JUnit + extracts [nhf:ci_key]                  step summary + outputs
```

1. **Resolve inputs** (`inputs.ts` · `resolveConfig`) — validate `token`/`junit`/`environment`, resolve
   the optional `commit` (`GITHUB_SHA` fallback; absent is fine) and `component` (key-format checked),
   `api-url`, `idempotency-key` override, `fail-on-error`, `auth`. A misconfig throws `ConfigError`.
2. **Expand the glob** (`main.ts`) — `@actions/glob` turns `junit` into a file list (also matches a single
   literal path; supports globs + multiple files for matrix/shard fan-in). **Zero matches ⇒ `no_file`**
   (an operational error — [`resilience.md`](resilience.md)).
3. **Per file: derive the idempotency key** (`idempotency.ts` · `deriveIdempotencyKey`) — default is
   content-addressed `sha256((commit ?? '') \0 environment \0 fileBytes)`. Distinct shards → distinct bytes →
   distinct keys → results **union**; a true retry → identical bytes → identical key → the server
   **dedupes**; changed results → new key → last-write-wins. (A run-id key would collide across matrix
   legs and silently drop later legs — that's why it's content-addressed.)
4. **Submit** (`submit.ts` · `submitFile`) — POST the **raw XML** body to
   `/api/ci/results?environment=[&commit=][&component=]` (absent values omitted) with
   `Authorization: Bearer`, `Content-Type: application/xml`, and `Idempotency-Key`. The **server** does
   the JUnit parse + `[nhf:ci_key]` extraction + status mapping. Bounded retry on
   `network`/`server`/`rate_limited` with `Retry-After`-aware backoff lives in the shared
   `transport.ts` (`requestWithRetry`). Never throws — returns a discriminated `SubmitResult`.
5. **Aggregate** (`disposition.ts` · `aggregate`) — union each file's disposition (sum applied counts,
   concat `ignored`) and collect operational errors.
6. **Publish** (`disposition.ts` · `publishDisposition`/`renderSummary`) — write the GitHub **step
   summary** markdown (best-effort) and set the Action outputs (`accepted`, `ignored`,
   `applied-to-library`, `applied-to-open-runs`, `disposition-json`).
7. **Gate** (`gate.ts` · `gate`) — honest dispositions never fail; operational errors warn by default and
   fail only under `fail-on-error: true`.

## The deployment flow

```
inputs ─▶ build report ─▶ (dry run? GET /api/ci/ping?environment=) ─▶ POST /api/ci/deployments ─▶ outputs + summary
```

1. **Resolve inputs** (`deployment.ts` · `resolveDeploymentConfig`) — `token`, `environment`, `component`
   required; `version` and `commit` default to `GITHUB_SHA`; `url` defaults to the workflow run URL;
   `api-url`, `fail-on-error`, `dry-run`. Reuses the helpers in `inputs.ts`.
2. **Dry run** — calls only the ping with the environment, prints the would-be body, warns if the
   environment is not recognised, sends nothing.
3. **Report** — one `requestWithRetry` POST with a JSON body (`buildDeploymentReport`). No idempotency key:
   a repeated report of the same version comes back `unchanged`.
4. **Publish** — step summary plus outputs `outcome`, `kind`, `previous-version`, `reason`,
   `disposition-json`. An `ignored` outcome is a warning and **never** fails the step, whatever
   `fail-on-error` says.
5. **Gate** — transport and config errors go through the same `gate()` as the results entry.

## Module map

| Module | Owns |
|---|---|
| `main.ts` | Results orchestration. Entry point (`void run()`). |
| `deployment.ts` | Deployment entry logic: `resolveDeploymentConfig`, `buildDeploymentReport`, `runDeployment`, `renderDeploymentSummary`, the response types. |
| `deployment-main.ts` | Deployment ncc entry (`void runDeployment()`); kept separate so `deployment.ts` is testable. |
| `transport.ts` | `requestWithRetry` — shared bearer-auth request, bounded retry/backoff, never throws. |
| `gate.ts` | `gate()` — the shared warn-vs-fail switch. |
| `inputs.ts` | `resolveConfig`, `ConfigError`, `ResolvedConfig`, and the input helpers both entries share. |
| `submit.ts` | `buildResultsUrl`, `submitFile`, the `Disposition`/`IgnoredResult`/`SubmitResult` types. |
| `disposition.ts` | `aggregate`, `renderSummary`, `publishDisposition`, `AggregatedDisposition`. |
| `idempotency.ts` | `deriveIdempotencyKey` (content-addressing). |
| `errors.ts` | `OperationalError(Kind)`, `kindForStatus`, `isRetriable`. |
| `constants.ts` | `DEFAULT_API_BASE_URL`, `MAX_ATTEMPTS`, `BASE_BACKOFF_MS`, `COMPONENT_KEY_PATTERN` and the mirrored server limits. |
| `action.yml` | The results manifest — `runs: { using: node20, main: dist/index.js }`. |
| `deployment/action.yml` | The deployment manifest — `runs: { using: node20, main: ../dist/deployment/index.js }`. |

Nothing here parses JUnit or maps status client-side — that's deliberate. Keeping parsing server-side
means the Action stays tiny and every runner's dialect is handled in one place (the 056 endpoint), and the
Action only needs to know **how each runner writes the test name into JUnit** — see
[`junit-dialects.md`](junit-dialects.md).

## ncc build-on-release

`npm run build` produces two `@vercel/ncc` bundles: `dist/index.js` (from `src/main.ts`) and
`dist/deployment/index.js` (from `src/deployment-main.ts`).
`dist/` is **never committed to `main`** — it is built on release and attached at the tag. See
[`releasing.md`](releasing.md).
