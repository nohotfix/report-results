Run this repo's full verification pipeline and report green/red: $ARGUMENTS

`/verify` runs the Action's real build + typecheck + lint + test — the same checks CI runs. Use it after
any change and as the final step of `/add-example`. `$ARGUMENTS` is normally empty.

## Steps

Run from the repo root, in order, stopping at the first failure:

```sh
npm ci                 # clean install from package-lock.json
npm run build          # ncc bundles src/main.ts -> dist/index.js --minify  (proves the bundle compiles)
npm run typecheck      # tsc --noEmit (strict)
npm run lint           # eslint src
npm test               # vitest run  (src/**/*.spec.ts only)
```

One line: `npm ci && npm run build && npm run typecheck && npm run lint && npm test`.

## Rules

- **Do not stage or commit `dist/`.** `npm run build` regenerates it; it is `.gitignore`d and built on
  release, never committed to `main` (see `docs/releasing.md`).
- The `examples/` apps run under their **own** runners (Playwright/Cypress/Jest), not Vitest — `npm test`
  intentionally does not run them. To exercise an example, `cd examples/<runner> && npm install && npm test`.
- Report the outcome plainly: which step failed (if any) and the relevant error. Green = all five steps
  passed.
