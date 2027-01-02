---
status: accepted
---

# 0346 — What starts an automation is in its private copy, once the server keeps it

An automation may be started by a tool instead of a schedule. Its private copy ([ADR-0293](0293-an-automation-has-a-private-copy-on-its-organisation-s-server-and-runs-on-one-computer.md)) carried a cron and nothing else, and a server that does not know a field drops it without a word: the other computers would have received an automation that nothing starts, and the next save would have made that true everywhere. This adds to two sections of ADR-0293, "What goes up is what another computer needs, and no secret" and "A server that does not name the `automations` feature is sent nothing"; the rest stays.

**The trigger goes up, and nothing that was read with it.** The row carries the tool, the values it is given, whose changes count with the ids of those people, what an event fills, and how often the tool is run. The events, how far they were read, what stopped the reading and whose key it is stay on the device: a computer that takes over reads for itself first. What a run takes from its event does leave the device, with its task and no longer with the automation: the title of the event is the title of the task, which every member of the organisation sees, and the values that fill the prompt are in the conversation, which the server keeps for its owner ([ADR-0112](0112-conversations-are-copied-to-the-server.md)). A run of an automation in Personal sends nothing. A tool declares its secrets by name and gets them from this device's store, so none is in the row; a value the user types in one of its inputs is not a secret for Verdikt, and goes up as typed.

**A trigger that is absent is not one that was removed.** An app that knows triggers always sends the field, `null` when a schedule starts the automation. The server keeps the trigger it has when the field is absent, which is what an older app sends, and removes it on `null`. It gives the field back in every row. When a row has a trigger, its cron is one that never fires, so an older app starts nothing.

**Such a row waits for a server that keeps it**, which the `automation-triggers` feature says. Until then it stays in the outbox, does not count as waiting, and no pull writes over it. An automation a schedule starts goes up as before, and so does a removal.

**What an app does not fully understand starts nothing and is not touched.** A trigger of a later kind, or one with a rule this app does not know, is received as the cron that never fires: the automation shows, can be taken over and can be removed. Ignoring the unknown rule would start runs the user excluded, and skipping the row would hide a take-over made elsewhere, so that two computers start it. What this device then sends has no trigger field, so the server keeps its own, until the user gives the automation another start here. The server stores a trigger as it came and reads only its kind and its size.

**An app updated later reads again.** A migration that follows the one that adds the trigger sets the cursor back to zero for every organisation this device holds an automation of. The cron that never fires does not say which ones: an older app may have replaced it with a real one, and saving that automation would then remove the trigger the server kept. A later kind of trigger does the same.

Set aside: a new name for the save, which an older server refuses, so the device would have to tell a refusal from a server too old; the trigger inside the cron field, which an older app would show as an error.
