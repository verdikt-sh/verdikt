---
status: accepted
---

# 0275 — A variant not kept stays readable, and its conversation turns off at the choice

Once a choose step kept a variant, the others were half gone: Keep dropped their run ref and the files of their variant folder, so their changes could no longer be read, while their conversations stayed on. The app said the opposite, that the conversation was read only. It changes the last two sentences of "Keep applies the winner by a three-way merge" in [ADR-0224](0224-variants-of-a-choose-run-one-after-another-from-one-start-snapshot-and-keep-merges-the-winner.md), which stays accepted for the rest.

**Keep deletes nothing of a variant it does not keep.** Its run ref and its variant folder stay as long as the start's and the winner's: an archive run drops the refs once it has removed the worktree, and the folder goes with that worktree. The person can compare what was kept with what was not, days after the choice. `keep:` only says whether the artifacts of the others also become task documents under `variants/<slug>/`: `artifacts` copies them there, `none` adds nothing to the task.

**The conversations of the variants not kept turn off once the winner is applied.** Whoever answered, a person, a judge or a notify script, the flow turns off every session that a variant not kept played, those of its earlier attempts and of its sub-flow included. It does so after the choose step ended a success, never on a conflict or a failed Keep, where the choice is still open, and without holding the run back. A session that cannot be turned off is logged, and the choice stands. The conversation is a normal one: a person may resume it, and it then works in the worktree, which holds the kept version. The conversation of a variant that ran in a lane worktree is still read, and not resumed: its worktree is removed at the choice, and Claude Code files a conversation under the folder it ran in ([ADR-0226](0226-lanes-own-worktree.md)).

Consequences: the refs and the folders of every variant take disk until the task is archived, which is what they already took while the choice waited. A run kept before this change has no ref for its other variants, so the app shows their documents alone.

Rejected: keeping the changes as a patch file, a second format for what a ref already holds; closing or archiving the conversations, which hides what the person may want to go back to; and turning them off when the choice is asked, since a person may talk to a variant to decide.
