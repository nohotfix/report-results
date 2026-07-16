# Releasing — build-on-release

The release philosophy, tailored to this repo's **build-on-release (ncc)** model. The mechanics are the
`/release` runbook ([`../.claude/commands/release.md`](../.claude/commands/release.md)); this page is the
*why*. Cross-check both against the actual `.github/workflows/release.yml` before you cut a release.

## Principles

- **Human-initiated.** A release only happens when a maintainer publishes a GitHub Release with a semver
  tag. No auto-release on merge. The human action is *cutting the release*; the workflow does the
  mechanical rest.
- **No stored token.** The release runs **inside this repo** and uses the built-in `GITHUB_TOKEN`
  (`permissions: contents: write`). There is no `NPM_TOKEN` or cross-repo credential — this Action is
  consumed via `uses:` on a git tag, not published to npm.
- **No AI in the release path.** The workflow is deterministic and reviewable; agents help you *prepare*
  a release (notes, verification) but never sit in the publish path.
- **No committed build artifact.** `dist/` is `.gitignore`d and **never** committed to `main`. `main`
  holds source only; customers reference published tags (`@v1`), never `@main`.

## The Action-dist nuance (why build-on-release exists)

A GitHub Action must ship its **bundled `dist/index.js` at the ref a consumer pins** — `uses:
nohotfix/report-results@v1` runs `dist/index.js` from whatever commit `v1` points at. But we refuse to
commit `dist/` to `main` (noisy diffs, merge conflicts, a stale bundle risk). The resolution: **build the
bundle on release and attach it at the tag**, not on `main`.

So the release tag carries a commit that *does* include `dist/`, while `main` never does.

## What `release.yml` actually does

On a **published GitHub Release**, `.github/workflows/release.yml` (job `release`, `ubuntu-latest`,
`permissions: contents: write`):

1. **Checks out the release tag** (`ref: github.event.release.tag_name`, `fetch-depth: 0`).
2. `setup-node@v4` (node 20, npm cache) → **`npm ci`**.
3. **`npm run build`** → produces `dist/index.js` (ncc, minified).
4. Derives the major tag: `MAJOR="${TAG%%.*}"` (e.g. `v1.2.0` → `v1`).
5. Configures the `github-actions[bot]` identity, **`git add -f dist`** (force past `.gitignore`),
   commits `build: bundle dist for ${TAG}`.
6. **Force-moves both tags** to that commit: `git tag -f "${TAG}"` and `git tag -f "${MAJOR}"`, then
   `git push origin -f` for `refs/tags/${TAG}` and `refs/tags/${MAJOR}`.
7. Writes a one-line summary to `$GITHUB_STEP_SUMMARY`.

Net effect: the exact `vX.Y.Z` tag and the floating `vX` major tag both point at a commit that **includes
the freshly-built `dist/`**, so `@v1` and `@v1.2.0` both run working code — and `main` stays dist-free.

> **Provenance note.** The philosophy across NoHotfix producers is *human-initiated, OIDC + provenance,
> no stored token*. For an npm-published package (like `ci-reporters`) that means npm trusted publishing +
> `--provenance`. For this Action there is no npm publish — the analogue is: the build+tag runs in-repo
> under the built-in `GITHUB_TOKEN` with no external secret, on a human-cut release. If npm publishing is
> ever added, use OIDC trusted publishing + provenance and update this doc + `release.yml` together.
