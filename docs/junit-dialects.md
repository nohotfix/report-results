# JUnit dialects — the supported-runner matrix

This Action's value is **breadth of verified JUnit dialects**. Every runner emits slightly different JUnit
XML, but they share one thing the Action depends on: the **test name** ends up in the `<testcase name>`
attribute, and that is where the `[nhf:<ci_key>]` token rides. This page maps each verified runner to its
`examples/` proof and documents exactly how the `ci_key` is carried.

## How `ci_key` is carried (the universal path)

For **every** runner below, the mechanism is the same and deliberately minimal:

1. Put `[nhf:<ci_key>]` in the **test name/title** (see [`conventions.md`](conventions.md)).
2. Configure the runner to emit **JUnit XML**, with the test name written into `<testcase name>`.
3. The NoHotfix server extracts `[nhf:<ci_key>]` from that attribute — no client-side parsing.

The only thing that differs per runner is **which JUnit reporter you configure** and **how it derives the
`<testcase name>`**. That's the matrix.

## The verified matrix

| Runner | Example | JUnit reporter | How the `ci_key` is carried (verified) |
|---|---|---|---|
| **Playwright** | [`examples/playwright`](../examples/playwright) | built-in `junit` reporter (`reporter: [["junit", { outputFile: "results.xml" }]]`) | Playwright writes the **test title** into `<testcase name>`. The `[nhf:…]` token in `test("… [nhf:checkout.smoke]")` lands there directly. |
| **Vitest** | [`examples/vitest`](../examples/vitest) | built-in JUnit reporter (`vitest run --reporter=junit --outputFile=results.xml`) | Vitest writes the **test name** into `<testcase name>`; the token in `it("… [nhf:checkout.smoke]")` rides along. |
| **Jest** | [`examples/jest`](../examples/jest) | `jest-junit` (`reporters: ["default", ["jest-junit", { outputName: "results.xml" }]]`) | `jest-junit` writes the **test name** into `<testcase name>`; the token in the `it(…)` title is carried through. |
| **Cypress** | [`examples/cypress`](../examples/cypress) | `mocha-junit-reporter` (Cypress runs on Mocha) — configured in `cypress.config.ts` | `mocha-junit-reporter` writes the **Mocha test title** into `<testcase name>`; the token in the `it(…)` title lands there. |

All four are **standalone** example apps (not pnpm-workspace members — Playwright/Cypress pull heavy
browser downloads). Each ships: a trivial test whose name carries `[nhf:<ci_key>]`, the runner config
selecting the JUnit reporter, a `package.json`, and a customer-facing `.github/workflow.yml` snippet that
runs the tests and reports via `uses: nohotfix/report-results@v1`. See `examples/README.md`.

## The shared shape (what makes a dialect "verified")

A runner is **verified** when there is an `examples/<runner>` that:

- has a test whose name carries `[nhf:<ci_key>]` (align the keys to the seeded demo:
  `checkout.smoke`, `auth.session.expiry`);
- configures that runner's **stock JUnit reporter** so the name reaches `<testcase name>`;
- emits `results.xml`; and
- ships a `.github/workflow.yml` reference using the Action.

That's the invariant the [`/add-example <runner>`](../.claude/commands/add-example.md) command scaffolds,
and the one the `junit-dialect-expert` agent checks. Adding a runner to this matrix = adding an example
that proves its dialect carries a `ci_key` end-to-end.

## Adding a new dialect

1. Read this page + [`conventions.md`](conventions.md).
2. Run `/add-example <runner>` — it mirrors the existing four (test with a token, the runner's JUnit
   reporter config, `package.json`, `.github/workflow.yml`).
3. Confirm the runner writes the test name into `<testcase name>` (some reporters prefix the class/suite —
   verify the token still lands in `name`).
4. Dogfood it against a local NoHotfix (`examples/README.md`) and add a row to the matrix above.
