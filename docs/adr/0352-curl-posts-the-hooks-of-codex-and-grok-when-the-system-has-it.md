---
status: proposed
---

# 0352 — `curl` posts the hooks of Codex and Grok when the system has it

Codex and Grok run a command for each hook, `"$VERDIKT_COMMAND" hook <event>` ([ADR-0327](0327-codex-holds-a-session-with-hooks-approved-for-that-start.md), [ADR-0328](0328-grok-holds-a-session-with-hooks-in-a-plugin-given-to-that-start.md)), and wait for it to end. That command started the app's executable in Node mode ([ADR-0182](0182-agents-report-frictions-through-a-plugin-the-host-writes.md)), a whole Electron to post a few hundred bytes, once per tool call with Codex and twice with Grok.

**The command posts a hook with `/usr/bin/curl`, and every other word still goes to the app's executable.** The text of the hook does not change, so neither does the hash Codex trusts. The report is the same, on the same receiver, with the same token, checks and limit of 1.5 seconds, and the command still says nothing and ends with 0.

**The app's executable remains the way when `curl` cannot do it.** No `/usr/bin/curl`, one that cannot run or is too old for an option, a sandbox that keeps it from its settings, or an environment without the address or the token: the command goes on as before. Each of these shows before `curl` reads the report, so nothing is lost.

**The token goes through a pipe.** `curl` reads the address and the token as settings from a descriptor the shell writes to, never from its arguments, which other accounts can read, nor from a file. A shell told to trace what it runs stops doing so first.

**Only the receiver is reached.** The address is always `127.0.0.1` and a port, the settings and the proxies the user has for `curl` are left out, and no redirect is followed. The path of `curl` is fixed, so a program of that name in the project never receives the token.

[ADR-0053](0053-claude-code-reports-to-a-loopback-hook-receiver-opened-at-the-first-start.md) rejected a `curl` script per hook for Claude Code, which posts its hooks itself. It still does. Codex and Grok start a process either way, and this only makes it a light one.

## Consequences

- The time limit starts once the report was read. The two seconds the agents give a hook still bound the whole, and both agents close the input of a hook as soon as they wrote it.
- A hook is posted in two places, the shell and the script of the command, held together by one spec.

Rejected: `async` hooks of Codex, whose reports could arrive after the end of the reply; a helper compiled for each platform, one more thing to build and sign.
