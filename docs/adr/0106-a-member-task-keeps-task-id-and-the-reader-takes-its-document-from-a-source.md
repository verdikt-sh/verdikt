---
status: accepted
---

# 0106 — A member's task keeps `taskId` and the reader takes its document from a source

A Mac in an organisation opens the task of another member from the Board, at `/board/tasks/$taskId`, and reads its documents in the right panel and in the full page, read only, with the comments working as on its own documents. Two things had to be settled: how that route gets the panel's tabs, which [ADR-0074](0074-the-panels-tabs-live-in-the-url-and-belong-to-one-task.md) ties to one task through the `taskId` of the URL; and where the reader gets a document that is not in any worktree of this Mac.

**The member's route keeps the parameter name `taskId`.** The `/_app` guard of ADR-0074 then owns the tabs of a colleague's task exactly as it owns those of mine: the tabs follow the URL, arriving at another task drops them, and the full page (ADR-0076) works unchanged. The route marks itself with `staticData.memberTask`, and the few places that must tell the two apart read `useOnMemberTask()`, directly or through `useOwnTaskId()`, instead of comparing route paths: the panel container mounts a `MemberPanel` in place of the task's `Panel`, and the sidebar, the shortcuts, the command menu and the last place remembered see no task of mine there.

**The reader takes its document from a source.** `TabReader` receives a `ReaderSource`, `{ kind: "task" }` or `{ kind: "member", owner }`. A task source reads the worktree through `document.readFile`; a member source reads `team.readDocument`, which the host answers from its disk cache or the server. The source also decides what the reader offers: a member's document has no "Add to artifacts", no "Open in" an editor, no `file:line` link into a worktree, a header that names whose session it comes from with a "Read only" badge, and its own message when the server cannot give it. Everything else, the views, the find bar, the comments, the full page, is the same reader. The comments need only `taskId` and `path`, which the core and the server already accept for a thread on another member's shared task; the source only tells them whose document it is.

Set aside: a separate parameter name such as `memberTaskId`, which would leave the guard of ADR-0074 unaware of the route and need a second tab owner; a second reader for members, which would copy the views, the find bar and the comments; comparing the route path in each reader, which copies the string `/board/tasks/$taskId` into every place that must know.
