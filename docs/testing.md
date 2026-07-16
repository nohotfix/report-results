# Testing principles

The Action is small and the stakes are asymmetric (a bug that reddens a customer's build is worse than a
missed result), so the test strategy is built around the resilience guarantee. Run everything with
[`/verify`](../.claude/commands/verify.md); tests are `src/**/*.spec.ts` under Vitest.

## 1. Unit the pure logic

The logic that decides *what happens* is factored into pure, injectable functions and tested directly —
no live Actions runtime, no live network:

- `resolveConfig()` (`src/inputs.ts`) takes an injected `getInput`/`env` pair → tested with plain maps
  (`inputs.spec.ts`): commit auto-detect, `environment` never defaulted, unsupported `auth`, etc.
- `aggregate()` + `renderSummary()` (`src/disposition.ts`) are pure over `SubmitResult[]` →
  `aggregate.spec.ts` / `disposition.spec.ts` (with `@actions/core` mocked).
- `kindForStatus()` / `isRetriable()` (`src/errors.ts`) → `errors.spec.ts`.
- `deriveIdempotencyKey()` (`src/idempotency.ts`) → asserted content-addressing behavior.

`submitFile()` takes an injectable `fetchImpl`, so transport behavior (retry, backoff, status→kind) is
tested with fake `Response`s and a mocked timer — no real HTTP.

## 2. Stays-green-against-an-unreachable-API self-test

The core guarantee ([`resilience.md`](resilience.md)) gets an **end-to-end** test in CI
(`.github/workflows/ci.yml`): it builds `dist/`, writes a JUnit fixture, then runs the just-built Action
(`uses: ./`) pointed at `http://127.0.0.1:9` with the default `fail-on-error: false` and asserts the step
**does not fail**. This is the one test that proves the whole warn-vs-fail contract on the real Action.
Any change to the gate logic must keep this green.

## 3. Examples-as-dogfood

The `examples/{playwright,vitest,jest,cypress}` apps are runnable proof that each runner's real JUnit
dialect flows a `ci_key` end-to-end. The dogfood loop (see `examples/README.md`) runs an example against
a **local** NoHotfix API and confirms the test's "last run" / recent-CI timeline / readiness updates.
When you add or change a dialect, the example is the artifact that proves it — see
[`junit-dialects.md`](junit-dialects.md) and [`/add-example`](../.claude/commands/add-example.md).

## 4. Fault injection

Test the *unhappy* transport paths explicitly, because that's where the resilience contract lives: inject
a `fetch` that throws (network), that returns `500`/`429`/`401`/`400`, and a `2xx` with an unreadable body
(the `malformed` surprise). Assert the resulting `OperationalError.kind` and that retriable kinds retry up
to `MAX_ATTEMPTS`. The self-test in §2 is the coarse-grained version of the same idea (a truly unreachable
host) at the whole-Action level.
