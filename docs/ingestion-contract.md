# The ingestion contract (thin mirror)

> **Canonical source: NoHotfix features 056 and 118.** The one authoritative definition of this contract lives in
> `nohotfix.com` at `packages/shared/src/schemas/integrations.ts` (the `Ci*`/`Ingest*`/`*Deployment*` Zod schemas). This
> page is a **thin mirror for reading only** — enough to work in this repo without opening `nohotfix.com`.
> It is **not** canonical and must never present itself as such. Drift is caught by
> [`/contract-check`](../.claude/commands/contract-check.md).

## The five things you need to know

### 1. Payload — what the Action sends

Unlike the first-party reporters (which POST a JSON `IngestResultsRequest`), this Action POSTs the
**raw JUnit XML body**. The server parses the JUnit and extracts each test's `[nhf:<ci_key>]` on its side
— there is no client-side XML parsing here. The request is:

```
POST {api-url}/api/ci/results?environment={environment}[&commit={commit}][&component={component}]
Authorization: Bearer {token}
Content-Type: application/xml
Idempotency-Key: {content-addressed hash}    # see idempotency below

<testsuites>…</testsuites>                    # the runner's JUnit report, verbatim
```

`environment` (required), `commit` and `component` (both optional) travel as **query parameters**; an
absent optional value is omitted, never sent empty. The server length-checks them like the JSON body
(`JunitQuerySchema`): environment 1–200, commit 1–200, component a component key
(`^[A-Za-z0-9_.-]{1,100}$`). The per-result `ci_key` + `status` are derived server-side from the XML.

### 2. Matching: `ci_key` + environment + time; commit and component are attribution

A reported result feeds an in-progress run when the test's `ci_key` and the `environment` match and the
result was **received at or after the run started**. The `commit` and `component` are **not** part of the
match: they are stored as attribution (shown beside the result, and used to mark a result reported for a
different version than the one recorded as deployed). A batch with no commit is accepted, never dropped.
A `component` on a result batch never creates a component. A result for a different environment never
feeds a run — no cross-environment greens. This is why `environment` is never defaulted
([`conventions.md`](conventions.md)).

### 3. Disposition — what comes back (200)

An **honest disposition** describing what the server did (mirrors 056's `IngestionDisposition`; the Action
models it as `Disposition` in `src/submit.ts`):

| Field | Meaning |
|---|---|
| `commit` | Echoed commit, or `null` when the batch had none |
| `component` | Echoed component, or `null` when none was given |
| `environment` | Echoed environment |
| `accepted` | Count of results that matched a known test |
| `ignored[]` | `{ ciKey, reason }` — results not applied (reason e.g. `unknown_ci_key`, `archived_test`) |
| `appliedToLibrary` | Count applied to a test's "last run" in the library |
| `appliedToOpenRuns` | Count applied to in-progress run members |

An unknown/stale `ci_key` is a normal `ignored` outcome, **not** an error (see
[`resilience.md`](resilience.md)). The Action aggregates these across files in `src/disposition.ts` and
renders them into the GitHub step summary + Action outputs.

### 4. Ping (dry run)

`GET /api/ci/ping` is an auth check with two optional probes: `ciKey` (is this `ci_key` known?) and
`environment` (is this an environment the organisation manages? — answered as
`environment: { value, recognized }`). The **results** action does not call it. The **deployment**
action calls `GET /api/ci/ping?environment=…` for `dry-run: true` and sends nothing else.

### 5. Deployments — `POST /api/ci/deployments` (the deployment action)

```
POST {api-url}/api/ci/deployments
Authorization: Bearer {token}
Content-Type: application/json

{ "environment": "staging",
  "deployments": [{ "component": "quote-api", "version": "v2.5.0", "commit": "9f8e7d6", "url": "https://…" }] }
```

`environment` 1–200 (matched ignoring case and surrounding spaces); 1–50 deployments, each component
once; `component` a component key; `version` 1–255; `commit` (optional) 1–200; `url` (optional) http(s),
≤ 2000; `deployedAt` (optional) is the reporter's claim, displayed only. The deployment action sends one
deployment per call and omits absent optional fields.

The response is **always 200** for a well-formed, authenticated report (`DeploymentDispositionSchema`):

```json
{ "environment": { "value": "staging", "recognized": true },
  "results": [{ "component": "quote-api", "outcome": "recorded", "kind": "change", "previousVersion": "v2.4.0" }] }
```

| `outcome` | Extra fields | Meaning |
|---|---|---|
| `recorded` | `kind`: `first_record` \| `change`; `previousVersion` (null for a first record) | a row was written |
| `unchanged` | — | already at this version; nothing written |
| `ignored` | `reason`: `unknown_environment` \| `retired_component` \| `component_limit` | nothing written |

`ignored` is an honest outcome, never an error: the action warns and never fails the step, whatever
`fail-on-error` says. 400 (malformed or a repeated component), 401/403 (token) and 429 (more than 300 calls
per 5 minutes per token) are operational errors handled exactly like the results action. A deployment is
a claim attributed to the CI token; NoHotfix records it and never verifies it.

## How this repo "knows" the contract (there is no vendored Zod fixture)

`ci-core` in `ci-reporters` vendors a copy of the 056 Zod schema as a contract oracle. **This repo does
not** — its knowledge of the payload lives as:

- **TypeScript types** in `src/submit.ts` — `Disposition` + `IgnoredResult` (the results response shape) —
  and in `src/deployment.ts` — `DeploymentReport`, `DeploymentDisposition`, `PingResult`.
- **The request-building code** in `src/submit.ts` (`buildResultsUrl`, `submitFile`) and
  `src/deployment.ts` (`buildDeploymentReport`, `runDeployment`) — URL, headers, body, method — over the
  shared transport in `src/transport.ts`.
- **The status taxonomy** in `src/errors.ts` — `kindForStatus()` maps HTTP status → operational-error kind.

`/contract-check` therefore reconciles **those** against 056 rather than diffing a fixture file. See
[`/contract-check`](../.claude/commands/contract-check.md) and the `contract-drift-auditor` agent.
