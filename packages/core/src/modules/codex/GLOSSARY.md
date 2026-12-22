# Codex

Capability: runs Codex once without a terminal user.

`CodexService.prepare()` finds `codex` on the agent environment's PATH through `ShellEnvironmentService.locate`, which waits for the login shell's PATH before it calls a command missing and which the flow's start check reaches through `ShellEnvironmentService.missing`, each time a Codex session starts, throwing `CodexMissingException` when there is none, and writes the **Schema file** of the session. A Codex session runs `codex exec` once in its step's terminal; once the process ends, `CodexService.closingMessage()` reads the session's **Closing message** (see [Session](../session/GLOSSARY.md)) from the file `codex exec` wrote it to, then removes both files, and `CodexService.discard()` removes them without reading; a removal that fails is logged, never thrown, so the reply still ends and the error of a start that failed is the one kept. They sit in `codex-sessions/` beside `app.db`, emptied each time the host starts of what a quit or a crash left (ADR-0227).

## Language

**Schema file**:
The JSON Schema a Codex session's **Closing message** must follow.
_Avoid_: output schema file, contract
