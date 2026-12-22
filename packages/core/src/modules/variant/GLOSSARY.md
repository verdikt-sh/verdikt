# Variant

Capability: keeps the variants of a variant step apart in one worktree, and applies the one a choose step keeps.

A variant step plays its variants one after another in the same worktree of a task, each from the same start, and the variant context keeps them apart (ADR-0224). A flow run asks it to start a variant step, to set a variant aside once it ends and to keep the variant a choose step picked; a start waits until the task's worktree is ready and fails when it failed, and the kept variant is applied by a three-way merge on the start, a conflict writing nothing. Each variant's changes sit on a run ref and its artifacts in its variant folder; once the choice is made, the keep mode says whether the artifacts of the others stay in the task folder. While the choice waits, the reader panel shows of each variant its **Changed files**, the diff of one of them, its artifacts and the **Compare** of an artifact between two variants. `VariantWorkspaceService` carries the requests of a flow run, `VariantViewService` what the reader panel shows, `VariantArtifactsService` which files of a variant folder are artifacts, `VariantPlaceDomainService` where a variant sits on disk and in git, and `VariantDiskPort` the files the context copies, compares and removes.

## Language

**Variant workspace**:
The worktree of a task while a variant step plays in it, one variant at a time, each from the same start.
_Avoid_: sandbox, variant worktree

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

**Compare**:
The lines one artifact adds and removes between two variants of the same step, read from their variant folders.
_Avoid_: diff view, side by side

**Set aside**:
Said of a variant that ended, whatever its end, whose changes are held apart from the worktree, on a run ref and in its variant folder.
_Avoid_: stash, park, reset
