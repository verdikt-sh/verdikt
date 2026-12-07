---
status: accepted
---

# 0174 — A task turned off keeps its worktree file list

[ADR-0071](0071-the-files-of-a-worktree-are-listed-by-ripgrep-and-kept-in-memory.md) had a task turned off neither scanned nor sent, and dropped its list. The file search of a task that is off then found nothing, and the panel said that no file name matched, though the files were there: an off task is still a task the user reads, and its worktree is still on disk.

**The worktree file list of a task is scanned and sent whether the task is on or off.** `document.listFiles` and `document.watchFiles` answer an off task as an on one: from memory at once, scanned again behind, the first answer waiting for a scan. A rescan, the worktree becoming ready and a turn on scan it again, whatever the state of the task; turning a task off neither drops its list nor discards a scan under way. A task whose worktree is not ready still lists nothing at cursor 0, and a listed task whose worktree is gone, as after an archive, lists nothing from its next scan on, where turning off used to drop its list.

**Only the file list is exempt.** `TaskFolderSignalService` stays the one place that checks the task is on: it hands a rescan to the handlers registered with `handle` only while the task is on, and to those registered with `handleOnAndOff`, the worktree file list alone, in either state. The document list, the watch of the task folder and the scan of the shared documents still neither read, watch, scan nor send anything for an off task, and only they hear a turn off.

**What this changes in ADR-0071.** Its sentence "A task turned off is neither scanned nor sent; its list is dropped" no longer holds, nor does "checks there that the task is on" for the file list. The rest of it stands, and it stays `accepted`.

Set aside: telling the user, in the panel, that an off task has no file list and how to get it, which keeps a search that answers nothing for a task the user is looking at; scanning an off task only on demand but not on a rescan, which would leave a stream open on it waiting for a worktree that became ready.
