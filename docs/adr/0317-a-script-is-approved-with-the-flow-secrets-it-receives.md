---
status: accepted
---

# 0317 — A script is approved with the flow secrets it receives

The approval of a script covered its bytes alone. A step says under `secrets:` which flow secrets its script receives, and that list is in the flow, not in the script. So an agent could add a secret to a step whose script the user had approved long ago, rewrite a file that script calls, start the flow from its own branch, and read the token from a file. No question was asked, though [ADR-0209](0209-flow-secrets-stay-on-the-device-and-are-masked-wherever-a-script-text-leaves.md) says an agent session never receives a secret.

**What the user approves is the script and the names of the secrets it receives.** `TrustService.approvalFingerprintOf` takes both. When a step names secrets, the approved text starts with a line that lists them, then the bytes of the script. Adding a secret, or changing one, asks again, and the diff of the question shows the line that changed. The order of the names does not matter.

**A script with no secret keeps its approval.** Its approved text is its bytes, as before, so nobody is asked again about it. A step that names secrets asks once more after the update.

**The question says it before the run.** The names are read with the script, in the start of a flow, in the test of a step, in `verdikt flow trust` and wherever the start question of [ADR-0250](0250-the-start-question-covers-the-whole-flow-and-is-answered-where-it-is-asked.md) is shown.

Rejected: approving every file a script calls, which nothing can list; asking at each run that receives a secret, which would be answered without reading; a separate approval for the secrets, a second question about the same script.

Consequences: a script the user approves with a secret can still be led to leak it by the files it calls. The question says which secret it receives, so the user knows what the approval gives. This amends ADR-0209.
