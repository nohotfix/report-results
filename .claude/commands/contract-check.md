Reconcile the Action's payload/types against the canonical 056 ingestion contract and report drift: $ARGUMENTS

`/contract-check` is the drift guard behind the contract mirror. Run it on demand and **before a release**.
`$ARGUMENTS` is normally empty; you may pass a path to a local `nohotfix.com` checkout if it isn't at the
default sibling location.

## The oracle

Canonical contract: `nohotfix.com` → `packages/shared/src/schemas/integrations.ts` (the `Ci*`/`Ingest*`
Zod schemas). That is the single source of truth. This repo carries only a thin mirror
([`docs/ingestion-contract.md`](../../docs/ingestion-contract.md)).

## Important: this repo has NO vendored Zod fixture

Unlike `ci-core` in `ci-reporters` (which vendors a `server-schema.ts` fixture to diff), `report-results`
keeps its contract knowledge **in code**. So `/contract-check` reconciles code-vs-schema, not
fixture-vs-schema. Diff these:

| Action side (this repo) | Canonical side (056) |
|---|---|
| `Disposition` + `IgnoredResult` in `src/submit.ts` | `IngestionDispositionSchema` (`commit` (nullable), `component` (nullable), `environment`, `accepted`, `ignored[{ciKey,reason}]`, `appliedToLibrary`, `appliedToOpenRuns`) |
| The request `submitFile()` builds — POST `/api/ci/results?environment=[&commit=][&component=]`, `Bearer`, `Content-Type: application/xml`, `Idempotency-Key`, **raw XML** body | The 056 ingest endpoint's raw-XML accept path |
| `kindForStatus()` in `src/errors.ts` (401/403→auth, 429→rate_limited, 400→malformed, ≥500→server) | The status codes 056 returns |
| Ignored **reasons** the summary renders (free string) | `IngestIgnoredReasonSchema` (`unknown_ci_key`, `archived_test`) |

## Steps

1. Locate `nohotfix.com` (default: sibling `../nohotfix.com`, or the `$ARGUMENTS` path). If it's not
   reachable, **stop and say so** — list exactly what to compare by hand rather than passing silently.
2. Read `packages/shared/src/schemas/integrations.ts`.
3. Diff it field-by-field against the Action's types + request-building code (table above). Delegate the
   judgment to the **`contract-drift-auditor`** agent if you want a structured audit.
4. **Report**: ✅ in sync, or ⚠️ drift — for each drift, name the field/behavior, the direction (added /
   removed / renamed / changed status or reason), and the reconciliation (update the type in `submit.ts`,
   the request in `submit.ts`, `kindForStatus()`, and/or `docs/ingestion-contract.md`).

Never edit `nohotfix.com` — it is read-only here. The mirror doc must never present itself as canonical.
