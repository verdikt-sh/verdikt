---
status: accepted
---

# 0153 — The reader's header shows the path and gives each copy its own control

The reader's header named a file by its folder and its name, said where it came from in words ("In the worktree", "Added to artifacts", "Léa's session" next to a Read only badge), and hid every copy behind one Copy icon that always opened a menu. Copying the contents, the most frequent copy, took two clicks, and the path, which tells the file apart from another of the same name, was cut first when the panel narrowed. This replaces, in [ADR-0139](0139-the-reader-copies-from-its-data-through-one-copy-menu.md), the section "One Copy icon, always a menu", and the words "by the menu or a shortcut" of "A copy is said by a check, not a toast"; the rest of ADR-0139 holds.

**The header reads: lines, member, path, age, then the actions.** The line range chip comes first when the reader holds one. A colleague's document then shows one chip, their avatar, first name and a lock, which says "From Léa's session · Read only" to a screen reader and in its tooltip, and never shrinks; below 430 px it keeps the avatar and the lock. My own documents show no chip, and no label says whether a file is in the worktree or an added document: the Add to artifacts button already says it. The path follows in monospace: relative to the worktree for a file of the worktree, relative to the task folder for a task document (`.verdikt/tasks/<slug>/` left out). It is cut from the left, so the file name stays in view, and keeps about 84 px at any width. The age, always shown, closes the left side.

**Each copy has its own control.** `Copy contents` is an icon button that copies in one click, ⇧⌘C still running it. `Copy path` is the path itself: a click copies the absolute path, with its line range as ADR-0139 says, a copy icon appears on hover, and ⌥⌘C still runs it. `Copy link` is its own icon button, shown only for a document shared on a server; while sharing is paused it stays, turned off, its reason in its tooltip. Each one turns into its own check for 1.4 s after a copy, by a click or a shortcut, so the check always says which copy was made. When the page has no absolute path to give, a colleague's document of which this Mac keeps no copy, the path is plain text. ⌘K is unchanged.

**The actions stay in view down to 380 px.** Rendered | Source shows both words from 560 px and one toggle below; Add to artifacts keeps its label from 480 px and its icon below. The path gives way first, down to its minimum, and nothing else hides.

**Considered and set aside.** Keeping the menu with the contents one click away: it keeps two clicks for the path and the link, and a control whose click depends on the file. A Copy path icon beside the path: it repeats the path for the same action, where clicking what one wants to copy is shorter. Keeping "In the worktree" and "Added to artifacts" as words: the path and the Add to artifacts button already say where the file is.
