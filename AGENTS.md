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

## Release App

The job `release-please` in `.github/workflows/release.yml` opens the release pull request with a token of the release GitHub App when the variable `RELEASE_APP_CLIENT_ID` (organization or repository) holds the App's client ID; without it the job uses `GITHUB_TOKEN`, and a maintainer approves the check runs on the release pull request. The job reads the App's private key, the secret `RELEASE_APP_PRIVATE_KEY`, from the environment `release`, which only runs on `main`. One-time setup by an admin:

1. Settings, Environments: create the environment `release`, set its deployment branches to the branch `main` only, and add no required reviewers.
2. Add the secret `RELEASE_APP_PRIVATE_KEY`, the App's private key, to that environment, and make the variable `RELEASE_APP_CLIENT_ID` reach this repository: give it access to the organization variable, or add a repository variable with the App's client ID. Until then the job skips the App token.
3. Delete the repository secret `RELEASE_APP_PRIVATE_KEY` if there is one, and the organization secret of that name or this repository's access to it. An environment secret takes precedence over them but does not hide them: while they exist, every workflow run, including one of a branch that changes its workflow files, can read the key.
