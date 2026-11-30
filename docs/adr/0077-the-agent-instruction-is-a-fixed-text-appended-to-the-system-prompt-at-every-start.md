---
status: accepted
---

# 0077 — The agent instruction is a fixed text appended to the system prompt at every start

Verdikt tells every Claude Code it starts where to write the documents a person reads (the folder of `.verdikt/tasks/` that holds `task.md`), to keep secrets out of them, to stay in its worktree, and how to format Markdown so the reader renders it. Settings › Agents shows that text, read only. Claude Code builds its system prompt on a conversation's first request and records it; a resume reuses the recorded prompt until the conversation is compacted, and from then on the prompt is rebuilt from the flags of the current start.

**The agent instruction is one fixed text of the session module, passed whole through `--append-system-prompt` at every start, the first and every resume.** The flag comes after the one `--settings` ([ADR-0053](0053-claude-code-reports-to-a-loopback-hook-receiver-opened-at-the-first-start.md)) and before the `--` that ends the options of a first start. Passing it on every resume is what makes the text survive a compaction, and keeps the arguments of a start the same from one start to the next. The text goes in the argument list, never through a shell, so its line breaks reach `claude` as they are. Settings reads it from the host through `session.agentInstruction`, so what the page shows is what every session receives.

**The text names no task.** The session module builds the arguments of a start without knowing the worktree or its folder name, so the text names the task's folder by the `task.md` it holds; the text Settings shows is the text sent, word for word.

Set aside: a skill or a `CLAUDE.md` written into the worktree or `~/.claude` (Verdikt writes nothing there, and both reach the model after the first message rather than in the system prompt); replacing `<task>` with the task's folder name at each start (the session module would need the worktree, and the text sent would differ from the one shown); `--append-system-prompt-file` (a file to write and keep for every start, for a text well under the command line's limit).
