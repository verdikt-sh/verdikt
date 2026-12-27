---
status: accepted
---

# 0311 — A command reaches the host through the door of who runs it

A person at a terminal, an agent in its session and a script of a flow all type the same `verdikt`. What each may do differs, so the host must know who acts, and a message cannot be believed about it.

**Who acts comes from the door, never from the message.** A command comes in by one of three, and each gives the host its **actor**: the person, the session of an agent, or the step of a script. The words are defined in the [glossary](../../packages/host/src/command/GLOSSARY.md) of the command. The window keeps its message port, and is the person.

**The person's door is a Unix socket in the data folder.** `command/` is readable by its owner only (0700), as are the socket and `host.json` (0600), which holds the path of the socket and a token made at each start of the host. A path over 103 bytes moves the socket to a private temporary folder. It opens after the host said it is ready, and the code of the commands is loaded when the first one is typed, by whichever door, so neither costs the boot anything, and a failure to open is logged and stops nothing. A socket nobody answers on is taken over; one that answers belongs to another Verdikt, and is left alone.

**The door of a session or a script is the hook receiver, on `/command`.** It takes the token the session already has, or the one of the **Command channel** of a step, revoked at the same moment as today. A notify script gets none: it answers its ask and nothing else ([ADR-0217](0217-a-choose-step-keeps-one-variant-and-a-notify-script-may-answer-an-ask.md)).

**The tools answer their own words.** An agent or a script that types `verdikt tool` with `list`, `show`, `run`, `wait`, `check` or `guide` is answered by the **Tool command** ([ADR-0307](0307-an-agent-runs-the-tools-through-the-command-of-its-session.md)), whichever of the two it types: the call is kept under its session or its step, and what the tool must ask is a **Tool question**, not a question of the command. `"$VERDIKT_COMMAND" tool` keeps its own path, `/tool`. For a person, the same words go through a runner like any other.

**A shell of an agent does not get in by the person's door.** The host asks the system which process is at the other end of the socket (`LOCAL_PEERPID` on macOS, `SO_PEERCRED` on Linux), walks up its parents, and refuses when one is a session or a script it started. The shell of a task, which a person opened, passes. Node has no call for this, so the host reads it through `koffi`, which it already ships for the process table ([ADR-0006](0006-one-watchdog-and-a-shared-sysctl-scan-stop-orphan-processes.md)), on the descriptor Node keeps for the socket. When that read fails, the host falls back on the process id the client sends. Either way it refuses an id of 1 or less, its own, and one the process table does not hold.

**The client holds no rule.** It sends the words typed, the folder and the width, and prints the frames that come back, one JSON per line, the same on every door. The host reads the words, so an old client never applies an old rule. The client prints the help by itself, since the cards are bundled with it: help works when the app is closed. The logs name a command, never its words. Errors are written the same way whoever makes them, the client, the door or a runner: a sentence, or with `--json` one object on one line.

**The input is read only when the words ask for it**, with `-` or `--stdin`, or when a hidden value is asked with no terminal. A command that read it anyway emptied the loop that called it, or waited for an input nobody would close.

**A command that waits gives its place back.** Few commands run at once, so a loop cannot fill the host, and short ones queue. Following a run or waiting for an answer takes no place.

**The command is called by the name it was typed with.** The launcher of another channel says its name, and every command printed starts with it. Inside a session it stays `verdikt`, the name found there.

**What stays possible.** A process of an agent that detaches from its parents, and that the process module no longer counts among those of the session, looks like a program the user started. So does a command an agent has another program run for it: a terminal multiplexer, a scheduler, an editor. And if the system cannot name the peer, a client that sends the process id of a shell of the user is believed.

**What this does not protect from.** A program that runs under the same account can read `host.json` and act as the person. It can already read the database and type in the files of the app, so it gains convenience and no access. The rules of [ADR-0312](0312-one-question-before-the-first-write.md) guard against a mistake or an injected instruction, not against a hostile program.

Rejected: a loopback port for the person, which any page or account could try; the token of a person in the environment of the shell, which every child would read; a second binary that opens the database, which would write beside the host.

This amends [ADR-0053](0053-claude-code-reports-to-a-loopback-hook-receiver-opened-at-the-first-start.md), for which a host with no session opens no socket: it still opens no port, and now a local socket. It amends [ADR-0182](0182-agents-report-frictions-through-a-plugin-the-host-writes.md) and [ADR-0206](0206-a-script-step-records-outputs-through-a-command-channel-with-no-session.md), whose tokens now reach every command. The five gestures they describe do not change when typed as `"$VERDIKT_COMMAND"`. Typed as `verdikt`, those a session has take the same door as any command; `output` and `flow answer`, which a script records with its own token, are handed to `"$VERDIKT_COMMAND"`.
