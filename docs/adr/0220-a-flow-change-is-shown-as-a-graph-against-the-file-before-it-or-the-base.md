---
status: accepted
---

# 0220 — A flow change is shown as a graph, against the file before it or the base

After Claude changes a flow in a checkout task ([ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md)), the user could only read the text diff of the flow file and its scripts to see what moved. A flow is a graph of steps: a diff of lines says little about which step was added, which one changed and which links now go elsewhere.

**Verdikt keeps the flow file as it was before the last change.** Each Change this flow saves, in the host's `flow_change` table, the flow's id, its task, its session, when it was asked and the working-tree text of the flow file just before the session starts, one row per flow, replaced by the next change. The text is read when the task is saved, before its checkout is ready, so no session has written to the file yet. Only the flow file is kept, not its scripts: the graph is made of steps. The row stays after a discard, so the comparison then shows no change.

**A step is matched by its step id.** Two versions of a flow file are compared step by step: a step id found only after is added, only before is removed, and in both is changed when one of its own fields differs, places and route aside. A step present in both whose written `next:` or `on_fail` differs has a link changed. A renamed step is one removed and one added. Each edge of the resolved graph is compared by its answer and its target, so an edge that only moved because a step was inserted is drawn removed and added, without marking its step's link changed.

**The comparison is its own query.** `GetFlowChangesQuery` reads the working-tree file, the file at the base ref, and the file before the last flow change, and answers both comparisons, each step with the diff of its own YAML. A flow with no base ref has no comparison to the base; a base without the file compares with an empty flow; a version that does not parse has no comparison. Only the Edit page and the Local changes card of a flow with local changes ask for it, so the detail of any other flow stays as it was.

**Edit this flow shows it.** The primary button of a project flow's detail opens its Edit page: the graph of changes, compared with Before the last change or the base ref, with Change this flow under it, Open the session, Open in editor, Discard changes and Done. The Graph tab of the local changes shows the same graph, next to its text diff.

Set aside: the Test button of a step, which comes with testing a step alone; the diff of the scripts in the step panel; the graph of changes of a new flow.
