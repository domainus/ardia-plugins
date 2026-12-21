# Contributing

This repository uses **shift-left quality gates** so issues are caught locally before pushing.

## Local Setup
```bash
bun install
bun run hooks:install   # installs .git/hooks/pre-commit
```

## Quality Checks
Run the full local gate anytime:
```bash
bun run check
```

This runs, in order:
1. `bun run validate` — Manifest v3 structural validation (`scripts/validate-manifests.ts`)
2. `bun run typecheck` — Strict TypeScript checking (`tsc --noEmit`)
3. `bun run lint` — ESLint + TypeScript rules (`eslint.config.mjs`)
4. `bun run complexity` — AST cyclomatic complexity & nesting gate (`CC ≤ 12`, `max-depth ≤ 4`)
5. `bun run test` — Unit test suite (`bun test`)

## Complexity Guardrails
- Keep every function at **cyclomatic complexity ≤ 12** (aim for `< 9`) and **nesting depth ≤ 4**.
- Prefer small, pure helper functions with early returns and lookup tables over deep nested conditionals.
- Pull requests automatically receive an updated cyclomatic complexity table comment from `.github/workflows/complexity.yml`.
