---
status: accepted
---

# 0248 — A flow run keeps the skills it was launched with

A flow run froze its steps, scripts and MCP declarations at launch, but only the name of its skills: each session let Claude Code find `/<skill>` as it started. Editing a skill during a run changed its later steps, nothing told afterwards which text a step had followed, and Claude Code prefers a personal skill to a project skill of the same name ([ADR-0047](0047-skills-are-read-from-their-files.md)), so a step could run another skill than the one the flow page showed.

**A launch freezes the folder of each skill.** The skill module reads the whole folder of each skill the flow and its sub-flows name, and of every offered skill when a `foreach:` step may take its skill from an item. The place the flow page reads wins: the base commit for a project flow, the working tree then the base for a local one, the personal folder first for a personal flow, the organisation plugin for a namespaced name. The snapshot holds the name, the level and the digest of each skill version. A folder over 64 MB or 5,000 files, or one that cannot be read, refuses the start when a step names it, and is not offered to the items otherwise.

**A version is stored once.** The bytes sit under the app's data folder, in a folder named by the SHA-256 digest of the paths, the modes and the contents, so runs that share a version share its folder. As the host starts, a version no run names any more is removed, unless it was saved in the last day, since a launch saves it before its run is recorded. While a run cannot be read, nothing is removed.

**Claude Code gets the run's skills as a plugin.** The versions of a run are copied into a plugin folder of that run, given to each of its sessions with `--plugin-dir`, and a step's prompt starts with `/verdikt-flow:<skill>`, a name no personal, project or organisation skill can take. Verdikt keeps showing `/<skill>`, and tells skill uses by that name. The folder is removed once the run is over, and those left by a crash as the host starts. A Codex step reads the `SKILL.md` of the same folder, which amends [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md) in its paragraph "The skill's file is named in the prompt, found when the step starts".

**A run launched before this keeps its old way.** Its snapshot names no version, so its sessions find their skills as they did.

The header of a step shows the first characters of the digest of the version it runs, so two runs are told apart at a glance.

A run again compares the versions, so a step whose skill changed runs again though the flow file did not. A frozen organisation skill goes on working in a run under way once the device leaves the organisation.

**A skill that differs makes a local copy.** What a launch from the working tree runs includes its skills, so a project flow whose skill differs there from the base ref has a local copy, as one whose script differs has ([ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md)). The files of the skill are listed under the path git holds them at, which a link in `.claude/skills` hides, and Discard puts them back; a new file git ignores is not listed. Discarding a new flow leaves the skills alone.

Set aside: writing the skills in the task's worktree, which the agent would commit; a `CLAUDE_CONFIG_DIR` of the run, which would lose the user's sign-in and settings; the text of the skill in the prompt, which leaves out the files beside `SKILL.md`; the bytes in the database, which every read of a run would carry.
