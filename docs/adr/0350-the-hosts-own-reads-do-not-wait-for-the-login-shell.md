---
status: proposed
---

# 0350 — The host's own reads do not wait for the login shell

This narrows one decision of [ADR-0008](0008-agents-get-the-login-shells-whole-environment-from-a-background-read.md), that `ProcessService` waits for the login shell before every process it starts; the rest of it stands, "Nothing is written to disk" included. On each launch, a repo's flows, branches and skills on New task stayed empty for as long as the user's login shell took to start, 4 s with a 4 s shell and 30 s with one that hangs, though git was there and ready.

- **A few reads use the early environment.** While the first read is under way, it is what the app was launched with and the known folders, where macOS and Homebrew put git. It serves the reads of a repo's refs, commits and committed files, the listing of the user's own skills, and the first name New task shows in a branch's name, which is read again when the branch is made. Everything else waits for the whole environment: agents, terminals, every git command that writes, fetches or runs hooks or filters, every read whose answer decides what is deleted, and the flows read to launch one or to pause an automation. A new caller waits unless it asks not to.
- **An early failure is never the last word.** When no usable git is found early, or git fails, runs out of time or does not start, the read waits for the shell and is asked again. Refs and objects do not depend on which git reads them, so an early read that succeeded is right even if the shell then names another git.
- **What the shell moves is read again.** `HOME`, `XDG_CONFIG_HOME`, `CLAUDE_CONFIG_DIR` and git's own `GIT_CONFIG_*` decide which config and skills are read. When the shell sets one of them to another place than the launch did, the window reads everything again once the shell has answered.

Keeping the shell's last `PATH` on disk was tried and dropped: it only helps a git that is nowhere but on the shell's `PATH`, and it brings a file to protect, a stale answer to handle and a first launch that still waits.

We accept that a user whose git is only on the shell's `PATH` waits as before, and that one whose shell moves `CLAUDE_CONFIG_DIR` sees the skills of the usual folder until the shell answers.
