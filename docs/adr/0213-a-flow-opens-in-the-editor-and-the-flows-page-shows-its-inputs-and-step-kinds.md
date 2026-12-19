---
status: accepted
---

# 0213 — A flow opens in the editor, and the Flows page shows its inputs and step kinds

The detail of a flow is where a user starts changing it, and since [ADR-0164](0164-flows-are-yaml-files-read-from-the-project-and-the-users-folder.md) the agent changes the file for them. Sending a flow hosted on GitHub to the GitHub file page left Verdikt for a web editor and kept two ways out where one is enough. This replaces, in ADR-0164's paragraph "Verdikt only reads flows", the sentences on "Edit on GitHub" and `RepoService.gitHubFileUrlOf`; in [ADR-0162](0162-organisation-skills-and-flows-come-from-a-plugin-repository.md), "their detail offers Edit on GitHub"; and in [ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md), "never Edit on GitHub, whose address would show the base's file". The rest of those ADRs holds: a flow stays read-only in Verdikt, and an organisation flow is still changed by a pull request on the plugin repository.

**Every flow offers "Open in <editor>".** The detail of every flow, project, personal or organisation, a local draft or not, offers "Open in <editor>" when the Open in list has a default editor, and nothing else: `flow.open` opens the file the catalog knows for that flow, the clone of the plugin repository for an organisation flow, as the "…" menu of the row and the page already did. `flow.get` no longer gives an edit address, and the repo module no longer builds GitHub file addresses.

**The list counts a flow's inputs.** `flow.groups` gives each flow `inputCount`, the number of inputs its file declares, `0` for a flow whose file has a problem. A row shows it when it is not `0`, and, for a flow that can start, a "New task" link on hover or focus that opens the New task form with that flow chosen.

**The detail shows what a flow asks and what each step is.** A flow with inputs lists them above its defaults: the name, its type, or its types in brackets when it accepts several, and its default when it has one, otherwise whether it is required or optional. Each step card names its kind, Session for a skill step and Script for a script step; a script step shows its command as written, with no model or effort, since it starts no session.

Set aside: keeping "Edit on GitHub" next to "Open in <editor>", two ways out for one action; showing the suggest script of an input, which `flow.get` does not give today.
