---
status: accepted
---

# 0300 — The server keeps costs as slots, always, and forgets them on request

An owner or an admin wants the costs of the whole organisation, and a member wants theirs from all their devices. Each device counts the costs of its own member and nothing else, so it sends them to the server and pulls the others back. This record says in what shape, who sees them, and how they go away.

**Costs go up as slots of fifteen minutes, never as replies.** A device sends the sums its own reports read, so both sides show the same total and a day of work is a few rows. A slot is sent again when it grows, and the server replaces it with the last one sent: sending twice is harmless. Beside the slots goes one row per session, with its title and what could not be counted, so a missing cost is said on every device and never read as zero. The server takes the member and the organisation from the session, never from the message, and a slot id is that of one member, so two members cannot write over each other. It drops the name of a personal flow and of its step, even when a device sends them.

**They share the sequence of the sync, not its mutations.** Every row gets a number of the organisation's one sequence ([ADR-0039](0039-the-server-numbers-synced-changes-per-organisation.md)), so a device learns from the poke it already receives that costs wait, and a pull reads one snapshot up to the number reached then: two members who write at the same time leave no hole behind a cursor. A pull of its own keeps thousands of slots out of the way of tasks and comments.

**A member pulls their own costs, whatever they ask.** The owner and the admins, who have the permission `insights:read`, get those of everyone, with the titles of the sessions: a cost nobody can put a name on explains nothing. The answer says whose costs it holds, `me` or `everyone`. An admin who becomes a member is therefore told so by their next pull, and the device deletes the others' costs instead of taking the new page for the whole organisation. A refusal would have said it too, but as an error of the app.

**A task that goes back to Personal takes its past costs along.** The return is a promise that the organisation forgets the task ([ADR-0286](0286-a-task-goes-back-to-personal-and-its-organisation-is-asked-to-forget-it.md)), so a device asks `costs.forget`. The server deletes the slots and the sessions of that member for these tasks, and leaves one marker per member and task, with a new number. A device applies the markers of a page before its slots: what it holds of the task goes, and what was sent after the marker counts, so a task that goes to the organisation again counts again. The costs of a colleague who had picked the task up are theirs, and stay. The server forgets only when it is asked: whether a return does is decided by the app alone, and it can change with no change here.

**They are always kept.** Costs are no stored kind of [ADR-0194](0194-what-the-server-keeps-and-how-it-deletes.md). A slot is a few hundred bytes, and a report of last year must not lose months because a limit on conversations was reached.

The trade-off: the total of a past month can go down when a task goes back to Personal, and nobody is told. A device that was away and had not heard of the return can still send costs of the task after the marker, and they count until it asks to forget them in turn.

Set aside: sending each reply, many times the rows for a report that sums them; working the costs out on the server from the copies of the conversations ([ADR-0112](0112-conversations-are-copied-to-the-server.md)), which an organisation may not keep; costs as synced rows with their mutations, which would send everyone's costs to every member; letting the deletion of a task delete its costs, which would have the sync write the tables of another module and take away the costs of colleagues.
