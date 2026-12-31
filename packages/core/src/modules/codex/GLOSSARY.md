# Codex

Capability: holds a session with Codex, and runs it once without a terminal user.

`CodexService.agent()` gives Codex to the rest of Verdikt as an [agent provider](../agent-provider/GLOSSARY.md) (ADR-0335): `CodexInstallationService` finds the program, its version, its models and what it asks before a start, `CodexLaunchService` writes its command line, with what `CodexSandboxDomainService` says it may write, and what `CodexShellEnvironmentDomainService` gives back to its shells when the user's settings narrow their environment (ADR-0344), `CodexReportService` reads its hooks, `CodexConversationService` its conversation files, and `CodexPrintService` answers a [Print](../agent-provider/GLOSSARY.md) in the empty folder `codex-print/` beside `app.db` (ADR-0327). Finding it looks for `codex` on the agent environment's PATH through `ShellEnvironmentService.locate`, which waits for the login shell's PATH before it calls a command missing, and which the flow's start check reaches through `AgentProviderService.missing`, and runs `codex --version` only for a file whose stamp changed. Each unattended run looks for it again, throws `CodexMissingException` when there is none, and writes the **Schema file** of the session. The run is one `codex exec` in its step's terminal; once the process ends, `closingMessage()` reads the session's **Closing message** (see [Session](../session/GLOSSARY.md)) from the file `codex exec` wrote it to, then removes both files, and `discard()` removes them without reading; a removal that fails is logged, never thrown, so the reply still ends and the error of a start that failed is the one kept. They sit in `codex-sessions/` beside `app.db`, emptied each time the host starts of what a quit or a crash left (ADR-0227). A run that goes on from a conversation is given its sandbox again, since Codex forgets it, and its MCP servers are options that name the variable of their token (ADR-0329).

A session or a run carries the hooks of Verdikt on its command line with their **Hook trust**. `CodexCliPort` asks Codex for it, and for its models, in `codex-home/`, an empty folder beside `app.db`; only the sign-in and, as a session starts, the user's own settings are read in the user's home, where Codex may leave the files it makes itself in every session; Verdikt never changes a setting there. A session on an added account has the home of that account instead (see [Codex account](../codex-account/GLOSSARY.md)). A start waits three seconds at most for each of these answers, then goes without: a run then tells no conversation, and a session has no hooks and is **Silent** (see [Session](../session/GLOSSARY.md)). `CodexInstallationService.skillsIn` answers the skills of a folder, which `codex app-server` lists in the user's own home without a turn and without git reaching the network, and `CodexReportService` reads the `$name` of a typed prompt (ADR-0330).

## Language

**Hook trust**:
The proof Codex asks for before it runs a hook, good here for one **Start** (see [Session](../session/GLOSSARY.md)) alone (ADR-0327).
_Avoid_: hook approval, bypass

**Speed mark**:
The line that says, in the instructions of a Codex session, the speed Verdikt started its first turn with, and when, for the versions of Codex that write it nowhere (ADR-0302).
_Avoid_: tier line, price mark

**Schema file**:
The JSON Schema a Codex session's **Closing message** must follow.
_Avoid_: output schema file, contract
