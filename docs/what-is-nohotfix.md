# What is NoHotfix — and where this Action fits

## The Go/No-Go thesis

NoHotfix is a **release-readiness gate**. Before a release ships, a team runs a **run** — a checklist of
tests (manual and automated) bound to a release-candidate **commit** and an **environment**. When every
required test has a result, the run reaches a **Go / No-Go** decision: ship, or don't. The whole product
exists to make that decision trustworthy and auditable.

The name is the promise: get the gate right so you never ship the thing that needs a hotfix.

## Where a CI producer fits

Automated tests are part of that gate. But NoHotfix does not run your tests — your CI does. So there has
to be a **return path**: after CI runs the automated tests, it reports each result back into NoHotfix,
where the result feeds the matching run's Go/No-Go gate (and the test's "last run" + recent-CI timeline).

```
your CI runs tests ──▶ [ producer ] ──▶ NoHotfix 056 ingest ──▶ the run's Go/No-Go gate
```

This Action is one **producer** on that return path. There are two:

- **`nohotfix/report-results`** (this repo) — a **stateless GitHub Action** that ships a runner's **JUnit
  XML** to NoHotfix. Works with *any* runner that emits JUnit. It is the **permanent universal fallback**:
  broad, zero-install, forever-supported.
- **`nohotfix/ci-reporters`** — first-party reporter packages (Playwright, Vitest, …) that plug into the
  runner directly for a richer per-runner experience.

Both speak the same **056 ingestion contract** ([`ingestion-contract.md`](ingestion-contract.md)). This
Action's job is to be the low-friction, universally-available on-ramp: one CI step, one annotation per
test, no npm install.

## The trust boundary (say it out loud)

> **NoHotfix records what your CI reported; it does not run or verify your tests.**

The Action carries that line into every step summary. NoHotfix is an honest ledger of what CI said — it
does not re-execute or second-guess a result. That honesty is why a producer must never lie about an
outcome (see [`conventions.md`](conventions.md)) and must never mask a NoHotfix-side failure as a test
pass (see [`resilience.md`](resilience.md)).
