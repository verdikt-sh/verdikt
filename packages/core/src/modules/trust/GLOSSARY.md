# Trust

Which scripts of which repos the user has said Verdikt may run. `TrustService` answers, for the exact bytes of a script read in a task's worktree, or at the commit it starts from (ADR-0272), either a trusted workspace or the question to ask the user, and it is the only code that can make a trusted workspace. `launch.sh` and `teardown.sh` have one trust each, whether a task or a flow runs them (ADR-0272). `TrustService.frozenVerdict` gives the one verdict the script and flow modules share on the bytes of a frozen script: open, changed when they no longer match its fingerprint, or untrusted with the question, a personal flow's script counting as approved at launch. Each approved version is one row of a table only the host has (ADR-0025).

`TrustService.statesOf` tells at once, for many scripts of a root, which are trusted, new or changed, without reading what was approved; the tool module keeps a tool under `tool:<name>` (ADR-0287), and the flow module a flow trusted with its tools under `flow:<level>/<name>`, followed by `/tool:<name>` for a tool of its branch (ADR-0306).

## Language

**Trusted script**:
One version of a script the user approved under the root of its repo, kept with its exact content, so the same bytes never ask again.
_Avoid_: whitelist entry, allowed script, approval

**Approved text**:
What an approval covers: the bytes of the script, after a line that names the flow secrets its step gives it, when it gives any (ADR-0317).
_Avoid_: payload, signature

**Fingerprint**:
The SHA-256 of an approved text, which tells two versions of a script apart, and the same script given other secrets.
_Avoid_: hash, checksum, digest

**Trusted workspace**:
The proof, made only by the trust service, that the script about to run in a worktree is a version the user approved.
_Avoid_: token, permit, grant

**Trust question**:
What the user is asked before a script runs: the first script of a repo, a new script of a known repo, or a script that changed since they trusted it.
_Avoid_: prompt, confirmation, warning

**Diff**:
What a changed script added and removed since the version the user last trusted, shown with its trust question.
_Avoid_: patch, delta, changes

**Revoke**:
To withdraw the user's approval of every trusted script under a root, so the next run of any of them asks as the first time.
_Avoid_: untrust, reset, forget
