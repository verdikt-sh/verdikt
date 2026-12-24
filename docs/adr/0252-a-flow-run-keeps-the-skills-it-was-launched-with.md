---
status: accepted
---

# 0252 — A flow run keeps the skills it was launched with

A flow run froze its steps, scripts and MCP declarations at launch, but only the name of its skills: each session let Claude Code find `/<skill>` as it started. Editing a skill during a run changed its later steps, nothing told afterwards which text a step had followed, and Claude Code prefers a personal skill to a project skill of the same name ([ADR-0047](0047-skills-are-read-from-their-files.md)), so a step could run another skill than the one the flow page showed.

**A launch freezes the folder of each skill.** The skill module reads the whole folder of each skill the flow and its sub-flows name, and of every offered skill when a `foreach:` step may take its skill from an item. The place the flow page reads wins: the base commit for a project flow, the working tree then the base for a local one, the personal folder first for a personal flow, the organisation plugin for a namespaced name. The snapshot holds the name, the level and the digest of each skill version. A folder over 64 MB or 5,000 files, or one that cannot be read, refuses the start when a step names it, and is not offered to the items otherwise.

**A version is stored once.** The bytes sit under the app's data folder, in a folder named by the SHA-256 digest of the paths, the modes and the contents, so runs that share a version share its folder. As the host starts, a version no run names any more is removed, unless it was saved in the last day, since a launch saves it before its run is recorded. While a run cannot be read, nothing is removed.

**Claude Code gets the run's skills as a plugin.** The versions of a run are copied into a plugin folder of that run, given to each of its sessions with `--plugin-dir`, and a step's prompt starts with `/verdikt-flow:<skill>`, a name no personal, project or organisation skill can take. Verdikt keeps showing `/<skill>`, and tells skill uses by that name. The folder is removed once the run is over, and those left by a crash as the host starts. A Codex step reads the `SKILL.md` of the same folder, which amends [ADR-0227](0227-a-step-names-its-agent-and-codex-runs-unattended.md) in its paragraph "The skill's file is named in the prompt, found when the step starts".

**A run launched before this keeps its old way.** Its snapshot names no version, so its sessions find their skills as they did.

The header of a step shows the first characters of the digest of the version it runs, so two runs are told apart at a glance.

A run again compares the versions, so a step whose skill changed runs again though the flow file did not. A frozen organisation skill goes on working in a run under way once the device leaves the organisation.

**A skill that differs makes a local copy.** What a launch from the working tree runs includes its skills, so a project flow whose skill differs there from the base ref has a local copy, as one whose script differs has ([ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md)). The files of the skill are listed under the path git holds them at, which a link in `.claude/skills` hides; a new file git ignores, or one of a submodule, is not listed. A skill deleted there is listed as a deleted script is, and the local copy then does not launch. A `foreach:` step that computes its items may run any project skill, so each one that differs is listed. Discarding a new flow leaves the skills alone.

**Discard touches the files its dialog listed, and no other.** The dialog names each file, put back or deleted, and Verdikt acts on those whose content is still the one listed, so a file added or edited since is left alone, and the user is told. It puts the files back before it deletes any. A file is listed as left as is, and never touched, when the flow does not name the skill it belongs to, when it was reached through a link, when a folder took its place, when git was told to look past its changes, when the base ref holds it under a name in another case, or when git did not answer. A new script git ignores is listed that way too. A file git could not read at the base ref is not taken for a new one.

**A file only the base ref changed is not a local change.** In a checkout behind the base ref, a file that still reads as where the checkout left it is left as is by Discard, and a flow with no other difference has no local copy. This amends [ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md) in its paragraphs "The base flow is always listed, with its local copy beside it" and "Discarding a local copy restores its files from the base commit". ADR-0218 stays accepted for the rest.

**Discarding a new flow follows the same rule.** When its own file is not the one listed, or the base ref cannot be read, nothing is touched and the flow stays new. Its scripts another flow runs are kept in a project as in the user's folder, and all of them while another flow there cannot be read. This amends [ADR-0219](0219-a-new-flow-is-written-by-claude-in-a-checkout-task-or-opened-empty-in-the-editor.md) in its paragraph "Discard removes what was written". ADR-0219 stays accepted for the rest.

Set aside: writing the skills in the task's worktree, which the agent would commit; a `CLAUDE_CONFIG_DIR` of the run, which would lose the user's sign-in and settings; the text of the skill in the prompt, which leaves out the files beside `SKILL.md`; the bytes in the database, which every read of a run would carry.
