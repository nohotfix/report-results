# The ingestion contract (thin mirror)

> **Canonical source: NoHotfix feature 056.** The one authoritative definition of this contract lives in
> `nohotfix.com` at `packages/shared/src/schemas/integrations.ts` (the `Ci*`/`Ingest*` Zod schemas). This
> page is a **thin mirror for reading only** — enough to work in this repo without opening `nohotfix.com`.
> It is **not** canonical and must never present itself as such. Drift is caught by
> [`/contract-check`](../.claude/commands/contract-check.md).

## The four things you need to know

### 1. Payload — what the Action sends

Unlike the first-party reporters (which POST a JSON `IngestResultsRequest`), this Action POSTs the
**raw JUnit XML body**. The server parses the JUnit and extracts each test's `[nhf:<ci_key>]` on its side
— there is no client-side XML parsing here. The request is:

```
POST {api-url}/api/ci/results?commit={commit}&environment={environment}
Authorization: Bearer {token}
Content-Type: application/xml
Idempotency-Key: {content-addressed hash}    # see idempotency below

<testsuites>…</testsuites>                    # the runner's JUnit report, verbatim
```

`commit` and `environment` travel as **query parameters** (they are the match key — see below). The
per-result `ci_key` + `status` are derived server-side from the XML.

### 2. Exact-match on `(ci_key, commit, environment)`

A reported result binds to a test **only** when all three match exactly (case-sensitive): the test's
`ci_key`, the release-candidate `commit`, and the `environment`. A result for a different commit or
environment never satisfies a release gate — no stale or cross-environment greens. This is why
`environment` is never defaulted ([`conventions.md`](conventions.md)).

### 3. Disposition — what comes back (200)

An **honest disposition** describing what the server did (mirrors 056's `IngestionDisposition`; the Action
models it as `Disposition` in `src/submit.ts`):

| Field | Meaning |
|---|---|
| `commit`, `environment` | Echoed match key |
| `accepted` | Count of results that matched a known test |
| `ignored[]` | `{ ciKey, reason }` — results not applied (reason e.g. `unknown_ci_key`, `archived_test`) |
| `appliedToLibrary` | Count applied to a test's "last run" in the library |
| `appliedToOpenRuns` | Count applied to in-progress run members |

An unknown/stale `ci_key` is a normal `ignored` outcome, **not** an error (see
[`resilience.md`](resilience.md)). The Action aggregates these across files in `src/disposition.ts` and
renders them into the GitHub step summary + Action outputs.

### 4. Ping (dry run)

056 also exposes `GET /api/ci/ping` (auth check + optional `ci_key` recognition probe). **This Action
does not call it** — it is a producer-side convenience the first-party reporters/CLI use. Mentioned here
only so the mirror is complete.

## How this repo "knows" the contract (there is no vendored Zod fixture)

`ci-core` in `ci-reporters` vendors a copy of the 056 Zod schema as a contract oracle. **This repo does
not** — its knowledge of the payload lives as:

- **TypeScript types** in `src/submit.ts` — `Disposition` + `IgnoredResult` (the response shape).
- **The request-building code** in `src/submit.ts` (`submitFile`) — URL, headers, body, method.
- **The status taxonomy** in `src/errors.ts` — `kindForStatus()` maps HTTP status → operational-error kind.

`/contract-check` therefore reconciles **those** against 056 rather than diffing a fixture file. See
[`/contract-check`](../.claude/commands/contract-check.md) and the `contract-drift-auditor` agent.
