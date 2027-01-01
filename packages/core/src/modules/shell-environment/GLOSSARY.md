# Shell environment

Capability: gives the environment of the user's login shell.

`ShellEnvironmentService` reads it once in the background when the host starts, and the `process` module builds every agent's environment on top of it (ADR-0008). `ShellEnvironmentService.locate`, which `missing` uses, looks a command up in that `PATH`, and looks again once the first read ends if it found nothing while that read was under way. `ShellEnvironmentService.earlyEnvironment` serves the few reads that do not wait for it (ADR-0346).

## Language

**Shell environment**:
The variables the user's login shell sets.
_Avoid_: user env, profile env, dotfiles

**Launch environment**:
The variables the app received when the operating system launched it, which a GUI launch keeps short.
_Avoid_: process env, parent env

**Agent environment**:
The variables a process Verdikt starts receives: the shell environment over the launch environment, with the caller's own on top.
_Avoid_: child env, spawn env

**Early environment**:
The launch environment and the known folders, which a few of the host's own reads use while the first read attempt is under way. No agent, terminal or command that writes ever receives it.
_Avoid_: cached environment, partial environment

**Login shell**:
The shell a terminal or an Open in command runs in: the `SHELL` of the agent environment, or, when it has none, the last-resort shell of the host platform, `/bin/zsh` on macOS and `/bin/sh` on Linux, which has no zsh by default (ADR-0152).
_Avoid_: default shell, user shell

**Terminal environment**:
The `PATH`, the home folder and the shell a terminal of the user has: those of the shell environment, or of the launch environment when it was not read, without the known folders the agent environment adds.
_Avoid_: real PATH, user PATH

**Read attempt**:
One read of the login shell's variables, kept with its reason when it fails.
_Avoid_: probe, try, fetch

**Missing command**:
A command name for which no executable regular file sits in any absolute folder of the agent environment's `PATH`.
_Avoid_: absent binary, unknown command
