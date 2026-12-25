---
status: accepted
---

# 0263 — A comment already announced on this device is never announced again

This adds to ADR-0154, whose cursor stays: it still decides which comments are news. It holds a number, and an edit gives a comment a new one. A comment of a colleague's task was told, the task left the sync window, someone edited the comment, and both came back in the same pull: the comment was past the cursor again, and it was told twice. The same happened when the notifications missed the page that brought the edit.

**A comment already announced on this device is never announced again.** The notification module keeps the comments it already took into account as notified comments, one row of `notified_comment` per organisation and comment, with their ids and nothing else. A pull tells a comment only when it is past the cursor and is not a notified comment. Only the comments that concern the user are kept, told or not: one of the first pull, one behind the cursor and one that came while comment notifications were off are kept too, so an edit does not bring them back as news. A comment that did not concern the user is not kept, so it can still be told once.

**Remembering comes first, in one transaction.** The cursor and the notified comments of a page are written together, before anything is shown. When the app stops in between, the notification is lost and never doubled, as ADR-0154 already accepts.

**It stays on the device.** The table exists only in the host's database, apart from the synced tables; no outbox carries it and the server never learns it, as for the read marks (ADR-0158).

**It is never cleaned.** A task that left the window can come back, and so can an organisation the user left, with comments edited meanwhile. A row deleted then would let a comment be told again, and nothing on the device says that a comment can no longer come back. The table grows by two ids per comment that concerns the user, a page of a pull reads only the ids it brings, and the rows hold no text.

**An upgrade starts from the comments on the device.** The migration keeps as notified each comment of another member the device holds, not deleted, that concerns the user. So the update tells none of them again, and a comment the device does not hold yet is told as before. We accept that a comment told before the update, whose task was out of the window during it, can be told one more time if it comes back edited in the same pull: nothing on the device names it.

Rejected: comparing the time a comment was written, which another device's clock sets; keeping the comments of a task that left the window, which would hold their text for a task the user no longer sees; and keeping the ids for a while or up to a number, which announces again once they are dropped.
