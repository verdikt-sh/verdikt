---
status: accepted
---

# 0205 — A flow start asks once for every untrusted script

A flow whose script steps ([ADR-0204](0204-a-flow-step-runs-a-script-frozen-at-launch.md)) asked for trust as each one ran would leave a run waiting on a dialog no one may be watching, often minutes after the user left it. The start of a flow therefore asks one start question before it creates a task, a session or a run: every project script of the flow the trust module does not trust yet, new or changed with the diff from the version last approved, and every command of the flow's `requires:` missing from the `PATH` of the agent environment, a missing command leaving only Cancel. `requires:` is one list at the top level of the flow, not one per step, since the start checks the flow as a whole. The core checks again at the start and refuses a script still untrusted or a command still missing, so a client that skipped the question starts nothing; when the run reaches the step, a script no longer trusted ends untrusted without asking. A personal script, written by the user, is never asked about; a personal MCP server that runs a command is (ADR-0268). The trust is the one every script of the same root shares ([ADR-0044](0044-trust-keeps-the-approved-bytes-and-the-shebang-picks-the-interpreter.md)).

Set aside: asking in the middle of a run, which waits on a dialog no one may see; one dialog per script, which asks again and again for a flow of many scripts; a `requires:` per step, which the start would read as one list anyway and which repeats each command its scripts share.
