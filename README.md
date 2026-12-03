# orca-ponytail

An Orca plugin for Ponytail: it lists the shortcut debt ledger of the focused workspace and shows the Ponytail level new sessions start at.

## What it shows

- The `shortcut:` and `ponytail:` comments of the focused workspace (the Git worktree or folder selected in Orca's sidebar), grouped by file. Ponytail's convention is `shortcut: <ceiling>, <upgrade path>`, so each row reads `<file>:<line>, ceiling: <ceiling>, upgrade: <upgrade>`, split at the first comma.
- `no-trigger` in place of the upgrade when nothing follows the comma, or when the row has no comma.
- `probable false hit` on a row with no comma, or with the words of a keyboard shortcut note (such as `Ctrl+S` or `hotkey`). The row stays in the ledger and in the counts.
- Per file and at the end, the count of markers and of those with no trigger: `7 markers, 3 with no trigger.`, or `No shortcut debt. Clean ledger.`
- The default Ponytail level and where it comes from: the environment variable `PONYTAIL_DEFAULT_MODE`, `defaultMode` in Ponytail's `config.json`, or Ponytail's default `full`.

It needs `git` on the PATH Orca sees.

The view is read only. In the focused workspace's folder it runs the search of Ponytail's `/ponytail-debt`, and it writes nothing:

```sh
git grep --no-index --exclude-standard --color=never -n -I -z -E -e '(#|//|/[*]) ?(shortcut|ponytail):'
```

A workspace on SSH or another host is named, not read. The search stops after 15 s.

## Settings

Two plugin settings in Orca's Settings add to the search pattern:

- Extra comment prefixes: up to 8, separated by spaces, each 1 to 8 printable ASCII characters, searched besides `#`, `//` and `/*`. With `-- %` the pattern is `(#|//|/[*]|--|%) ?(shortcut|ponytail):`.
- Custom marker word: letters, digits, `_` and `-`, at most 32, searched besides `shortcut` and `ponytail`. With `TODO` the pattern ends `(shortcut|ponytail|TODO):`.

A setting that breaks these rules is left out of the search, and the panel says which one.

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
