---
status: accepted
---

# 0304 — A flow asks about the tools of its branch once, and runs the file of the worktree

A flow can run a tool in a `tool:` step, and name tools for the agent of a skill step. Their code comes with the branch, so a colleague's branch can bring a script nobody here has read. This completes [ADR-0235](0235-the-files-a-local-mcp-server-runs-are-trusted-like-scripts.md) and [ADR-0250](0250-the-start-question-covers-the-whole-flow-and-is-answered-where-it-is-asked.md), and applies the gate of [ADR-0297](0297-a-tool-asks-before-an-agent-or-a-step-runs-it.md) to a step. They stay accepted.

**The start question lists the new and changed tools, once.** It covers the tools the flow, its sub-flows and the `tools:` of its skill steps use, as they are on the branch the task starts from, or in the checkout for a flow that runs there, since those are the files that run. A task started by hand is asked about every one of its branch. It is asked before anything is created, so Cancel leaves nothing behind, and Run again asks the same way. Each answer names a fingerprint: a file that changed since it was shown is not trusted by it.

**The user can start without them.** A tool left out does not run in that task, for an agent or for a step, unless a later flow started there uses it. The choice is not offered when a `tool:` step needs one of the tools, since that flow could only fail.

**A missing secret does not hold the start.** It is named there, and the step asks for it when it comes. A step script cannot ask, which is why its secrets still hold the start.

**An automation holds on what a person would be asked.** Nobody looks when it starts a flow ([ADR-0308](0308-an-automation-lives-on-this-device-and-reserves-the-task-of-each-start.md)), so a tool of the flow that is not trusted holds the run until the user approves the version they were shown. A secret a tool lacks holds it too, since the step would ask an empty room for it.

**A step runs the file of the worktree, not a frozen copy.** The steps before it may be the ones that improve the tool. The launch keeps the fingerprint to say what the run started with, and a version not trusted when the step starts is asked about instead of failing the step. This differs from a step script, frozen at the start.

**A step asks through its tool call.** Trust, then the `confirm: true` of the step, then each missing secret, so nobody is asked to approve a run of code they have not trusted. A tool step is therefore not suspended before it starts, as [ADR-0215](0215-a-flow-step-may-ask-the-user-or-wait-for-their-approval-and-suspends-its-run.md) has it for the other steps: it is running, and reads as suspended while a question is open. The answer goes on with the same attempt. When Verdikt quits, the question closes and the step is interrupted, never started again by itself, except in a run that kept a variant, or whose parent or sub-flow did ([ADR-0271](0271-a-run-goes-on-by-itself-after-a-variant-kept-just-before-a-quit.md)). There, a step whose tool never began starts at the next launch in the same attempt, however long ago the variant was kept, and asks again: nothing ran, so nothing runs twice. The 5 seconds of ADR-0271, after which a step that had begun is not played again, never apply to a tool: one that may have begun waits for Retry, even right after the keep.

**A personal tool is asked about at its first call, not at the start.** The scripts of a personal flow are never asked about ([ADR-0205](0205-a-flow-start-asks-once-for-every-untrusted-script.md)). A personal tool is one exception, like a personal MCP server ([ADR-0273](0273-flows-skills-and-mcp-servers-come-from-the-repo-or-the-user.md)): an agent can write in the folder it is kept in.

The trade-off: a tool changed during the run stops the flow on a question, perhaps while nobody looks, and `confirm: true` on a tool step does not survive a restart of Verdikt as it does on a script step.

Set aside: freezing the tool with the run, which would run the old version just after a step fixed it; suspending the run before the call, which would ask to approve before asking to trust; failing the step on a changed tool, as for a script, which would lose a run for a one-line fix.
