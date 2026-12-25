---
status: accepted
---

# 0267 — launch.sh is asked about before the task exists

The trust question for `.verdikt/launch.sh` came once the task and its worktree existed, after the start question of the flow ([ADR-0205](0205-a-flow-start-asks-once-for-every-untrusted-script.md)). A user who refused was left with a task, and a flow that began with a script step showed a run that never started, since only the page of a session asked.

**The start question covers `launch.sh`.** It is listed first, above the scripts of the flow, and a task without a flow gets the same question for that script alone. Nothing is created before the answer: Cancel leaves no task, no worktree and no branch. The host refuses to start a flow while `launch.sh` is not trusted, as it does for the other scripts. There is no way to start without `launch.sh`: a worktree that was not prepared fails later, for a reason that is harder to read.

**The script is read at the commit the worktree starts from**: the start branch ([ADR-0265](0265-a-task-starts-from-the-branch-the-user-chose-for-its-repo.md)), else the base ref, else the commit the checkout is on. When a script of the question changed before the answer, the answer approves nothing for it and the question comes back with the new content. A task that exists has its worktree already, so its question stays where it was, and a `task: false` flow, which runs in the checkout, never runs `launch.sh`.

**The worktree has the last word.** `launch.sh` is still read there, and only bytes the user approved run ([ADR-0044](0044-trust-keeps-the-approved-bytes-and-the-shebang-picks-the-interpreter.md)). They can differ from the commit when a Git filter rewrites files at checkout, or when the branch moved in between. The page of the step or of the session then asks, whichever shows, so no step waits without saying why. A `launch.sh` that is not a regular UTF-8 file of at most 256 KiB at the commit is left out of the start question for the same reason. When Git cannot read the commit at all, the launch is refused, since nobody could tell whether there was something to ask. A repository without a commit has no script to read, so nothing is asked and its worktree says why it cannot start.

**A script step waits in a task that exists too.** Such a step used to run as soon as the worktree was there, so it ran unprepared while `launch.sh` waited for an answer or after a refusal. It now waits for the answer and for the script to pass, as in a new task. A `launch.sh` that ran without a question since the step came does not hold it, even when it failed: the user has seen that failure in the task and started the flow all the same.

**A file has one trust, whoever runs it.** A flow whose step runs `./.verdikt/launch.sh` or `./.verdikt/teardown.sh` shares the trust of the task's own script. A version trusted under the path before this decision still counts.

**Settings shows all the user trusts under a repo**: `launch.sh` and `teardown.sh`, then the path of each flow script and the file and name of each MCP server. Revoke already withdrew them all, but the list showed only the first two.

This amends the sentence of ADR-0044 that reads the script in the task's worktree only, and adds `launch.sh` to the start question of ADR-0205 and [ADR-0250](0250-the-start-question-covers-the-whole-flow-and-is-answered-where-it-is-asked.md), and has the first session on a member task wait for that question before its page opens, where [ADR-0256](0256-a-session-on-a-member-task-picks-it-up-as-it-launches.md) opens it at once. All four stay accepted for the rest.

Set aside: a separate window for `launch.sh`, which asks twice for one launch; reading the checkout's file, which may hold work the worktree will not have; and having the host refuse a task without a flow, since its session page asks if the script turns out to be another one.
