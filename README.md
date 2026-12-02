# orca-ponytail

This planned plugin will show, inside [Orca](https://github.com/stablyai/orca), the shortcuts your coding agent took while using [Ponytail](https://github.com/DietrichGebert/ponytail), and how strict Ponytail is set. It is for people who run Ponytail in Orca, an app for running coding agents.

There is nothing to install yet: this repository holds no plugin code and no release.

## What it will show

Ponytail is a plugin for coding agents. It makes the agent write the smallest change that solves the task.

- **Shortcut list.** When the agent takes a shortcut on purpose, Ponytail has it leave a `shortcut:` comment in the code that says when to revisit it. Ponytail's `/ponytail-debt` command collects these comments into one list. The plugin will show that list for each project you have open in Orca.
- **Active level.** Ponytail runs at `lite`, `full` or `ultra`, from least to most strict, and you switch with the `/ponytail` command. The plugin will show which level is on.

## Follow the work

Plans and progress are in the [issues](https://github.com/CedarLoom/orca-ponytail/issues) of this repository. Watch the repository on GitHub to hear about the first release.

To contribute, [AGENTS.md](https://github.com/CedarLoom/orca-ponytail/blob/main/AGENTS.md) lists the checks a change must pass.

## License

MIT, see [LICENSE](https://github.com/CedarLoom/orca-ponytail/blob/main/LICENSE).
