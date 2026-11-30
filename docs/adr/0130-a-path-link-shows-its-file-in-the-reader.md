---
status: accepted
---

# 0130 — A path link shows its file in the reader

Replaces, in [ADR-0065](0065-terminal-links-come-from-our-own-providers.md), where a path link opens and how the host checks it: a ⌘-click opened the file in the default editor, through `openIn.openFile`. The rest of ADR-0065 stands.

A path Claude prints is most often a file it just wrote or is talking about, and the user wants to read it next to the conversation, comment on it, and go back, not switch to another app. The reader can now show any text file of the worktree, so a ⌘-click on a path link shows the file in the reader, at the line written after it, as a link in a document already does.

`useOpenPath` first writes the path from the worktree's root, without `.` or `..`, and says a path that leaves the worktree is not in this task; it then asks the host's `document.checkPaths` what the file is: a file that is not there says it is not in this task, a file the reader cannot show (an image, an archive) still opens in the default editor, and any other file is shown in the reader. The link card says "⌘ click shows it in the reader". ⌘O keeps opening the worktree in the editor.

We accept a card that says "reader" over a binary file that will open in the editor, since the page does not ask the host about a path before the click (ADR-0065).
