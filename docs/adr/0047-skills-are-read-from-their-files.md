---
status: accepted
---

# 0047 — Skills are read from their files, not asked to Claude Code

Typing `/` in the prompt of New task lists the skills the prompt can call, with their description, and the list must show at once: ⌘N asks the host nothing, and a list that waits on a process is a click that waits. Claude Code has no command that prints its skills without starting a session.

**The host reads the `SKILL.md` files itself.** The `skill` module reads `<root>/.claude/skills/*/SKILL.md` for the chosen repo and `<CLAUDE_CONFIG_DIR or ~/.claude>/skills/*/SKILL.md` for the user, at most 16 KiB of each, with no process started. A small reader of its own takes the name and the description from the frontmatter, without a YAML dependency in the host's bundle; a field it cannot read falls back to the folder's name or the body's first line, as Claude Code does when the YAML does not parse. The rules follow Claude Code's documentation: a personal skill wins over a project skill of the same name, and a skill with `user-invocable: false` is left out.

**The list may differ from the one `claude` offers.** Plugin skills (`plugin:name`), managed skills, nested `<root>/*/.claude/skills/` folders, `<root>/.claude/commands/` and the built-in commands are not listed, and a skill only Claude Code's own YAML parser reads may show its folder name. That is the price of a list with no process, no sign-in and no session; asking `claude` would cost seconds and side effects at every opening.

**Nothing is kept in the host.** The page keeps the list in its query cache, loaded for the chosen repo by the `_app` loader, off the path of ⌘N, and read again in the background each time the list opens, so a skill added while Verdikt runs shows up on the next `/`. A file watcher exists in the host for task folders and flow folders only (ADR-0070, ADR-0163); none invalidates a cache of skills.

[ADR-0162](0162-organisation-skills-and-flows-come-from-a-plugin-repository.md) replaces the sentence saying plugin skills are not listed: the skills of the organisation plugin are read the same way from its clone and listed as `<namespace>:<skill>`.

[ADR-0166](0166-claude-code-plugin-files-tell-a-skills-level.md) replaces the sentence saying plugin skills are not read, for the level of a called skill only: the host reads Claude Code's files about its installed plugins and marketplaces to tell whether a called `<plugin>:<skill>` is an organisation, project or personal skill; the `/` list still shows no skill of another plugin than the organisation's.
