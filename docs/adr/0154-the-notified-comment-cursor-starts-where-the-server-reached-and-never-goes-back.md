---
status: accepted
---

# 0154 — The notified comment cursor starts where the server reached and never goes back

The cursor goes back to 0 when the server went back in time, since [ADR-0323](0323-an-app-sends-its-work-again-to-a-server-that-went-back-in-time.md).

The user wants to hear about a comment a member left on their document, or a reply in a thread they wrote in, and to hear about it once. A pull can bring the same comment again: a replayed page, a page that answers an older head, a device that comes back after a while. A device that joins an organisation, or reconnects to one, pulls every comment it already has, and telling them would flood the user.

So the notification module keeps one notified comment cursor per organisation: the highest number the server gave a comment it already took into account. The first pull of an organisation only sets the cursor to the highest number it reached, and tells nothing. Every later pull tells only the comments past the cursor that concern the user, in the order the server numbered them, then moves the cursor to the highest number it reached. The cursor never goes back, and moves even while the user turned comment notifications off, so turning them back on brings no flood. The comment module hands the comments of each pull in `CommentsPulledEvent`, with how far the server's numbers reached; the cursor follows the server's numbers, never the time a comment was written, which another device's clock sets.

We accept that a comment written while this device was not attached to the organisation is never told, and that a comment pulled while the host fails to notify it is not told again.
