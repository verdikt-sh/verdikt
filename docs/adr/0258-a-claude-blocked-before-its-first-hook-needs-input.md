---
status: accepted
---

# 0258 — A claude blocked before its first hook needs input

In a repository it never ran in, Claude Code opens on "Trust this repository?" and waits. It calls no hook before the answer, so the session read as idle while nothing would happen without the user. [ADR-0060](0060-claude-code-status-reports-are-read-in-the-pty-process-and-end-a-reply-no-hook-ended.md) reads the reports `claude` writes in its terminal, and says that a report never makes a session need input: only a hook does. At that question `claude` 2.1.357 writes a `blocked` report of the kind `permission`, once the probe is answered.

**A `blocked` report makes a session need input as long as its `claude` has called no hook since it started.** The session is announced like a permission request, once per question, with the text "Claude Code waits for an answer in its terminal before it starts". This amends ADR-0060 on that window alone: from the first hook on, the hooks are the masters again and a `blocked` report changes nothing.

**Any other report ends the wait.** `working`, `idle` or `done` puts the session back to idle, since a refused or accepted question may be followed by no hook at all, and a second question before the first hook is announced as the first was; a hook gives the status it always gives, and the end of the process ends the wait too.

Set aside: reading the question on the screen, which the product forbids; reading or writing Claude Code's own list of trusted folders, which is its private file and would answer for the user; applying `blocked` at any moment, which would make a second master beside the hooks.
