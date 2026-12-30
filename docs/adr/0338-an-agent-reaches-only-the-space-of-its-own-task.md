---
status: accepted
---

# 0338 — An agent reaches only the space of its own task

Each task belongs to one space, Personal or one organisation ([ADR-0183](0183-each-task-belongs-to-one-organisation.md)), and each space has its own agent account ([ADR-0298](0298-each-space-has-its-own-agent-account-and-conversations-stay-with-the-account.md)). Two organisations may work in the same repository. The `verdikt` command let a session or a step read everything, every task of every organisation included, because a read never asked the person ([ADR-0311](0311-a-command-reaches-the-host-through-the-door-of-who-runs-it.md)). An agent working for one client could print the tasks, the runs and the costs of another.

**A session or a step stays in the space of its own task.** The host computes that space once per command, from the task the door gives, as the task list does: the organisation when it is still attached, Personal otherwise. Every call goes through one **Space boundary**, the reads of a runner and the calls the host makes alike, so no runner has to remember it. Lists keep only what belongs to that space: an item that names an organisation, or a task whose space the host knows. A call that names a task, a session, a run or an organisation of another space is refused with `COMMAND.OTHER_SPACE`, and so is a read whose whole answer belongs to another space; for the secrets, so is the space the window shows when it is not the agent's own. When the task of the session is gone, every call is refused with `COMMAND.UNKNOWN_SPACE` rather than taken for Personal. The board and the tasks of the team are read in the agent's own space, whichever the window shows; the rest of the team only when the window shows that space. An item of a task the host does not know, such as a colleague's on the board, is kept: the host cannot place it, and the server already decided the member may see it.

**An item the boundary cannot place is left out.** A list item that names neither an organisation nor a task, and sits inside nothing that does, is dropped, unless its procedure is declared in one table with why: it belongs to no space (repositories, settings, the lines of a text), or its input names the space and is checked on entry, or it is a known gap the boundary cannot check yet (a procedure that names an automation by its id). A test fails when a procedure of the contract answers such a list without being declared, so a new procedure is placed when it is written, not forgotten.

**The person decides where an agent opens new work.** A call whose card asks for a new audience, such as a task created in another organisation, is not refused: the person is asked, as before. An agent never moves work to Personal by itself, since that move is not asked.

**A person reaches every space.** They own all of them, so the terminal shows what the app shows across spaces, each task naming its organisation. Filtering the terminal by the organisation the window shows was rejected: a script would print other things depending on what the window happens to show, and a task named by its id would be unknown until the person switched.

**The cost report of Personal is Personal alone.** It used to add up every organisation still attached. It now holds only what belongs to no organisation still attached, like every other view of Personal. The page of a task still reads that task's costs wherever they fall.

**What stays possible.** An agent can still see a name it is given, or a piece of a stream that names only a session, and it can still read what belongs to no space, such as the repositories, its settings, the agents installed. A program that runs as the user is not stopped by this ([ADR-0311](0311-a-command-reaches-the-host-through-the-door-of-who-runs-it.md)).

Rejected: patching each runner, which a new runner would forget; a check in each procedure of the host, which the window, the person's one view of every space, would have to get around.
