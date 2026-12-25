---
status: accepted
---

# 0280 — A person chooses the version of a conflict git cannot mark

A merge step tells that a conflict is resolved by counting the markers left in its files ([ADR-0226](0226-lanes-own-worktree.md)). Git writes markers only when both sides changed the same text. When one lane deletes a file another changes, when both change an image, or when they rename a file apart, git keeps one version in the worktree and writes no marker. The count was then zero from the start: the agent's first reply ended the conflict, and the work of one lane was gone with nothing to say so. The same went for a text file too big to be read.

**A path git left in conflict is never resolved by the count of markers alone.** Git says itself which paths of a merge are in conflict and why. Verdikt keeps, for each one, whether git wrote a marker in it. A path markers alone cannot settle is an unmarked conflict: a deletion against a change, a binary file, a link, a file over 16 MB, or paths renamed, moved or retyped on both sides, even when git also wrote a marker in one of them.

**A person always chooses the version, never the agent.** Only a person knows whether a deletion or a change was meant, and a wrong guess loses work without a word. Letting the agent declare a choice was set aside for that reason, whatever its answer says. When git also wrote markers, the agent resolves the text as before, and the step waits for the choice after it. When no file holds a marker, no session opens. The step is held like any other unresolved conflict, and tells the user once.

**The step says what each side did and offers both versions.** The side already merged is named when it is known: the task, or the one lane merged before that changed the file. Otherwise it is the files so far. A side that deleted the file reads as deleting it, not as keeping a lane. When git has no two whole versions to give, as when both sides renamed the file or a file took the place of a folder, the step offers to keep the files as they are, or to leave the lane out. It never goes on by itself.

**Once every file is chosen, the merge goes on by itself.** It checks the markers, merges the next lane, and `resolve: always` reviews the whole after the choices. The merge report keeps which version was chosen of each file, so a choice made before the app closes is still made after.

**A choice writes exactly the version chosen.** Its bytes, its mode or its link target come from the commit of that side, or the file is removed. A file changed by hand since the merge is not replaced by the first choice: nothing is written, the step says the file changed, and offers to keep it as it is beside the two versions. A choice sent twice, or for a merge that no longer waits for it, is refused and writes nothing.

**Stop names the files nobody chose, as it names those that hold a marker.** Without a marker to look for, such a file is still in conflict while it reads exactly as the merge wrote it and nothing else played in the task since. Its button puts the files back in the same way.

Consequences: a merge may now need a person even when its agent did its work. A merge that was already waiting when the app was updated has no record of its unmarked conflicts, and is still judged by its markers. A kept variant is not concerned: `choose:` stops on any conflict and writes nothing (ADR-0224).

This amends ADR-0226 in three of its paragraphs: "A lane in conflict goes to a resolve session, and the step waits for a person only if the agent fails", which now holds only for a conflict git marked; "A merge step in conflict is not skipped", which holds until the last choice too; and "Stop leaves a conflict in the files, and the task says so", whose files are not only those that hold a marker. ADR-0226 stays accepted for the rest.
