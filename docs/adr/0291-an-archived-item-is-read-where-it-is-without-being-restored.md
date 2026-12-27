---
status: accepted
---

# 0291 — An archived item is read where it is, without being restored

Looking at what an archived task had done meant restoring it: a worktree recreated, its `launch` run, a session turned on, and an archive to do again afterwards. An archived task, session or flow conversation now opens read-only from the Archived page, and **opening it starts, writes and recreates nothing**.

**Each thing is read from the place an archive left it in.** The runs, their steps and their logs are rows and files of the host. A conversation is read from its conversation file, or from its conversation copy when Claude Code no longer has the file, and shown as text, without a terminal, since a terminal needs a program. A document is read from the task folder when it is still there, else from the kept copy, else from the organisation's server. What comes from the server is shown and not kept: only a restore puts documents back. [ADR-0100](0100-a-document-goes-up-as-a-synced-row-and-a-blob-named-by-its-hash.md) had the server's copy read by a restore alone; an archived task is now its second reader. While the server is out of reach, the documents this computer last knew stay listed, closed.

**What cannot be opened is known before the click.** The archived task says which of its sessions have a conversation on this computer, and where its documents are, so a row that leads nowhere is not a link. Asking for each conversation on the click would be cheaper to list and would open pages with nothing on them.

**The pages have their own addresses, under `/archived`.** The page of a live task assumes a worktree and processes, and follows the task of its address: its panel, its terminal, its turning on. Showing an archived task there would have every one of them ask whether the task is archived. An archived page is made of the same parts, given only what can be read, and leads to the page of the live task once the task is restored.

The trade-off: a long conversation is read from its last part only, a document on the server is out of reach offline, and a conversation only the server holds is not read yet.

Set aside: restoring in secret into a temporary worktree, which would write to the user's repo and run their scripts; and keeping on this computer the documents downloaded to be read, which would make a second kept copy to follow and to delete.
