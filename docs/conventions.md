# Conventions — annotation, status mapping, environment, commit & component

Three producer-side conventions that every on-ramp (this Action + the first-party reporters) must honor
identically, so a result means the same thing wherever it came from.

## The `[nhf:<ci_key>]` annotation

A NoHotfix test is identified by its **`ci_key`** — a stable string like `checkout.smoke` or
`auth.session.expiry`. CI carries it by putting a token in the **test name**:

```ts
test("checkout completes end to end [nhf:checkout.smoke]", () => { /* … */ });
```

For this Action, that token is the **only** binding: the runner writes the test name into the JUnit
`<testcase name>`, and the NoHotfix server extracts `[nhf:<ci_key>]` from it. How each runner's JUnit
carries the name is documented per dialect in [`junit-dialects.md`](junit-dialects.md).

- The token can sit anywhere in the name; the server extracts the `<ci_key>` inside `[nhf:…]`.
- A test **without** a token is reported but simply won't match a NoHotfix test — an honest `ignored`
  (`unknown_ci_key`), not an error.

## Status mapping — final-attempt, never silently `passed`

NoHotfix's normalized status vocabulary (056) is `passed | failed | broken | not_executed | skipped`.

For this Action the JUnit → status mapping is done **server-side** from the JUnit case elements (a
`<failure>`/`<error>`/`<skipped>` child vs a bare `<testcase>`). Two rules the producer side must never
break:

- **Report the final attempt.** If a runner retries a test, the outcome reported is the one the run
  actually ended on — not an earlier, more-optimistic try.
- **Never silently `passed`.** A missing, errored, or not-executed result must **not** be laundered into a
  green. Absence is `not_executed`; an infra failure is `broken`; a real assertion failure is `failed`.
  The gate's whole value is that a green means a test actually passed.

Because this Action ships raw JUnit and lets the server classify, the correctness bar here is: **emit the
runner's honest JUnit** (don't drop failures, don't rewrite names). The example apps
([`junit-dialects.md`](junit-dialects.md)) each configure the runner's stock JUnit reporter precisely so
the honest output flows through unmodified.

## Environment, commit & component resolution

A result feeds an in-progress run by `ci_key` + environment + time (received after the run started);
see [`ingestion-contract.md`](ingestion-contract.md). Only `environment` is part of that match; `commit`
and `component` are attribution. Resolution lives in `resolveConfig()` in `src/inputs.ts`.

- **`commit` — auto-detected, overridable, optional.** Defaults to `GITHUB_SHA`. On `pull_request` builds
  `GITHUB_SHA` is the ephemeral *merge* commit, so pass the PR head explicitly to attribute the results to
  it: `commit: ${{ github.event.pull_request.head.sha }}`. If no commit can be determined the results are
  still reported, without one — the query parameter is omitted and the idempotency key uses an empty
  commit segment. Never invent a commit.
- **`component` — optional.** The key of the component these tests belong to (`^[A-Za-z0-9_.-]{1,100}$`;
  an invalid key is a `ConfigError`). It is attribution and never creates a component.
- **`environment` — never defaulted.** It is required and must **exactly** match the run's environment.
  Defaulting it would risk a result silently satisfying the wrong environment's gate, so the Action
  refuses to guess: no `environment` input ⇒ `ConfigError`. Standardize on one spelling (e.g. always
  `production`) so CI and runs never drift.

## Deployment action inputs

`resolveDeploymentConfig()` in `src/deployment.ts`:

- **`environment`, `component` — required, never defaulted.** The component key is validated client-side
  against the same pattern as the server.
- **`version` — defaults to `GITHUB_SHA`.** Pass the tag or build number you actually deployed when you have
  one. No version at all is a `ConfigError`.
- **`commit` — defaults to `GITHUB_SHA`**, omitted when none resolves.
- **`url` — defaults to the workflow run** (`$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID`),
  omitted when those variables are missing.
- **Never present a deployment as verified.** It is a claim attributed to the CI token; summaries and docs
  say so.
