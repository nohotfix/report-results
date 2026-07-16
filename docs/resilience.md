# Resilience — warn vs fail

The single most important behavior of this Action:

> **A NoHotfix-side problem never red-fails the customer's build.**

Reporting results is a side channel. If NoHotfix is down, mis-tokened, or doesn't recognize a test, the
customer's pipeline must stay green — otherwise the reporting integration becomes a liability that people
rip out. The Action reports honestly and, by default, only ever **warns**.

## The warn-vs-fail matrix

`src/main.ts` routes every problem through a single `gate(failOnError, message)`. With the default
`fail-on-error: false` everything below **warns**; set `fail-on-error: true` to turn the *operational*
rows into a failed step.

| Situation | Kind | Default | `fail-on-error: true` |
|---|---|---|---|
| Unknown / stale / archived `ci_key` | honest disposition (`ignored`) | warn/info — **never fails** | still never fails |
| Empty report / nothing matched | honest disposition | warn/info — **never fails** | still never fails |
| Partial suite (some tests missing) | honest disposition | warn/info — **never fails** | still never fails |
| `5xx` after retries | operational (`server`) | **warn** | fail |
| `429` after retries | operational (`rate_limited`) | **warn** | fail |
| Network error / API unreachable | operational (`network`) | **warn** | fail |
| `401` / `403` — bad/revoked token | operational (`auth`) | **warn** | fail |
| `400` — endpoint rejected the body | operational (`malformed`) | **warn** | fail |
| **No JUnit file matched the `junit` glob** | operational (`no_file`) | **warn** | fail |
| Misconfiguration (missing required input) | `ConfigError` | **warn** | fail |

Two categories, and the line between them matters:

- **Honest dispositions** (unknown `ci_key`, empty, partial) are **normal outcomes**. They are *never* an
  error and are unaffected by `fail-on-error`. They report the truth (in the step summary) and pass.
- **Operational errors** (`src/errors.ts`: `auth`, `malformed`, `rate_limited`, `server`, `network`,
  `no_file`) are NoHotfix-side / transport / config problems. They warn by default and only fail when the
  customer opts in.

## Note the `no_file` row

Unlike the first-party reporters, **"no JUnit file found = an operational error"** for this Action. A
missing report usually means a broken `junit:` path, so it is treated like an operational failure
(warn by default, fail under `fail-on-error`) rather than an honest "zero results" — because silently
succeeding on a typo would hide that nothing was ever reported.

## Retries before we give up

Transient kinds — `network`, `server` (5xx), `rate_limited` (429) — are **retriable** (`isRetriable()` in
`src/errors.ts`). `submitFile()` retries up to `MAX_ATTEMPTS` (3) with exponential backoff that honors a
`Retry-After` header. `auth`/`malformed` are not retried (retrying a bad token won't help). Only after
retries are exhausted does the error reach the gate.

## The proof: the self-test

CI (`.github/workflows/ci.yml`) points the Action at an unreachable API (`http://127.0.0.1:9`) with the
default `fail-on-error: false` and asserts the **step stays green**. That self-test is the guardrail for
this whole page — see [`testing.md`](testing.md).
