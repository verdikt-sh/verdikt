---
status: accepted
---

# 0243 — A workflow step reads only the summaries of its session, and waits for a late one

[ADR-0229](0229-a-workflow-step-resumes-its-workflow-on-retry-and-restart.md) has the Retry of a workflow step go on with the conversation of the session before it. The files Claude Code writes about a workflow run live beside that conversation, so the retried step found there the summary of the session before it, and ended as that session had. The step also read the summary once, when the agent said its workflow was over: a summary not written yet failed a step whose workflow had succeeded. And the read-only copy of the workflow stayed on the disk for ever.

**A step reads only the summaries written since its session first started.** An older summary belongs to an earlier session and counts as missing, even under the same run id. The limit is the first start of the session and not its creation: the claude before it is turned off in between and may write a last summary as it goes, and a session does not start while another claude of its conversation still runs. The summary read is the one of the workflow run the session was heard to start; when none was heard, it is the one written last for the step's copy. A session that first started before Verdikt kept that moment counts from its creation.

**A step run keeps its workflow run with the session that started it.** Only the two together can be resumed, since a run is known to one conversation alone. They outlive a Retry, even one whose session could not open or ended before it called the Workflow tool, until a session of the step starts another run. A Restart hands them to the new step run, so a session that ends early there loses nothing either. When that conversation is gone, each Retry starts afresh.

**Two claudes never share a conversation.** A Retry that cannot open its session turns off the session the step had, which nothing else names any more, and a step that goes on with a conversation first turns off the session it takes it from. Otherwise the new session would be refused for as long as the earlier claude runs, on a step that says running. This holds for a skill step with `session: reuse` as well.

**A Restart resumes the last play of the step, or nothing.** ADR-0229 had it resume the last step run of that step that kept a workflow run. In a loop, that could be the run of an older round, whose results answer another question. When the last play kept no run, the Restart starts the workflow afresh.

**A summary that is late is waited for.** When the agent says the workflow is over and its summary is missing, cannot be read or still says running, the step stays running and the summary is read again every second, for ten seconds. Then the step fails with what was wrong with the summary. Each reading goes through the queue of the run and none holds it, so a Stop applies at once; a new prompt or a new reply ends the wait. A session that ends during the wait has its summary read one last time before the step fails. A summary that says how the workflow stopped is not waited for.

**The copy of a workflow lives as long as the session that runs it.** Each start of a session places it, and nothing places it before, so a session that never starts leaves none. It is removed when that session ends, unless another session of the step opened it since. The copies a crash left are discarded when the app starts, when no session runs. The run view needs no copy: it reads the journal of the run.

Set aside: watching the folder of the summaries, for a wait this short; resuming, on a Restart, the items of a foreach list, which ADR-0229 leaves out.
