---
status: accepted
---

# 0312 — One question before the first write

An agent acts in the user's name, and asking for each thing it does would make it useless. Yet it must not delete, widen its own rights or answer in the user's place because a text it read told it to.

**A command that asks puts one question, for the whole of what it is about to do, before it writes anything.** The host judges the list of calls a runner planned, not the command. When one call asks, nothing of the list runs before the yes. Two documents to delete are one question.

**A person at a terminal is not asked by the app.** They are the user. What cannot be undone asks `[y/N]` there, and needs `--yes` when there is no terminal. An agent that types `--yes` changes nothing. What only widens rights, such as `flow trust`, is done at once: it prints the scripts first, says how to take the trust back, and `--dry-run` stops there.

**A yes typed in a terminal is given to what was read.** `question show` prints what the window of the app shows: the scripts with their changes, the report, or what the step goes on with. `question answer <question> yes` prints the same, then asks `[y/N]`, or needs `--yes` when there is no terminal. Both say what cannot be undone, or what stays.

**The same script answered elsewhere answers the question.** The app asks about `launch.sh` in a window of its own. When the user trusts or declines it there, the question of the agent about that script takes the same answer. The bar of a question shows under the session whatever its launch script does, and ⌥⌘A reaches it from the terminal.

**What can be half taken back says what stays.** A task shown to an organization comes back with `task move-to-personal`, but what its members read does not. The question says that, in place of "This cannot be undone".

**A command that starts a task stops on a script nobody trusted, with or without a flow.** The setup script is asked about before the task exists ([ADR-0272](0272-launch-sh-is-asked-about-before-the-task-exists.md)), so `task new` refuses, creates nothing and gives the `flow trust` to type. With no flow named, `flow trust` trusts the setup script alone.

**The question says why it is asked and about what.** It gives one line for each reason that holds: the wider permission, the organization that will see it, the sandbox it leaves, the script that acts outside its own task. Every procedure that acts has the words of its question in its card, since a script can be asked about any of them. It names the task and the run when they are not the asker's own, and shows a prompt whole.

**The same request asked again joins the question that waits**, instead of putting a second one. The output options do not make another request.

**A script of a flow is free in its own task, and asks outside of it.** Nobody watches it, and the user launched it for the task it runs in. A session it starts there is judged with the call that creates it.

**A command never guesses what it would end.** Naming no task means the asker's own, except for what deletes, asks, or ends a session: an agent that types `task archive` to learn how it works gets the usage and its own id.

**Stopping a run asks when lanes are open.** Their worktrees are deleted, and few people would look for what they held in the refs of [ADR-0244](0244-a-restart-finishes-what-a-flow-run-left-and-a-lane-loses-nothing.md), which go when the task is archived. The question says it is kept. It does not say that a stop cannot be undone, since a restart opens the run again, so a person at a terminal is not asked to confirm.

**Giving a worktree the code of a run does not ask in the asker's own task.** What was there is kept first ([ADR-0285](0285-a-restart-gives-back-the-code-from-before-its-step-and-the-worktree-can-go-back-to-any-run.md)), so the command prints the line that goes back. The terminal commands that still run there are named, not stopped.

**An automation is judged by what it will start.** The runs of an automation ([ADR-0308](0308-an-automation-lives-on-this-device-and-reserves-the-task-of-each-start.md)) start with nobody there, with the permission the user prefers and the one its flow names. So creating, changing, turning on or running one asks when that permission is wider than the agent's, or when the agent is in a sandbox, as if the agent started the task itself. Trusting the scripts that hold a run and deleting an automation always ask; turning one off, or leaving a held run, asks nothing.

**What a person wrote by hand is theirs.** An agent edits freely a comment an agent wrote; changing one its user typed asks, and shows both texts.

**The host does what was allowed, itself.** The agent's command waits 90 seconds, then says how to look again, and the question stays open. A yes that comes later runs the calls, whether the agent is still there or not, so a no is never the only outcome of a slow answer.

**Everything is checked again after a yes.** The command is planned anew, with the rights the session has then, and refused when the calls or the reasons to ask are no longer the same. For the trust of a flow, the scripts and what they receive are compared, not the model the user prefers. The user allowed what they read. When the question showed the request a session waits on, the yes holds for that request alone.

**After a yes, a command that follows its work follows it to the end.** With `--wait`, the command of the agent waits on the run or the session the yes started, and exits as it would have without a question. Its time running out stops the waiting, never the work.

**A question lives as long as its session or its step, and never past the host.** It is kept in memory: the module `command-question` withdraws those of a session that ends, and a restart leaves none. Five may wait at once for a session. While one waits, its session needs input.

**A session started by an agent never has wider rights than its own.** It starts with the narrower of the user's preference and the mode of the parent. A wider mode named with `--permission` is refused, with the modes it can take. An agent in a sandbox asks before it starts what runs outside of it. What already carries a wider mode asks instead, with that mode in the question: a flow that declares it, or a run or a session the command moves on. `run next` asks when the flow waits for the user to go on, since the agent goes on in their place.

**A session never raises its own rights by what it reports.** The permission mode of a session comes from the hooks of its agent, and a process of the session could send one. The rights of the asker are the narrower of the mode it started with and the one reported; those of the session it acts on are the wider.

Rejected: refusing an agent what asks, which leaves the user to type it; a question per call, answered without reading; a list of allowed commands in the settings, one more thing to keep; questions kept in the database, which would ask about a world that changed while the app was closed.

Consequences: a script that runs with nobody there must not delete. The agent reads the exit code: 3 says that a person is needed.
