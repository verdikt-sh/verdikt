---
status: accepted
---

# 0349 — A tool of the repo starts the automations of that repo

[ADR-0347](0347-a-trigger-is-a-tool-verdikt-runs-again-and-again.md) let only a personal tool start an automation, as the simpler case to begin with. A team that watches the same thing then copies one script to each computer, and each copy goes its own way.

**A project tool may start an automation of its repo, like a personal one.** This replaces the section "Only a personal tool may start an automation" of ADR-0347, and the rest of it stands. A team shares one script, and each person trusts it on their own computer. It is read and run in the main checkout, as any project tool a person runs, and never in a worktree, where an agent works.

**A change that is pulled stops the trigger.** A tool of the repo changes with the push of anyone, and only the version the user trusted runs. The cost is that each such change stops the automations it starts, on each computer that gets it, until its user has read it. Two people who count everyone's changes also each start a run for the same event, since an automation belongs to one person.

**The trigger says which of the two it is.** Elsewhere a project tool wins over a personal one of its name, and the personal one runs when the repo has none (ADR-0287). Nobody watches a trigger, so nothing takes the place of its tool: when it is gone or its repo is disconnected, the trigger stops and says so, and the user resumes it once it is back. A tool of another repo cannot start it, as the trigger keeps the level and the name of its tool, and its repo is the one of the automation.

Set aside: a trigger that names the repo of its tool, so that a tool of one repo starts work in another. Nobody asked for it, and a personal tool does it.
