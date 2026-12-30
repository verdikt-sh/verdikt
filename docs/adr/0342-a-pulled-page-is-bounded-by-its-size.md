---
status: accepted
---

# 0342 — A pulled page is bounded by its size

A pulled page was bounded in rows only. An anchor holds up to 1 MiB of text, so a page of 500 threads could make an answer of 524 MB, and past the longest string of Node the server answered 500. The cursor did not move, so every device that reached that page stayed there.

This extends [ADR-0094](0094-the-server-applies-each-mutation-once-per-client.md), in "A pull serves what the puller may see, from one snapshot": beside its 1,000 rows, a page now has a largest size. The rest of that section holds, the single snapshot included.

**A page stops before its texts pass 4 MiB, with one row at least.** What counts is what can be large: the labels of a task, each with all it sends, the body of a comment, the anchor of a thread, and the inputs and launch text of an automation. The other columns are short, and the number of rows bounds them. A row larger than the bound goes alone, since a page without a row would never move the cursor.

**The server finds, cuts, then reads.** One query over every synced table gives the table, the id and the size of the next changes the member may see, in the order of their numbers. The server cuts that list, then reads only the rows it kept, in the same transaction.

**The contract does not change.** A cut page answers `more`, with the number of its last row as the cursor, as a page full of rows already did. An app of any version asks for the next one from there.

The trade-off: a pull runs one more query, and a device that catches up on large texts makes more requests, in exchange for an answer whose size no longer depends on what the members wrote. The bound is on the texts as stored, so the JSON sent is somewhat larger.

Set aside: a lower limit of rows, which slows every pull and still lets a few large rows through; a size asked by the app, since the apps already installed would not send it; reading the rows and cutting the answer afterwards, which loads in memory what it then throws away.
