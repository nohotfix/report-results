Add an `examples/<runner>` proving that runner's JUnit dialect carries a `ci_key` end-to-end: $ARGUMENTS

`$ARGUMENTS` is the runner name (e.g. `mocha`, `ava`, `tap`, `karma`). If it's missing, ask which runner.
The goal: extend the verified-dialect matrix by mirroring the four shipped examples exactly.

## Read first

- [`docs/junit-dialects.md`](../../docs/junit-dialects.md) — the verified matrix + how `ci_key` is carried.
- [`docs/conventions.md`](../../docs/conventions.md) — the `[nhf:<ci_key>]` annotation.
- The closest existing example to mirror: `examples/{playwright,vitest,jest,cypress}` and
  `examples/README.md`. Prefer the one whose reporter setup is most similar.

## What to scaffold

Create `examples/<runner>/` mirroring the shipped shape (standalone app — **not** a pnpm-workspace member):

1. **A trivial test whose name carries the token.** Align the keys to the demo seed:
   `[nhf:checkout.smoke]` and `[nhf:auth.session.expiry]`. Keep assertions browserless/trivial — the
   point is to emit real JUnit, not to test anything.
2. **The runner config selecting its stock JUnit reporter**, writing the test name into `<testcase name>`
   and emitting `results.xml`. (Playwright/Vitest have built-in JUnit; Jest → `jest-junit`; Cypress/Mocha
   → `mocha-junit-reporter`. Find the equivalent for `<runner>`.)
3. **`package.json`** — `"name": "ci-fixture-<runner>"`, `"private": true`, a one-line description in the
   same style, a `test` script that runs the runner and emits `results.xml`, and the runner + its JUnit
   reporter as `devDependencies`.
4. **`.github/workflow.yml`** — the customer-facing reference: checkout, setup-node 20, install, run the
   tests, then the reporting step `uses: nohotfix/report-results@v1` with `token`, `junit: results.xml`,
   `environment: production`, and `if: always()`.

## Prove the dialect

- **Confirm the `[nhf:…]` token actually lands in `<testcase name>`** — run the example locally
  (`cd examples/<runner> && npm install && npm test`) and inspect `results.xml`. Some reporters prefix
  the class/suite or use `classname`; make sure the token is in `name`.
- Optionally dogfood against a local NoHotfix (`examples/README.md`).

## Finish

1. Add a row to the matrix table in `docs/junit-dialects.md` (runner · example link · JUnit reporter ·
   how the `ci_key` is carried).
2. Run [`/verify`](verify.md) — `dist/` build + typecheck + lint + the Action's unit tests must stay green.
   (The example itself runs under its own runner, not Vitest — verify it separately with its own `npm test`.)
3. Do **not** commit `dist/`.
