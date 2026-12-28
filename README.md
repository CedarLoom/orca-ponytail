# orca-ponytail

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)

An Orca plugin for Ponytail: it lists the shortcut debt ledger of the focused workspace, keeps it cached so the panel opens at once, opens a row's file in Orca's editor, writes the ledger to `PONYTAIL-DEBT.md` on request, and shows the Ponytail level new sessions start at.

![The Ponytail panel in Orca: the shortcut debt ledger of a workspace, grouped by file, each row with its ceiling and, where it has one, its upgrade](docs/images/ponytail-panel.png)

CedarLoom users can also audit `shortcut:` comments with `/maintain` (its `debt` category) from the [cedarloom-skills plugin](https://cedarloom.github.io/cedarloom/reference/skills), which delegates ledger listing to a debt-ledger skill when one is installed.

## What it shows

- The `shortcut:` and `ponytail:` comments of the focused workspace (the Git worktree or folder selected in Orca's sidebar), grouped by file. Ponytail's convention is `shortcut: <ceiling>, <upgrade path>`, so each row reads `<file>:<line>, ceiling: <ceiling>, upgrade: <upgrade>`, split at the first comma.
- `no-trigger` in place of the upgrade when nothing follows the comma, or when the row has no comma.
- `probable false hit` on a row with no comma, or with the words of a keyboard shortcut note (such as `Ctrl+S` or `hotkey`). The row stays in the ledger and in the counts.
- Per file and at the end, the count of markers and of those with no trigger: `7 markers, 3 with no trigger.`, or `No shortcut debt. Clean ledger.`
- When the ledger was scanned and the commit HEAD named then, and `Out of date` when HEAD or a file changed since.
- The default Ponytail level and where it comes from: the environment variable `PONYTAIL_DEFAULT_MODE`, `defaultMode` in Ponytail's `config.json`, or Ponytail's default `full`.

It needs `git` on the PATH Orca sees.

In the focused workspace's folder the plugin runs the search of Ponytail's `/ponytail-debt`:

```sh
git grep --no-index --exclude-standard --color=never -n -I -z -E -e '(#|//|/[*]) ?(shortcut|ponytail):'
```

A workspace on SSH or another host is named, not read. A read stops after 15 s.

## Open a row and write PONYTAIL-DEBT.md

- A press on a row opens its file in Orca's editor (`editor.open`). The editor opens a file at its top; the row names the line.
- The command `Ponytail: Write PONYTAIL-DEBT.md` in Orca's command palette, offered while a workspace is focused, rescans as Refresh does and writes the ledger to `PONYTAIL-DEBT.md` in the workspace folder, replacing the file. It is the one file the plugin writes to a workspace, and only on this command. The file is written beside it under a temporary name and then renamed, so a symlink named `PONYTAIL-DEBT.md` is replaced, never followed. Comment text and paths have their Markdown characters escaped.
- Opening a row needs the capability `workspace:write`, which in Orca also covers opening and renaming workspaces and running built-in commands; the plugin uses it only for `editor.open`. Writing the file needs no capability: the worker runs as a trusted Node.js process.
- A `PONYTAIL-DEBT.md` that Git does not ignore changes the working tree, so the next open marks the ledger `Out of date` until a refresh. The scan leaves `PONYTAIL-DEBT.md` out of the ledger so it does not repeat its own rows.

## Cache

The plugin keeps the last ledger of each workspace folder in its own Orca storage, with the search pattern, the commit HEAD named and the files that differed from HEAD then (each with its size and modification time). It never scans on a timer.

- Opening the panel shows the cached ledger. To mark it stale, the plugin reads HEAD (`git rev-parse`), the changed files (`git diff-index --name-only`, `git ls-files --others`) and their sizes and times. Both reads run with `core.fsmonitor` off, so the fsmonitor hook the repository names does not run; a clean filter the repository configures can still run. A changed folder, such as an untracked nested repository, a file that changed during the last scan, or a list of changed files over 16 MiB always marks it stale; a scan during which a file that was clean before it changed, or that finds such a folder or list, answers stale at once. A repository Git refuses, such as one of another owner, fails the read. Without a cache for the current search settings, it scans.
- Refresh rescans only the files changed since the cached commit, the untracked ones and those that differed from HEAD at the last scan (`git grep ... -- <files>`), and drops the rows of deleted files.
- Refresh scans the whole folder when there is no readable cache, the folder is not a Git repository with a commit, the cached commit is no longer an ancestor of HEAD (`git merge-base --is-ancestor`, a rewritten history), a `.gitignore` changed (it can bring back a file the last scan left out; a change to `.git/info/exclude`, `core.excludesFile` or a `.gitignore` above the folder is not seen), or the changed paths add up to more than 20,000 characters (they go on one command line) or could not be listed.

## Settings

Two plugin settings in Orca's Settings add to the search pattern:

- Extra comment prefixes: up to 8, separated by spaces, each 1 to 8 printable ASCII characters, searched besides `#`, `//` and `/*`. With `-- %` the pattern is `(#|//|/[*]|--|%) ?(shortcut|ponytail):`.
- Custom marker word: letters, digits, `_` and `-`, at most 32, searched besides `shortcut` and `ponytail`. With `TODO` the pattern ends `(shortcut|ponytail|TODO):`.

A setting that breaks these rules is left out of the search, and the panel says which one.

## Install

```sh
orca plugin install CedarLoom/orca-ponytail
```

Orca installs the newest `vX.Y.Z` release tag. Because this plugin runs a trusted worker and requests workspace, settings and storage access, Orca first prints what it grants and the `--approve <fingerprint>` command to re-run to confirm.

## Development

```sh
npm ci --ignore-scripts
orca plugin dev load .
```

As with install, `orca plugin dev load .` prints the approval fingerprint and the `--approve <fingerprint>` command to run before the plugin starts. [AGENTS.md](https://github.com/CedarLoom/orca-ponytail/blob/main/AGENTS.md) lists the checks a change passes.

## Issues

Work is tracked in the [issues](https://github.com/CedarLoom/orca-ponytail/issues) of this repository.

## License

MIT, see [LICENSE](https://github.com/CedarLoom/orca-ponytail/blob/main/LICENSE).
