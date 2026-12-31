# Clock

Capability: tells the modules of the core what time it is.

`ClockService` is where the core reads the instants it stores: an entity never reads the time, whoever creates or changes one passes the instant in, so the dates a sync compares field by field all come from the same clock, which a test sets. A **Timer** waits on the same clock, so a test fires it by moving the clock. The **Time zone** is read again while the app runs, once a second at most, since Node keeps the one it started with. Only an adapter reads the system time itself: a process start time comes from `ProcessPort`, and a wait is measured with `performance.now()`, which `ClockService.elapsed` gives to the core: an **Elapsed time**.

## Language

**Instant**:
The moment a command happens, which every entity it creates or changes receives and never reads for itself.
_Avoid_: current time, wall-clock time

**Elapsed time**:
How long the app has run, counted apart from the date, so changing the clock of the computer adds nothing to it. It starts again with the app.
_Avoid_: uptime, monotonic clock, duration

**Timer**:
A wait on the clock until a given instant, which may be canceled before that instant comes.
_Avoid_: timeout, alarm

**Time zone**:
The zone the computer is set to now, which moves when the user travels or changes it.
_Avoid_: locale, UTC offset
