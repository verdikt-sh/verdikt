---
status: accepted
---

# 0250 — The start question covers the whole flow and is answered where it is asked

The start question named what a flow lacked and stopped there. A missing secret sent the user to Settings, and the launch was lost. A [suggest script](0207-flow-inputs-and-step-outputs-are-typed-and-a-required-output-holds-its-step.md) had a trust question of its own, in the form, before the one of the steps. A [step test](0221-a-step-test-runs-one-script-step-alone-in-a-throwaway-worktree.md) ran first and showed an unapproved script as a failure.

**One approval covers the flow.** The start question also asks about the suggest scripts of the flow's inputs. Until it is answered the form says that values are suggested once the scripts are approved, and asks nothing. A suggest script that cannot be read is left out: a launch never depended on it.

**A missing secret is typed in the question.** It is kept on the device for every flow, as Settings › Secrets does, then the launch goes on. A secret the shelf cannot give back still goes through Settings, since replacing the shelf is a decision of its own. This replaces the sentence of [ADR-0209](0209-flow-secrets-stay-on-the-device-and-are-masked-wherever-a-script-text-leaves.md) that has the launch dialog tell where to add a missing secret and the flow not start; the rest of it holds.

**A step test asks before it runs.** `flow.prepareStepTest` gives the input a test would take and the same check as a launch, limited to the script of the step; `flow.trustStepTest` approves it. The approval is the one of the flow's runs, since trust is given to the bytes of a script and not to who plays it. Both procedures sit in the flow contract, next to `flow.prepare` and `flow.trust`, since they are the start question of a flow: this adds to the paragraph of ADR-0221 that puts the API of a test in the script contract, where running and reading a test stay.

**The action asked for goes on by itself** once the question is answered: a launch, Run again, a step of a run or a step test.

Set aside: asking about every script of the flow at the test of one step, which has the user read scripts that will not run; keeping a typed secret for this flow only, which would ask for it again at the next flow that names it.
