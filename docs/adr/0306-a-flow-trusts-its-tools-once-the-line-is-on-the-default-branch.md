---
status: accepted
---

# 0306 — A flow trusts its tools once the line is on the default branch

A flow that improves tools, or writes some, stops at every change: each version is new, so each is asked about ([ADR-0297](0297-a-tool-asks-before-an-agent-or-a-step-runs-it.md), [ADR-0304](0304-a-flow-asks-about-the-tools-of-its-branch-once-and-runs-the-file-of-the-worktree.md)). `trust-tools: true`, at the top of the flow file, lets its new and changed tools run without that question. This completes [ADR-0250](0250-the-start-question-covers-the-whole-flow-and-is-answered-where-it-is-asked.md) and ADR-0304, which stay accepted.

**The line counts by itself only on the default branch.** An agent can write it in its worktree, and a colleague on a branch. So the file launched must have the line, and so must the file of the same name at the commit of the default branch of the remote, `origin/HEAD`, as last fetched, read again at each launch. Verdikt asks whenever that is not certain: no remote, no such file there, a file it cannot read or that has a problem, a local copy, a task's worktree or another branch whose line is not there yet, and a personal flow, which has no default branch.

**The question is asked once per version of the flow file.** The yes is kept for the exact text of the file, under the name of the flow and never under the name of a tool. Out of the flow, its tools are therefore still new.

**The tools of a branch that differ from the default branch are asked about too**, once per version, even when the line counts, and even when no step names them, since an agent of the flow may run them. Otherwise a line reviewed once would run the code of any branch. A tool whose header does not read is asked about like the others, and asks to confirm each time an agent runs it: what its `confirm:` said cannot be known. When git cannot read the commit the run starts from, the flow trusts nothing: the files of the local checkout never stand in for that commit, and each tool asks as usual.

**The answer is frozen in the run when it starts.** A line added during the run changes nothing for it. A run started before this decision trusts nothing.

**The trust holds for what was checked.** The start reads the tools at one commit, and the worktree can get others: it is cut later from the name of a branch, a failed one is made again after a fetch, and running a flow again puts earlier files back. So the run also keeps the versions seen at launch, those of the default branch included, and Verdikt compares the tools of the worktree with them before the first step: once the worktree is cut and before anything can run in it, or once the earlier files are back. A tool with another version asks as usual for the whole run, unless this flow already had a yes for that version. Until the tools are compared, or if they cannot be read, every tool asks. What the run writes after that is covered. When Verdikt itself brings into the worktree files that this run did not write, the tools are compared again before the run goes on: a kept step restarted, a kept variant merged, a worktree made again from the base or from the remote branch.

**A revoked yes stops counting at once.** The run keeps which answers its trust rests on, and reads them again before each call: once one is revoked in Settings, its tools ask as usual, and a new yes to the same versions brings the trust back. A run whose line is on the default branch, with no tool that differs, rests on no yes and has nothing to revoke. A tool already running goes on.

**The trust covers one question of the tool gate, the trust in the version.** The `confirm:` of a tool still asks when an agent calls the tool, and the run keeps the `confirm:` each tool had when it started: the stricter of the two wins, so an agent cannot remove the line and publish. A step of a flow does not ask for the `confirm:` of its tool: it asks only when the step says `confirm: true`, since the flow file already says what the step runs. A missing key still asks. The `run:` scripts, `launch.sh` and MCP servers ask as before, and a flow called by this one follows its own line.

**An automation waits for that yes.** It starts a flow with nobody looking, so a run whose flow has a line not approved yet is held, and shows the flow file. Approving it is the same yes as at a start by hand.

**A personal tool still asks.** It is never on a default branch, and an agent can write in the folder it is kept in.

The trade-offs. A task whose branch is behind the default branch may be asked about tools that were there before. An agent with a terminal can move the remote refs of the local clone, or run a script without Verdikt: the question protects from the code of a colleague run unseen, not from an agent with full access. Tools an agent merges or writes during the run do not ask, which is what the line is for, and neither do those `launch.sh` writes, which the user approved. Files the person brings in themselves, with a `git switch` in the checkout when the flow has `task: false` or a merge by hand before Retry, count as the run's and do not ask either. A yes counts for the 20 latest versions of a file: a run whose yes is older than that asks again.

Set aside: trusting the line when the user wrote it, since nothing tells it from an agent's; reading the local default branch, which an agent can commit to; asking the remote at each launch, which would make every start wait on the network; approving each tool the flow runs, which would trust it everywhere.
