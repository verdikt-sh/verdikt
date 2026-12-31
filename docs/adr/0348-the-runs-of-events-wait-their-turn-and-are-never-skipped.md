---
status: accepted
---

# 0348 — The runs of events wait their turn and are never skipped

An automation on a schedule skips a start while its last run works, and a newer start replaces one that is held ([ADR-0308](0308-an-automation-lives-on-this-device-and-reserves-the-task-of-each-start.md)). That is right for a time: the next morning brings the same work again. An event comes once. Skipping it loses the work, and starting all of them at once fills the computer and spends without anyone watching. This adds to ADR-0308 for the runs of events; those of a schedule keep its rules.

**An event and its queued run are written together**, with the task id the run will use and how far the reading went. A stop before that write changes nothing, and the next look reads the same span; a stop after it leaves a queued run. A unique index on the event refuses a second run for it.

**The runs of one automation start one at a time, oldest event first.** One that starts, works or is held makes the next ones wait, and nothing newer replaces it. A failed run is started again by hand, and a later success never puts it away, since it is other work.

**What starts alone has limits, and passing one asks the user.** The first reading notes what exists and starts nothing. An event older than a day is set aside. More than 20 found at once wait for the user's word, except after the computer slept, when the 20 newest go on and the others are listed. After 20 runs in an hour the queue stops until the user resumes it. These numbers are fixed: a setting would be found only after the damage.

**What an event says is data.** Whoever can write to the service writes in the prompt. The values an event fills are given to the agent apart, as data to read, and the flow cannot have wider permissions than the ones chosen in the automation, `ask` when none was. This protects prompts only: a script or a tool step receives the text as it is, and must quote it.

Set aside: one task for several events, where one failure would hold the others and the history could not say what became of each; several runs of one automation at once, which the user may ask for later; dropping the oldest events past the limit, which loses work without a word.
