# orca-ponytail

An Orca plugin for Ponytail: it lists the shortcut debt ledger of your open workspaces and shows the Ponytail level new sessions start at.

## What it shows

- One section per open workspace (every Git worktree and folder in Orca's sidebar) with its `shortcut:` and `ponytail:` comments, each with its file and line.
- The default Ponytail level and where it comes from: the environment variable `PONYTAIL_DEFAULT_MODE`, `defaultMode` in Ponytail's `config.json`, or Ponytail's default `full`.

It needs `git` on the PATH Orca sees.

The view is read only. In each workspace folder it runs the search of Ponytail's `/ponytail-debt`, and it writes nothing:

```sh
git grep --no-index --exclude-standard --color=never -n -I -z -E '(#|//|/[*]) ?(shortcut|ponytail):'
```

Workspaces on SSH or other hosts are listed, not read. A scan stops after 15 s per workspace and about 100 s in total; rows past that show as not read.

## Install

```sh
orca plugin install CedarLoom/orca-ponytail
```

Orca installs the newest `vX.Y.Z` release tag.

## Development

```sh
npm ci --ignore-scripts
orca plugin dev load .
```

[AGENTS.md](https://github.com/CedarLoom/orca-ponytail/blob/main/AGENTS.md) lists the checks a change passes.

## Issues

Work is tracked in the [issues](https://github.com/CedarLoom/orca-ponytail/issues) of this repository.

## License

MIT, see [LICENSE](https://github.com/CedarLoom/orca-ponytail/blob/main/LICENSE).
