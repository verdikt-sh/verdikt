---
status: accepted
---

# 0164 — Flows are YAML files read from the project and the user's folder

A flow chains skills of Claude Code, one per step, in one session. It needs a place to live that the user can write by hand, review in a pull request and share with a repo, in a format that takes comments.

**A flow is one YAML file.** A project flow is `<root>/.verdikt/flows/<name>.yaml` of a registered repo, beside the repo's scripts; a personal flow is `~/.verdikt/flows/<name>.yaml`. The file's name is the flow's name and its token, `/<name>`. The file holds an optional `description`, optional defaults `model`, `effort` and `permissions` (`default`, `ask`, `accept-edits`, `auto` or `full-access`, where `default` means the session's own mode), and `steps`. A step is a map whose key tells its type: only `skill:` exists today, with an optional `then` (`waits`, the default, or `goes-on`) and an optional `model` and `effort` that override the flow's. A step of a type this version does not know keeps the flow listed but not launchable, with its reason, so a file written for a newer Verdikt is never dropped nor half run.

**Settings resolve step, then flow, then toolbar.** A step's model and effort win over the flow's, which win over what the toolbar of New task holds; the flow's permissions win over the toolbar's. The resolved model and effort of every step are frozen in the flow snapshot of the run at launch, so editing the file later never changes a run under way.

**Names resolve like skills, and a flow wins over a skill.** A personal flow wins over a project flow of the same name, as a personal skill does (ADR-0047). A project or personal flow is launchable in a repo only when each of its steps names a skill that repo offers: a project skill of that repo or a personal skill (ADR-0268). When a flow and a skill share a name, the token starts the flow.

**The core reads the files with `yaml`.** The flow module parses each file with the `yaml` package (ISC), through its Document API, and checks it with zod. An invalid file is listed with its problem and never throws; a missing folder is an empty list. The dependency sits in `packages/core` only; the page never parses YAML, and recognises nothing: it sends the raw prompt, and `FlowService.expand` tells whether it names a flow.

**Verdikt only reads flows.** Every flow is read-only in Verdikt, since a flow is changed where it is shared: a personal flow in its own file, a project flow in its repo through a pull request. The detail of a flow offers one way out. A flow whose file GitHub serves, a project flow of a repo whose `origin` is on `github.com`, offers "Edit on GitHub", which opens the file on the default branch the clone knows from `origin/HEAD`, or on `HEAD`, which GitHub reads as the repository's default branch, when the clone does not know it; `flow.get` asks the repo module for that address, `RepoService.gitHubFileUrlOf`, and the page never parses a remote. Any other flow offers "Open in <editor>": `flow.open` opens the file the catalog knows for that flow, never a path the page sends, in the default editor of the Open in list, launched from the file's folder, through `OpenInService.openInEditor`.

Set aside: one JSON file, which takes no comments; flows inside the skills' own `SKILL.md`, which Claude Code would read as skills; a reader of our own, as the skill module has for frontmatter, since a flow is a whole document with nested lists, not a few keys. An editor of flows inside Verdikt, written first and then removed: nobody changes a shared flow there, and it rewrote files the user also edits by hand.
