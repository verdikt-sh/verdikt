---
status: accepted
---

# 0254 — New marks a flow the base ref does not have yet

[ADR-0219](0219-a-new-flow-is-written-by-claude-in-a-checkout-task-or-opened-empty-in-the-editor.md) marks a flow New on the Flows page from its creation in Verdikt until its first launch. A flow launched once then looked like any other though nobody else had it, and one written by hand never had the mark.

**New marks a local draft.** A project flow the base ref does not have is New, however it was written and however often it ran, until it reaches the base ref. The hover of the mark says so. A personal flow has no base ref, so it is never New, and neither is a flow of a repo without one.

**A flow the base ref dropped is not New.** A checkout behind the base ref still holds a flow removed there since. The commit the checkout left the base ref at has it, so it carries no mark. It still launches from the working tree, the only place that has it.

**This amends ADR-0219** in its paragraph "A new flow is recorded until its first launch": the record no longer gives the mark. It still leads the New-flow screen. ADR-0219 stays accepted for the rest.

Set aside: a second mark for a flow never launched, which the list cannot tell apart from the first at a glance.
