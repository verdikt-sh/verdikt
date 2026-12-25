---
status: accepted
---

# 0265 — A task starts from the branch the user chose for its repo

[ADR-0190](0190-project-flows-and-skills-are-read-at-the-base-ref.md) starts every task from the repo's base ref and reads project flows and skills there. A user who works on a long-lived branch, or tries a flow before it is merged, had no way to start from it: the flow list, the scripts and the worktree all came from `origin/main`.

**One choice gives everything.** The start branch of a repo gives the project flows New task lists, their scripts, the project skills, the project MCP servers and the commit the task's worktree branches from. No second choice can make two of them disagree. It is a remote branch or a local one, whose committed work alone counts, since a worktree starts from a commit.

**The host keeps the choice per repo, as a full ref.** `refs/heads/next` and `refs/remotes/origin/next` are two branches, which a short name would confuse. Choosing the base ref keeps nothing, so a repo whose remote renames its default branch follows it.

**The page names the branch it shows in each ask.** The list, the launch check and the creation of the task all carry the start ref, rather than let the host read its current choice each time: what the user reads is what starts, even when the choice changes in between.

**A task records its start ref.** Making its worktree again after a failure, recreating it, running a flow again and adding a flow to the task all use the branch the task started from, whatever the repo's choice has become. Once that branch is gone they use the base ref.

**A chosen branch that is gone is said, never replaced.** New task lists no flow, names the branch and leaves the choice open; a launch is refused. Falling back on the base ref would start other code than the branch on screen.

**Uncommitted flows are offered at two branches only**: the base ref, and the local branch the checkout is on. At any other branch the local copies and local drafts of the checkout belong to different work, so New task lists the flows of the branch alone.

**What shows and changes flows stays at the base ref.** The Flows page, flow conversations and the insights do not follow the choice, which is about starting a task. A task picked up from another member starts from the base ref too.

**The short commit is shown only where two versions of a flow are compared**, in Run from and Run again. Elsewhere, the task page, the header of a step and New task, a source is named by its branch.

The list of branches is read from the refs git already has, with no fetch, so it opens at once and offline. A branch pushed elsewhere shows after the next background fetch of ADR-0190.

This amends ADR-0190 in its first paragraph, for the branch a task starts from, and in "A launch says where a project flow comes from", for the commit; and [ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md) in "A launch runs the base flow unless the user picks the local copy", where the base is now the start branch, and the task's flow banner no longer shows the commit. Both stay accepted for the rest.

Set aside: a choice per task, which asks the same question at every launch; a choice kept by the page, which the other places that launch a flow would not know; a fetch as the list opens, which waits on the network.
