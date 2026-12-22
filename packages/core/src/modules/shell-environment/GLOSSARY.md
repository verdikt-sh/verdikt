# Shell environment

Capability: gives the environment of the user's login shell.

`ShellEnvironmentService` reads it once in the background when the host starts, and the `process` module builds every agent's environment on top of it (ADR-0008). `ShellEnvironmentService.claudeCodeFolder` names Claude Code's own config folder, the `CLAUDE_CONFIG_DIR` of the agent environment or else `.claude` in the home its reader gives, the one the session, skill and Claude account modules read (ADR-0230).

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

**Login shell**:
The shell a terminal or an Open in command runs in: the `SHELL` of the agent environment, or, when it has none, the last-resort shell of the host platform, `/bin/zsh` on macOS and `/bin/sh` on Linux, which has no zsh by default (ADR-0152).
_Avoid_: default shell, user shell

**Read attempt**:
One read of the login shell's variables, kept with its reason when it fails.
_Avoid_: probe, try, fetch
