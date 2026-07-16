# Architecture — the stateless Action

`report-results` is a **single, stateless GitHub Action**. It holds no state, runs no tests, and parses no
XML itself — it ships a runner's JUnit report to NoHotfix's 056 endpoint and reports back what the server
did. It is the **permanent universal fallback**: any runner that emits JUnit can report through it forever
([`what-is-nohotfix.md`](what-is-nohotfix.md)).

## The flow

```
inputs ─▶ expand junit glob ─▶ (per file) derive idempotency key ─▶ submit raw XML ─▶ aggregate ─▶ disposition
  │            │                       │                                │                  │            │
inputs.ts   main.ts               idempotency.ts                    submit.ts       disposition.ts  disposition.ts
                                                                        │                              │
                              server parses JUnit + extracts [nhf:ci_key]                  step summary + outputs
```

1. **Resolve inputs** (`inputs.ts` · `resolveConfig`) — validate `token`/`junit`/`environment`, resolve
   `commit` (`GITHUB_SHA` fallback), `api-url`, `idempotency-key` override, `fail-on-error`, `auth`. A
   misconfig throws `ConfigError`.
2. **Expand the glob** (`main.ts`) — `@actions/glob` turns `junit` into a file list (also matches a single
   literal path; supports globs + multiple files for matrix/shard fan-in). **Zero matches ⇒ `no_file`**
   (an operational error — [`resilience.md`](resilience.md)).
3. **Per file: derive the idempotency key** (`idempotency.ts` · `deriveIdempotencyKey`) — default is
   content-addressed `sha256(commit \0 environment \0 fileBytes)`. Distinct shards → distinct bytes →
   distinct keys → results **union**; a true retry → identical bytes → identical key → the server
   **dedupes**; changed results → new key → last-write-wins. (A run-id key would collide across matrix
   legs and silently drop later legs — that's why it's content-addressed.)
4. **Submit** (`submit.ts` · `submitFile`) — POST the **raw XML** body to
   `/api/ci/results?commit=&environment=` with `Authorization: Bearer`, `Content-Type: application/xml`,
   and `Idempotency-Key`. The **server** does the JUnit parse + `[nhf:ci_key]` extraction + status
   mapping. Bounded retry on `network`/`server`/`rate_limited` with `Retry-After`-aware backoff. Never
   throws — returns a discriminated `SubmitResult`.
5. **Aggregate** (`disposition.ts` · `aggregate`) — union each file's disposition (sum applied counts,
   concat `ignored`) and collect operational errors.
6. **Publish** (`disposition.ts` · `publishDisposition`/`renderSummary`) — write the GitHub **step
   summary** markdown (best-effort) and set the Action outputs (`accepted`, `ignored`,
   `applied-to-library`, `applied-to-open-runs`, `disposition-json`).
7. **Gate** (`main.ts` · `gate`) — honest dispositions never fail; operational errors warn by default and
   fail only under `fail-on-error: true`.

## Module map

| Module | Owns |
|---|---|
| `main.ts` | Orchestration + the `gate()` (warn-vs-fail). Entry point (`void run()`). |
| `inputs.ts` | `resolveConfig`, `ConfigError`, `ResolvedConfig`. |
| `submit.ts` | `submitFile`, the `Disposition`/`IgnoredResult`/`SubmitResult` types, retry/backoff. |
| `disposition.ts` | `aggregate`, `renderSummary`, `publishDisposition`, `AggregatedDisposition`. |
| `idempotency.ts` | `deriveIdempotencyKey` (content-addressing). |
| `errors.ts` | `OperationalError(Kind)`, `kindForStatus`, `isRetriable`. |
| `constants.ts` | `DEFAULT_API_BASE_URL`, `MAX_ATTEMPTS`, `BASE_BACKOFF_MS`. |
| `action.yml` | The manifest — inputs/outputs, `runs: { using: node20, main: dist/index.js }`. |

Nothing here parses JUnit or maps status client-side — that's deliberate. Keeping parsing server-side
means the Action stays tiny and every runner's dialect is handled in one place (the 056 endpoint), and the
Action only needs to know **how each runner writes the test name into JUnit** — see
[`junit-dialects.md`](junit-dialects.md).

## ncc build-on-release

The Action runs `dist/index.js` (a single `@vercel/ncc` bundle of `src/main.ts` + its deps).
`dist/` is **never committed to `main`** — it is built on release and attached at the tag. See
[`releasing.md`](releasing.md).
