---
status: accepted
---

# 0314 — A comment says which agent wrote its words

An agent may now comment and reply in the user's name ([ADR-0311](0311-a-command-reaches-the-host-through-the-door-of-who-runs-it.md)). A colleague who reads "Marie" believes Marie wrote it.

**The author stays the person, and a comment keeps what it was written with.** `written_with` holds the name of the agent, null for words a person typed. Everywhere the author of a comment is named, both show: "Marie via Claude", in the page, in a notification, in an export and in `verdikt comment list`. Rights, read marks and the right to edit follow the person, as before.

**The name comes from the agent's adapter, through its port.** The host asks the session which agent it runs, takes the label its adapter gives, and puts it on the actor of each call (`context.actor`), from which the router of the comments takes it: no command passes it, so none can forget it. The comments know no list of names, and nothing the agent types can set it. A new agent shows under its own name with no change here, and a client that does not know it shows it all the same, since the name travels, not a code.

**The name follows the words.** Other words typed by a person drop it, other words written by an agent take its name, the same words keep what they had, and deleting clears it.

**It crosses versions that do not know it.** The field is optional in the sync contract. An older server drops it and an older app never sends it, so an absent name is unknown, never "a person": a row that comes back without it, with the same words, keeps the name this side holds. The names are lost only where an older server is the one place that has them.

A name is cut at 40 characters and loses its control characters, on the device and on the server, since a member's device is the one that claims it.

Rejected: an author of its own for each agent, which would need rights, a place in the member directory and an answer to who may edit; the name written in the body, which an edit would lose; the id of the agent, which an older app could not name.
