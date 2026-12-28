---
status: accepted
---

# 0138 — Comments reach the agent through the clipboard

[ADR-0086](0086-the-host-pastes-into-a-session-inside-its-queue-as-one-bracketed-frame.md) had the host type a set of comments into the prompt of a session's Claude Code: "Paste to agent" opened a dialog to pick a live session, and `session.paste` wrote the text as one bracketed frame, inside the session's queue, refusing a session that was off, waiting on a permission, not ready for a paste, or a text too long. The dialog was a step between the member and their agent, it could only reach a session Verdikt ran on this Mac, and the host carried a whole chain for it: the contract route, a command, the session's checks, and a PTY process that followed bracketed paste on every program's output. This ADR replaces all of ADR-0086, and the sentence of [ADR-0106](0106-a-member-task-keeps-task-id-and-the-reader-takes-its-document-from-a-source.md) on the live sessions the dialog offered.

**Copy for agent writes the comments to the clipboard.** "Copy for agent" on a thread and "Copy all for agent" in the comments menu build the same text as before, the quote and the comments, and write it to the clipboard with no dialog; a toast says whether the copy worked. The member pastes it into the agent themself, in a Verdikt terminal with ⌘V or in any other agent, and sends it when they choose.

**The host no longer types into a session.** The contract has no `session.paste`, and the codes `SESSION.WAITING_FOR_INPUT`, `SESSION.PASTE_NOT_READY` and `SESSION.PASTE_TOO_LONG` are gone with it. `SessionService` has no paste, the terminal module no paste command, and the PTY process no longer follows whether a program asked for bracketed paste nor answers a paste request. A terminal still pastes what the member pastes into it, through xterm. [ADR-0313](0313-a-command-starts-a-session-and-types-in-it-with-no-window.md) amends this: a command may type in a session, with the refusals named here; the page still does not.

Consequences: there is no session to pick, so a comment reaches any agent, on this Mac or elsewhere, and none is guessed from the task list. Nothing guards a session waiting on a permission any more: the member sees the question in the terminal before they paste, as with any text they paste there. The format of the text is unchanged, and `neutralisePasteControls` still turns ESC and U+009B into `␛` in it, as it does for ⌘V in a terminal; with no host left to call it, it moves from `@repo/sdk/paste-safety` to the page, in `apps/web/src/lib/paste-controls.ts`.

Set aside: keeping `session.paste` beside the clipboard for a later use, which would leave a route, a command and a PTY protocol message no page calls; keeping the PTY process's watch of bracketed paste, which only the host's paste read.
