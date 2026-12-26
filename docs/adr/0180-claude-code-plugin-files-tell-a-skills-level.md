---
status: accepted
---

# 0180 — Claude Code's plugin files tell a skill's level

Each skill call a session reports is written with its level, organisation, project or personal, and that level decides whether the call may ever leave the device. A skill called as `/<plugin>:<skill>` can come from any plugin the member installed with Claude Code, not only from the organisation plugin Verdikt clones (ADR-0162), so its level depends on where that plugin came from and on whether the repo turns it on.

This partly replaces ADR-0047, at "Plugin skills (`plugin:name`)" in the list of what it leaves out, and the "Set aside" paragraph of ADR-0162, at "Claude Code's marketplaces": Verdikt now reads the files Claude Code keeps about its installed plugins, to tell a skill's level. ADR-0047 stays `accepted`: the `/` list still shows no plugin skill, and Verdikt still installs nothing through a marketplace.

[ADR-0273](0273-flows-skills-and-mcp-servers-come-from-the-repo-or-the-user.md) replaces, in "The rule", what makes a called skill an organisation skill: none is one any more.

**The `skill` module reads Claude Code's plugin files, read-only.** `ClaudePluginsPort` reads, under `CLAUDE_CONFIG_DIR` or `~/.claude`, `plugins/installed_plugins.json` (each `<entry>@<marketplace>` key and its `installPath`), the `.claude-plugin/plugin.json` under each `installPath` (the plugin's `name`, which may differ from its entry and is the namespace Claude Code gives its skills) and the folders of its `skills/`; and, in the repo, the `enabledPlugins` of the committed `.claude/settings.json`, where only `true` turns a plugin on. A file that is missing, not JSON or not of the expected shape reads as empty, so a change in Claude Code's undocumented files lowers a level to personal and never breaks a session. The port gives facts; the rule lives in `SkillLevelDomainService`.

**The rule.** A qualified name `<p>:<s>` is an organisation skill when `p` is the organisation plugin's namespace, or when a plugin named `p` was installed from a GitHub marketplace whose repository is the server's plugin repository, compared without case; it is a project skill when the repo's settings enable a plugin named `p`; otherwise it is personal. A short name is personal when it is a personal skill, project when it is a project skill, and otherwise takes the level of the one plugin, the organisation plugin included, that offers a skill of that name; a name no plugin offers, or two plugins offer, is personal. Personal is the level that keeps a call on the device, so every doubt falls on that side.

Set aside: `claude plugin list --json`, the documented interface, which would start a process at every call; the user's and local settings' `enabledPlugins`, which say what the member turned on, not what the repo shares.
