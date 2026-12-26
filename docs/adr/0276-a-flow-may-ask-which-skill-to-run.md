---
status: accepted
---

# 0276 — A flow may ask which skill to run

A `skill:` step named its skill in the file, so trying one flow on several skills took a copy of the flow for each. An input of `type: skill` asks which one at launch, and a step runs it with `skill: ${{ inputs.<name> }}`.

**The pick is resolved at launch, before anything is frozen.** The launch puts the skill picked in place of the reference, then freezes it as [ADR-0252](0252-a-flow-run-keeps-the-skills-it-was-launched-with.md) freezes a skill written in the file. The flow snapshot holds a plain skill name, so what plays, restarts or shows a run knows nothing of picks. Editing the skill between the launch and its step changes nothing.

**A project flow may run a personal skill, when the user picks it.** The file of a project flow still names only skills of its repo, since everyone who has the repo reads it. A pick belongs to one launch by one person, so the form also offers the personal skills. This amends [ADR-0164](0164-flows-are-yaml-files-read-from-the-project-and-the-users-folder.md) in "Names resolve like skills", which stays accepted for the rest.

**A pick says its level.** A skill of the repo and a personal one may share a name, and [ADR-0047](0047-skills-are-read-from-their-files.md) then lists only the personal one. The list of skills also carries the ones a personal skill outranks, so the form offers both, each under its own title, and sends `project/<name>` or `personal/<name>`. The text typed after the flow token is a name alone: it is looked for where the flow looks for its skills, then among the personal ones. A `default:` is written in the file, so it follows the rule of the file: the default of a project flow is a skill of its repo. The run records the name alone; the level is that of its skill version, which a run again reads to look at the same place.

**One name stays one skill in a run.** A run gives its sessions one folder for each skill name. A pick whose name another step, or an item written in the file, runs with other content refuses the start with a message, instead of running the wrong one of the two. An item computed during the run that names the picked skill gets the one picked.

**The file is judged before the launch.** The flow is listed with its problem when the input does not exist, is not of `type: skill`, may stay empty, or defaults to a skill that is not offered, and when the step has no `id:`: its name would otherwise change with each launch. `skill` mixes with no other type, since a text that is not a skill could not run, and is never secret, since the run shows what it plays.

**A flow another flow calls cannot ask for a skill.** The calling step has only a text to give, with no list to pick from, so the calling flow is listed with its problem.

**A picked skill edited in the checkout makes a local copy.** The step may run any project skill, so each one that differs from the base ref is listed, as for a `foreach:` step that computes its items.

Set aside: letting any reference stand for a skill, an output or an item included, which would be known only once the run is under way, too late to freeze; resolving the pick when the step starts, which would run the skill as it reads then; `skill` as a plain text checked at launch, which offers no list.
