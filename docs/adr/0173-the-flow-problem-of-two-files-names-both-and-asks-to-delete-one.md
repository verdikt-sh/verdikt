---
status: accepted
---

# 0173 — The flow problem of two files names both, and asks to delete one

When a flow folder held both `review.yaml` and `review.yml`, the reason of the flow problem named both files, "Both `review.yaml` and `review.yml` exist. Keep one.", but the Problem card under it listed `review.yaml` alone and ended with "Fix the file: the steps come back on their own.", which sent the user to edit a file that holds no fault.

This partly replaces [ADR-0165](0165-a-flow-file-may-end-in-yml-and-its-flow-problem-says-where-it-lies.md), at "A flow problem has a place", for the problem of two files only; the rest of ADR-0165 stands, and it stays `accepted`.

**A flow problem may name the files it lies in.** A flow problem carries `files`: `null` when it lies in the flow's own file, which every problem but one does, or the files of one name when a folder holds both its `.yaml` and its `.yml` file. The flow keeps the `.yaml` file as the one Open in shows, as before.

**The contract carries a list of files.** The detail of a flow problem in the `packages/sdk` contract has `files`, at least one, in place of `file`: the flow's own file, or both files of the problem of two files. A problem with a place has one file, so its line and its excerpt still name that file. The desktop page and its host ship together, so no older reader of `file` is left to serve.

**The card names each file and asks to delete one.** The Problem card lists every file on a line of its own and, when there are two, ends with "Delete one of these files: the steps come back on their own." in place of "Fix the file".

Set aside: keeping `file` and adding the second file next to it, which says the same file twice; telling the two-files problem from the others by its reason's words in the page, which ties the page to a sentence of core; a list of every file in every problem of core, which says nothing more than `null` does for a problem of the flow's own file; a kind for each problem in the contract, which the page would only use to pick between two footers that the number of files already picks.
