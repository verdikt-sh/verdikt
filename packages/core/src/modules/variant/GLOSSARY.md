# Variant

Capability: keeps the variants of a variant step apart, and applies the one a choose step keeps.

A variant step plays its variants from the same start, one after another in the task's worktree under `workspace: shared` (ADR-0224), or at once, each in a lane worktree of its own, under `workspace: own` (ADR-0226), and the variant context keeps them apart. A flow run asks it to start a variant step, to set a variant aside once it ends and to keep the variant a choose step picked; a start waits until the task's worktree is ready and fails when it failed, and the kept variant is applied by a three-way merge on the start, a conflict writing nothing, and its documents are merged into the task folder on the start folder, so a document written since stays (ADR-0269). Each variant's changes sit on a run ref and its artifacts in its variant folder; once the choice is made, the artifacts of the kept one become documents of the task under their own name, the keep mode says whether those of the others do under `variants/<slug>/`, or `variants/<slug>@r2/` from the second run on, the comments of each document follow it (ADR-0278), and a keep deletes nothing of a variant set aside, whose folder stays until the task is archived (ADR-0275), though a person may delete one of its documents (ADR-0278). While the choice waits and after it, one read of the step gives the **Changed files** and the artifacts of each variant and the documents written in the task since the start, for the choice card and the reader panel, which also shows the diff of a changed file. `VariantWorkspaceService` carries the requests of a flow run, `VariantViewService` what the choice card and the reader panel show, `VariantDocumentsService` which documents changed since the start and how a keep merges them, `EarlierVersionService` which variant an earlier choice kept left a document in the task folder, `VariantArtifactsService` which files of a variant folder are artifacts, `VariantFolderDocumentService` which of the files each variant of a task wrote are documents, and which may be deleted, `VariantPlaceDomainService` where a variant sits on disk and in git, and `VariantDiskPort` the files the context copies, compares and removes. For a `workspace: own` step, `LaneWorkspaceService` makes the lane worktrees with the task folder and the state paths cloned in, sets each lane aside as a commit from its own lane worktree, and removes them at the join that ends their step or once the run is over, and `LaneMergeService` merges the lanes of a merge step into the task's worktree and checks the files of its resolve session for conflict markers (ADR-0226). `MergeNoteService` keeps the merge note of a conflict, and `LeftConflictService` says which files still hold a left conflict and puts them back as they were before the merge.

## Language

**Variant workspace**:
The worktree where a variant step plays from the same start: the task's own worktree, one variant at a time, or under `workspace: own` one lane worktree per variant, all at once (ADR-0226).
_Avoid_: sandbox

**Start folder**:
The copy of the task folder and of the state paths as they were when a variant step started, which the start snapshot leaves out.
_Avoid_: backup folder, baseline

**Variant folder**:
The folder that belongs to one variant of a variant step, which holds its artifacts and what of it is set aside outside git (ADR-0224).
_Avoid_: variant directory, output folder

**Artifact**:
A file a variant writes to its variant folder for a judge or a person to read (ADR-0224).
_Avoid_: output, attachment

**Changed files**:
The files a variant added, modified or deleted against the start snapshot of its step.
_Avoid_: diff list, modified files

**Set aside**:
Said of a variant that ended, whatever its end, whose changes are held apart from the worktree, on a run ref and in its variant folder.
_Avoid_: stash, park

**Merge note**:
The run ref that keeps which files a merge step wrote with a conflict and what each held before, so that they can be put back once the run is over (ADR-0226).
_Avoid_: merge backup, merge log

**Reset marker**:
The run ref that marks a variant already set aside whose worktree is not yet back at the start snapshot; what changed there since is kept under a ref before the reset ends (ADR-0244).
_Avoid_: reset flag, reset lock

**Keep marker**:
The run ref of what the worktree held before a keep wrote in it, from which a keep a quit cut starts over (ADR-0271).
_Avoid_: keep backup, keep lock
