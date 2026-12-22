---
status: accepted
---

# 0229 — A workflow step's Retry and Restart resume its workflow

A `workflow:` step runs a Claude Code workflow in a session of its own: a script of agents that can run for a long time, phase after phase. Each step starts a new session with a fresh conversation unless its step session says otherwise ([ADR-0175](0175-each-flow-step-starts-a-new-session-with-a-fresh-conversation.md), [ADR-0210](0210-a-flow-step-starts-a-new-session-reuses-the-one-before-or-forks-it.md)), and Retry and Restart play a step again from the frozen snapshot ([ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md)). Played again that way, a workflow that failed in its last phase would run every phase again, and every agent that already finished would do its work twice.

**Retry and Restart of a workflow step resume the workflow the step started.** The Workflow tool resumes a run of the conversation that started it, given that run's id: the agents that finished keep their results, and the run goes on from where it stopped. So the new session of a retried or restarted workflow step reuses the conversation of the earlier session, with `--resume`, and its instruction asks for the Workflow call with `resumeFromRunId`, the id of the workflow run the step kept. Retry resumes the run of the step run it plays again; Restart resumes the run of the last step run of that step that kept one, a step run of a foreach item aside. This is an exception to ADR-0175 for these two plays only; a first play of a workflow step still starts a fresh conversation.

**The rest of ADR-0216 holds.** Retry plays the same step run at the same round, under the same `VERDIKT_STEP_RUN_ID`, and Restart plays a new round of it; the snapshot is not frozen again, so the workflow resumed is the one frozen with the run, and its read-only copy is placed again for the new step run, after the same trust check as a first play.

**A resume that cannot happen starts the workflow afresh.** When the earlier conversation cannot be put back, or its session is gone, the step's session starts on a new conversation, with no `resumeFromRunId`. When the Workflow tool answers that there is nothing to resume, the instruction tells Claude to call it once more with the same script and arguments, without `resumeFromRunId`. A step run that kept no workflow run resumes nothing.

**Run again does not resume.** A run again is a new flow run whose kept steps are copied from the earlier one ([ADR-0223](0223-a-run-again-is-a-new-flow-run-whose-kept-steps-are-copied-from-the-earlier-run.md)); a kept step run keeps neither its session nor its workflow run, so a workflow step played in it starts its workflow afresh.

Set aside: resuming a workflow on Codex, which runs no workflow; choosing, at Retry, between resuming and starting afresh.
