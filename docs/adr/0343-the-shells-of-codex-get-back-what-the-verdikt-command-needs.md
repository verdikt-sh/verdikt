---
status: accepted
---

# 0343 — The shells of Codex get back what the `verdikt` command needs

[ADR-0315](0315-an-agent-is-told-that-the-command-exists-and-looks-up-the-rest.md) puts `verdikt` on the `PATH` of a Codex session and gives it a mailbox, both through the environment. `shell_environment_policy` in the user's own settings may keep the variables of Verdikt from the commands Codex runs, or replace their `PATH`: the hooks still speak, so the session looks fine, but every command answers that `verdikt` is not found. This was tried on Codex 0.180.0.

**A start gives the shells back what the command needs, and only when the settings take it away.** With `-c`, for that start alone: `VERDIKT_COMMAND`, the folders of the mailbox, and the folder of `verdikt` before the user's own `PATH`. An `include_only` list is extended with these names. Settings that let every variable through get no option, and the file of the user is never written, as in [ADR-0327](0327-codex-holds-a-session-with-hooks-approved-for-that-start.md).

**The address and the token of the session are left out.** The mailbox needs neither, and the arguments of a program can be read by every other program of the machine.

Set aside: resetting the whole policy, which would hand the commands of Codex the variables the user chose to keep from them.
