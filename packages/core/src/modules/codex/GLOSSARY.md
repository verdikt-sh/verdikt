# Codex

Capability: holds a session with Codex, for a person or for a step of a flow.

`CodexService.agent()` gives Codex to the rest of Verdikt as an [agent provider](../agent-provider/GLOSSARY.md) (ADR-0335): `CodexInstallationService` finds the program, its version, its models and what it asks before a start, `CodexLaunchService` writes its command line, with what `CodexSandboxDomainService` says it may write, and what `CodexShellEnvironmentDomainService` gives back to its shells when the user's settings narrow their environment (ADR-0343), `CodexReportService` reads its hooks, `CodexConversationService` its conversation files, and `CodexPrintService` answers a [Print](../agent-provider/GLOSSARY.md) in the empty folder `codex-print/` beside `app.db` (ADR-0327). Finding it looks for `codex` on the agent environment's PATH through `ShellEnvironmentService.locate`, which waits for the login shell's PATH before it calls a command missing, and which the flow's start check reaches through `AgentProviderService.missing`, and runs `codex --version` only for a file whose stamp changed. A step of a flow is a session like any other: `refusalIn()` keeps it from starting in a folder Codex would ask about first, which it knows from the folders of the user's settings and from the main folder of a worktree, and an instruction Codex reads in a new conversation only is put in the prompt of a step that goes on from one (ADR-0344).

A session carries the hooks of Verdikt on its command line with their **Hook trust**. `CodexCliPort` asks Codex for it, and for its models, in `codex-home/`, an empty folder beside `app.db`; only the sign-in and, as a session starts, the user's own settings are read in the user's home, where Codex may leave the files it makes itself in every session; Verdikt never changes a setting there. A session on an added account has the home of that account instead (see [Codex account](../codex-account/GLOSSARY.md)). A session a person holds waits three seconds at most for each of these answers, then goes without: it is then **Silent** (see [Session](../session/GLOSSARY.md)), or keeps the folders of the user's settings as they are and has no instruction of Verdikt. A step waits twenty, then does not start (ADR-0344). `CodexInstallationService.skillsIn` answers the skills of a folder, which `codex app-server` lists in the user's own home without a turn and without git reaching the network, and `CodexReportService` reads the `$name` of a typed prompt (ADR-0330).

## Language

**Hook trust**:
The proof Codex asks for before it runs a hook, good here for one **Start** (see [Session](../session/GLOSSARY.md)) alone (ADR-0327).
_Avoid_: hook approval, bypass

**Speed mark**:
The line that says, in the instructions of a Codex session, the speed Verdikt started its first turn with, and when, for the versions of Codex that write it nowhere (ADR-0302).
_Avoid_: tier line, price mark
