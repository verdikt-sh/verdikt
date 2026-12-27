---
status: accepted
---

# 0307 — An agent runs the tools through the command of its session

An agent, or a script of a flow, can use the tools of a project once it can find them, read them and run them. It must do so without ever answering for the user. This adds to [ADR-0182](0182-agents-report-frictions-through-a-plugin-the-host-writes.md), [ADR-0206](0206-a-script-step-records-outputs-through-a-command-channel-with-no-session.md) and [ADR-0297](0297-a-tool-asks-before-an-agent-or-a-step-runs-it.md), which stay accepted.

**The command is the one sessions already have.** `"$VERDIKT_COMMAND" tool` lists the tools, shows one, runs it, waits for a call, checks how a tool is written, lists the runs that failed and prints the guide to write a tool. The command only sends its words to the hook receiver and prints the answer. `ToolService.command` reads the words and writes every text, so another command line can use it as it is.

**The caller comes from the token, never from a word.** The token of a session gives its session, its task and the name of its agent; the token of a script step gives its run and its step. No word of the command trusts a tool, answers a question, keeps a secret or names another session, and a call can be waited for by its own caller only. The answers are given in the window of the app alone.

**The Tool gate does not change.** Trust, confirm, missing secrets, held trusts, the time limit and the calls one after the other are those of ADR-0297. The rules of a flow come from the run the session or the script belongs to (ADR-0306). A script of a flow that calls the command follows the rules of an agent: the `confirm:` of the tool asks, since no step decides for it. Otherwise a script would be enough to avoid a question. A notify script and the test of a step cannot run tools.

**The command of an agent hands back after 90 seconds.** Claude Code stops a command after two minutes by default. Codex stops none: its shell gives the hand back to the model after 10 seconds, 30 at most, and the command goes on until the model asks for its end (measured with a command of 100 seconds). So the command ends with a code, 5 while the tool runs or 3 while the user is asked, and gives the line that waits for the rest: `tool wait <call>`. The call goes on: a yes given later still runs the tool. An agent that interrupts its command stops the call; when its session ends, a tool that already runs goes on to its end, as ADR-0297 says. Both cut the command the same way, so Verdikt tells them apart by the session: it is ending when Verdikt is closing it, or when its agent is gone within 3 seconds.

**The command of a script waits for the end.** A script has no such limit but the one of its step, and no one to type the next line: a hand back would only fail the step while its question stays open. The receiver sends a blank every minute, so that no HTTP limit cuts the wait. When the script ends, whatever the reason, its calls end with it: a question closes, and a tool that runs is stopped, or a Retry would run it a second time beside the first.

**The result keeps the type the tool gave.** A text prints as a text even when it reads as a number, `"1.10"` or `"00120"`, so an agent never gets another value than the tool wrote. A whole number too long for JSON readers prints as a text, with all its digits.

**A call waits for its worktree.** It waits until the worktree is there and, for a run, until `launch.sh` has ended or the user has declined it, within the same 90 seconds.

**An agent is told that the command exists, not which tools there are.** The agent instruction says it in two sentences and names `help`, which says in three lines what tools are, how to list them and how to read the guide to write one. A list would cost every session and go stale when the agent writes a tool. A skill step whose flow names `tools:` is told those names.

**Codex gets the same command, the same token and the same text, but its sandbox may block it.** Measured with codex-cli 0.154.0 on macOS, through `codex sandbox`:

| Sandbox                                 | TCP to 127.0.0.1 | Unix socket |
| --------------------------------------- | ---------------- | ----------- |
| `read-only`                             | refused          | not tried   |
| `workspace-write`                       | refused          | refused     |
| `workspace-write` with `network_access` | works            | works       |
| `danger-full-access`                    | works            | not tried   |

Verdikt starts Codex with `workspace-write` unless the task has full access, and with `read-only` when its task folder is locked. There the command fails at once, with code 4 and a sentence that says why and that only the user can change it. The other words of the command, frictions included, fail there with the same sentence and their usual code 1. A Codex step that cannot run the command is not told the `tools:` its flow names. A Codex step started by Verdikt, with a stand-in for its model, did both: with full access its shell had the token and ran a tool, and in `workspace-write` the command failed with code 4 in 0.3 s. Verdikt does not open the sandbox by itself: `network_access` opens the whole network, not only this machine, and what a sandboxed agent may reach is the user's choice.

**What the trust protects from.** It protects from mistakes, from a tool a colleague changed unseen and from instructions injected into an agent. It does not protect from a hostile program under the same account: an agent with a shell can run the script of a tool without Verdikt, and such a program can write in the database, whose rows of trust are not signed. That was already so for scripts ([ADR-0044](0044-trust-keeps-the-approved-bytes-and-the-shebang-picks-the-interpreter.md)).

The cost: an agent learns of a tool only if it looks, and the whole log of a long run is not kept: the command prints its last 100 lines.

Rejected: an MCP server, which Codex steps cannot use yet and which would put every tool in the context of every session; a request kept open until the tool ends, which the limits of the agents cut; passing the caller as an argument, which any agent could write.
