---
status: accepted
---

# 0309 — A schedule runs its latest time once and tells the ones it missed

An automation has a schedule ([ADR-0308](0308-an-automation-lives-on-this-device-and-reserves-the-task-of-each-start.md)), and Verdikt follows it only while it is open on a computer that is awake. A laptop sleeps, the app is closed, the clock and the time zone move. A timer per automation would lose the times that passed meanwhile, or start all of them at once. This ADR changes one section of ADR-0308, "Launches queue per automation, not together": automations that one look starts wait for each other. The rest of ADR-0308 stays.

**A look reads what passed, whatever woke it.** The app looks at the schedule of every automation that is on when it starts, once the scripts of the last session are turned off, when the computer wakes, after an automation is created, changed or turned on, and on one timer. A look takes the scheduled times between "checked until" and now. Only the latest starts a run. The ones before it become one missed row, with how many they are, the first and the last; counting stops at 1000, which then means "at least". The run, the missed row and "checked until" are written in one transaction, so a stop leaves all of them or none, and a run written but not launched is taken up as ADR-0308 says.

**One look at a time, and launches outside it.** A look asked during another waits for its end, and several share it. The runs of one look launch one after the other, in the order the automations were created, so that a morning when many are due does not fetch, check out and start everything in the same second. They do not hold the next look, nor Run now, nor the runs of other automations a later look starts; two runs of one automation keep their order. An automation that fails is logged and left where it was for the next look, and the others go on.

**The timer waits for the next scheduled time, fifteen minutes at most.** A clock or a time zone that was changed is noticed within that time without asking the system. The timer never keeps the process alive, and goes with the module.

**A run more than a minute late is a catch-up**, named after the time it really starts. Its reason, and that of a missed row, is what the app can tell:

- `closed`: the time is not after the first look of this start of the app.
- `asleep`: the time is after the last look, and the wake signal came or the timer fired more than a minute late. A timer that is late with no signal covers a computer that sends none.
- none: the app was awake, and the time became due all at once because the time zone changed, or it could not be written before.

Two cases are told wrong, since nothing tells them apart: a clock set forward while the app is open reads as asleep, and an app closed while the computer slept reads as closed.

**"Checked until" moves at each look, even when nothing was due.** Left at the last run, a flight west would make an hour already gone by due again in the new zone, and start it as late. Only the few minutes since the last look are read in the new zone.

**The schedule follows the time zone of the computer.** Node reads the zone once and keeps it: a change is seen only when `TZ` is set or deleted in its environment. The clock deletes `TZ` where it is not set before it reads the zone, which makes Node look again; a `TZ` the user set is kept.

**A clock set back starts nothing twice and stops nothing.** When "checked until" is ahead of now it comes back to now, so a clock that was once years ahead does not silence the schedule until then. The times that come again are held against the rows: the look starts after the last scheduled time a row carries, and the unique index refuses a second row for one time. A time told only inside a missed row never ran, and may run when it comes again.

**A paused automation is checked again at its scheduled time**, after a fresh base, because a flow repaired on the remote is often seen only then. If it is fit again, the run of that hour starts. The hour stays to be checked until the check ends, so a stop in between does not lose it, and a change the user makes meanwhile drops it. If the hour was already more than a minute late at the look, the pause ends and nothing starts: the hours of a pause are never caught up, and write no row beyond the one that says it paused.

**At a change of hour, a time runs once in a schedule with one time a day**: an hour that does not exist runs as the clocks go forward, and an hour that comes twice runs the first time. This is croner's rule. A schedule with several times a day follows the hours that really pass: `0,30 2 * * *` and `30 1,2 * * *` skip 02:30 on the day it does not exist, and run it twice on the day it comes twice.

Set aside: running every missed time, which would start hundreds of tasks after a night; asking the system for the reason of a silence, whose answer differs on each platform; keeping the time zone in the automation, since 08:00 means 08:00 where the user is.
