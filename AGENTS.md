# AGENTS.md

## Commands

- `npm ci --ignore-scripts`, then `npx markdownlint-cli2`: Markdown lint (files and rules in `.markdownlint-cli2.jsonc`).
- `zizmor .github`: workflow audit (config in `.github/zizmor.yml`).

CI runs both in the `checks` job of `.github/workflows/checks.yml`.

## Rules

- Pull request titles follow Conventional Commits (`feat:`, `fix:`, `chore:` ...): main is squash-merged and release-please builds the changelog and the `vX.Y.Z` tag from them.
- Every action is pinned to a full commit SHA with its version comment; each job gets the least `permissions` it needs.
- No em dashes or emojis in tracked text.
- Every file is MIT through `REUSE.toml`.
- Add a test only when it fails with the change reverted, hardcodes its expected values and runs at the layer that owns the behavior.
