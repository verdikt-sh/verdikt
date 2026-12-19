---
status: accepted
---

# 0214 — A step output may name a refresh script that tells its state on the task

A step's outputs ([ADR-0207](0207-flow-inputs-and-step-outputs-are-typed-and-a-required-output-holds-its-step.md)) are values such as the link of a pull request or of a preview. The user wants to see them on the task, with what they stand for now (the pull request open, its checks, the preview ready), without Verdikt knowing GitHub, Linear or any other service.

**The flow names the script, Verdikt only runs it.** An output declaration may say `refresh: ./<path>`, a script of the flow next to its file, as an input says `suggest:`, and `show: false` to keep the output off the task's header and the Board. A `secret: true` output takes no `refresh:`. Nothing in Verdikt reads a service: example scripts live in a repository or a plugin.

**It is frozen and trusted like a step's script.** The flow module freezes the refresh script at Start with the step scripts, in the flow snapshot, and the question at Start asks about it with them. The script module runs it only while the file in the task's worktree is the version the run started with and the user trusted it, through the same gate as a step script ([ADR-0044](0044-trust-keeps-the-approved-bytes-and-the-shebang-picks-the-interpreter.md)). Unlike a suggest script, it runs in the task's worktree, which exists by then, and only while the task has one.

**The contract is JSON in, JSON out.** The script gets `{"value": "<the output's value>"}` on stdin, with the environment of a suggest script and none of Verdikt's, and prints `{"label", "state"?, "tone"?, "checks"?, "rows"?}` on stdout; unknown fields are ignored. It has 10 seconds and 16 KB of output, and one play at a time per output: a second ask while one runs gets the same answer.

**The state lives in memory and in the screen's cache.** The script module keeps the last state each output read while the app runs, and answers a failure (the script changed, untrusted, no worktree, too slow, too big, a non-zero exit, unreadable JSON) with that last state, which the chip shows greyed with why. Nothing is stored: the app asks again when the task opens, every 60 seconds while the task is on screen and the app is in front, and when the user points at a chip after 30 seconds. The Board shows the state the task last read, without asking.

Set aside: built-in readers for GitHub or Linear, which tie Verdikt to services; storing the state in the database, which would show a stale state as current after a restart; running the script from the host every 60 seconds whether or not the task is on screen, which spends a service's rate limit on tasks nobody looks at.
