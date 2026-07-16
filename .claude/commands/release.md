Cut a release of the Action — build-on-release (ncc), human-initiated, no committed `dist`: $ARGUMENTS

`$ARGUMENTS` is the semver version to release (e.g. `v1.2.0`). If it's missing, ask for it. This runbook
**mirrors the repo's real `.github/workflows/release.yml`** — read that file if anything here looks stale;
the workflow is the source of truth and this doc must match it.

## The model (read `docs/releasing.md`)

- **Human-initiated.** The only human action is *cutting the release*; the workflow does the mechanical
  build + tag.
- **Build-on-release.** `dist/` is `.gitignore`d and **never committed to `main`**. It is built on release
  and attached **at the tag**, because `uses: nohotfix/report-results@v1` runs `dist/index.js` from
  whatever commit the tag points at.
- **No stored token.** The workflow runs in-repo with the built-in `GITHUB_TOKEN` (`contents: write`).
- **No AI in the release path.** The workflow is deterministic; you prepare, you don't inject an agent.

## Pre-flight (do these before cutting)

1. Be on `main` at the commit you intend to ship. `git status` clean.
2. Run [`/verify`](verify.md) — build + typecheck + lint + test must be green. **Do not commit the `dist/`
   it produces.**
3. Run [`/contract-check`](contract-check.md) — confirm the payload/types still match 056.
4. Sanity-check the target version and that `$ARGUMENTS` is a valid `vX.Y.Z`.

## Cut the release (the one human step)

```sh
gh release create <version> --generate-notes     # e.g. gh release create v1.2.0 --generate-notes
```

(or use the "Draft a new release" button in GitHub). Publishing the release triggers `release.yml`.

## What the workflow then does automatically (`release.yml`, on `release: published`)

Job `release` on `ubuntu-latest`, `permissions: contents: write`:

1. `actions/checkout@v4` at `ref: ${{ github.event.release.tag_name }}`, `fetch-depth: 0`.
2. `actions/setup-node@v4` (node 20, npm cache) → `npm ci`.
3. `npm run build` → produces `dist/index.js` (ncc, minified).
4. `MAJOR="${TAG%%.*}"` (e.g. `v1.2.0` → `v1`).
5. Configure `github-actions[bot]` git identity, `git add -f dist` (force past `.gitignore`),
   `git commit -m "build: bundle dist for ${TAG}"`.
6. `git tag -f "${TAG}"` and `git tag -f "${MAJOR}"`, then `git push origin -f refs/tags/${TAG}` and
   `refs/tags/${MAJOR}`.
7. Write a summary line to `$GITHUB_STEP_SUMMARY`.

Net result: both the exact `<version>` tag and the floating major (`v1`) tag point at a commit that
includes the freshly-built `dist/`; `main` stays dist-free.

## After

- Confirm the run succeeded and both tags moved (`git fetch --tags && git show-ref --tags | grep -E "<version>|v<major>"`).
- Confirm `main` still has **no** committed `dist/`.
- Consumers pin `@v1` (auto-follows the major) or `@<version>` (exact).

Do **not** hand-commit `dist/` or hand-move tags locally — let the workflow do it, so the bundle at the tag
is always the one CI built.
