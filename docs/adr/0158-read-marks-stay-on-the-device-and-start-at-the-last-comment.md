---
status: accepted
---

# 0158 — Read marks stay on the device, and start at the last comment

Once members of an organisation comment on each other's tasks, a comment can arrive while nobody looks, and the task list, the tabs and the reader gave no sign of it: the only way to find a reply was to open every thread. Telling what is unread needs to know what was read, per thread, and that knowledge has to live somewhere: on this device, on the server, or in the synced rows.

**A read mark is one row per thread, on this device only.** `comment_read_mark` holds, for each thread, the id of the last comment read, in the host's database, apart from the synced tables; no outbox carries it and the server never learns it. A comment is unread when another member wrote it after the mark, which the ids alone tell, since they are UUIDv7 and sort by the time they were made, so no clock or timestamp column is compared. A comment written on this device is never unread, and an edit or a deletion changes no id, so it makes nothing unread. Opening a thread moves its mark up to its last comment, never back; marking a comment unread moves it back to just before that comment, and does nothing on a comment of mine.

**The first launch reads everything already there.** The migration that creates the table sets each existing thread's mark to its last comment, so an upgrade does not light up every thread at once with comments the user saw long ago.

**Only followed threads count.** An open thread counts when this device wrote it, when it sits on a task created on this device, or when this device wrote a comment in it; a resolved thread lights nothing until someone reopens it, as it leaves the open-comment counts; the threads of other members' tasks that this device only reads light nothing.

Rejected: syncing the marks through the server, which would carry them to every device of the member but needs a new table, a new outbox and a server endpoint for a state the issue asked to keep local, and can follow later behind the same commands; a timestamp per thread, which a device whose clock is off would get wrong where ids cannot; a mark per comment, which grows with every comment for no answer the last id does not already give; and starting with no marks, which shows every old comment as unread on the first launch after the upgrade.
