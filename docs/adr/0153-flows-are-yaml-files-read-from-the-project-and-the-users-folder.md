---
status: accepted
---

# 0153 — Flows are YAML files read from the project and the user's folder

A flow chains skills of Claude Code, one per step, in one session. It needs a place to live that the user can write by hand, review in a pull request and share with a repo, and a format a later editor in Verdikt can rewrite without losing what the user wrote.

**A flow is one YAML file.** A project flow is `<root>/.verdikt/flows/<name>.yaml` of a registered repo, beside the repo's scripts; a personal flow is `~/.verdikt/flows/<name>.yaml`. The file's name is the flow's name and its token, `/<name>`. The file holds an optional `description`, optional defaults `model`, `effort` and `permissions` (`default`, `ask`, `accept-edits`, `auto` or `full-access`, where `default` means the session's own mode), and `steps`. A step is a map whose key tells its type: only `skill:` exists today, with an optional `then` (`waits`, the default, or `goes-on`) and an optional `model` and `effort` that override the flow's. A step of a type this version does not know keeps the flow listed but not launchable, with its reason, so a file written for a newer Verdikt is never dropped nor half run.

**Settings resolve step, then flow, then toolbar.** A step's model and effort win over the flow's, which win over what the toolbar of New task holds; the flow's permissions win over the toolbar's. The resolved model and effort of every step are frozen in the flow snapshot of the run at launch, so editing the file later never changes a run under way.

**Names resolve like skills, and a flow wins over a skill.** A personal flow wins over a project flow of the same name, as a personal skill does (ADR-0047). A project or personal flow is launchable in a repo only when each of its steps names a skill that repo offers: a project skill of that repo, a personal skill, or an organisation skill by its full name `<namespace>:<skill>` (ADR-0156). An organisation flow may call only the organisation's skills. When a flow and a skill share a name, the token starts the flow.

**The core reads the files with `yaml`.** The flow module parses each file with the `yaml` package (ISC), through its Document API, which keeps comments and layout when a later change writes a file back, and checks it with zod. An invalid file is listed with its problem and never throws; a missing folder is an empty list. The dependency sits in `packages/core` only; the page never parses YAML, and recognises nothing: it sends the raw prompt, and `FlowService.expand` tells whether it names a flow.

Set aside: one JSON file, which takes no comments; flows inside the skills' own `SKILL.md`, which Claude Code would read as skills; a reader of our own, as the skill module has for frontmatter, since a flow is a whole document with nested lists, not a few keys.
