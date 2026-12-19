---
status: accepted
---

# 0221 — A step test runs one script step alone, in a throwaway worktree

Before this, the only way to see what a script step of a flow does was to launch the whole flow in a task and wait for the run to reach it. A flow being written or changed ([ADR-0218](0218-a-local-copy-of-a-flow-sits-beside-its-base-and-is-changed-in-a-checkout-task.md), [ADR-0219](0219-a-new-flow-is-written-by-claude-in-a-checkout-task-or-opened-empty-in-the-editor.md)) needs a faster loop: run one step, read its log and its step outputs, fix, run again.

**Only a script step is tested.** A skill step needs a session, and a session belongs to a task; an ask or a choose step waits on a person. Those keep no Test button for now.

**The inputs come from the last launch, or from the declared example.** `FlowService.stepTestOf` plans a step test: the flow inputs the last flow run of that flow was launched with, or, when it never ran, each declared input's default, else its first option, else empty. A secret input is never prefilled nor shown back. The user may change every value before Run; the text the flow was launched with is the one of the last launch, or empty, and is not changed. Earlier step outputs are not given: a step tested alone has no steps before it.

**A project flow is tested in a throwaway worktree.** The script module adds a detached worktree at the commit of the repo's HEAD, writes the tested version of the script into it (the working-tree version, so a local copy is tested as it is being changed), runs it there and removes the worktree once it ends. Nothing a test does reaches a task's worktree or the main checkout. A personal flow, which has no repo, runs in a scratch folder of its own.

**It runs as a step script run would.** The script must be trusted and still be the one read when the test was asked; it gets the step's secrets, a command channel for its step outputs and the step's time limit, and its process is owned by a `flow-step-test` owner so the process records and the load group tell it apart. What it sent through the command channel is shown with its secrets masked.

**Only the last test of a step is kept, in memory.** A new test of the same step reaps the one before. Nothing is written to the database: a step test is a check while writing, not a run of the flow, and it leaves no history.

**The API lives in the script contract.** `script.testStep` starts a test, `script.stepTest` reads the last one, and `script.watchStepTest` follows it.

Set aside: testing a skill, ask or choose step; testing a removed step; keeping a history of step tests.
