---
status: accepted
---

# 0355 — Coming back to the window reads the state of an output again

Changes, in "The state lives in memory and in the screen's cache" of [ADR-0214](0214-a-step-output-may-name-a-refresh-script-that-tells-its-state-on-the-task.md), when the app asks for an output's state. The rest of ADR-0214 stands.

A user who opens a pull request from its chip, merges it in the browser and comes back found the chip on its former state until its next minute: the only read a return could start was that of a window hidden meanwhile, and only 30 seconds after the last one. A window left visible beside the browser is never hidden.

**The app also asks when its window gets the focus back.** It reads each output whose chip is on screen and whose last read, failed ones included, ended 2 seconds ago or more. A return while a read runs waits for that one. The minute starts again after each read, so a return adds one read at most, and often takes the place of one.

**What spares a service's rate limit stays.** A chip is read every 60 seconds while the task is on screen, never for a task nobody looks at, and pointing at a chip still waits for 30 seconds: a pointer crosses the header often with nobody asking, while a user who comes back is where the state most likely changed. Someone who goes back and forth without rest costs one read per return, and one every 2 seconds at most.

Set aside: reading every few seconds while the task is on screen, which spends the limit all day for the rare moment the state changes.
