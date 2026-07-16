# Docs — `nohotfix/report-results`

Everything a contributor or AI agent needs to work in this repo, self-contained. You never need to open
`nohotfix.com` — the one exception is the **ingestion contract**, which is canonical in NoHotfix feature
056 and mirrored here with a drift guard.

House style: OSS-README register — headline + tight explainer, not a wiki.

## Where do I look for X?

| I want to… | Read |
|---|---|
| Understand what NoHotfix is and where this Action fits | [`what-is-nohotfix.md`](what-is-nohotfix.md) |
| Know the exact payload / match / disposition / ping | [`ingestion-contract.md`](ingestion-contract.md) (mirror → 056) |
| Know the `[nhf:<ci_key>]` annotation, status mapping, commit/env rules | [`conventions.md`](conventions.md) |
| Know when the Action warns vs fails the build | [`resilience.md`](resilience.md) |
| Know how the Action is tested (incl. the unreachable-API self-test) | [`testing.md`](testing.md) |
| Cut a release | [`releasing.md`](releasing.md) |
| Understand the module map + the inputs→submit flow | [`architecture.md`](architecture.md) |
| Add support/coverage for a new runner's JUnit dialect | [`junit-dialects.md`](junit-dialects.md) |

## Shared vs repo-specific

- **Shared principles** (tailored to this Action, also present in `nohotfix/ci-reporters`):
  `what-is-nohotfix`, `ingestion-contract`, `conventions`, `resilience`, `testing`, `releasing`.
- **Repo-specific:** `architecture` (the module map + stateless flow), `junit-dialects` (the verified
  supported-runner matrix + how `ci_key` is carried per dialect — the key expansion doc).

## Tooling (`.claude/`)

- **Agents:** `action-maintainer`, `junit-dialect-expert`, `contract-drift-auditor`.
- **Commands:** `/add-example <runner>`, `/verify`, `/contract-check`, `/release <version>`.

Every agent references the docs above so human- and agent-driven work follow the same guidance.
