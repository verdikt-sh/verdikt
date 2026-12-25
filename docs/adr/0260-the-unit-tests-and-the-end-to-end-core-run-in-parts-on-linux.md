---
status: accepted
---

# 0260 — The unit tests and the end-to-end core run in parts on Linux

ADR-0151 and ADR-0150 moved the unit tests and the end-to-end core to Linux, each as one job. Those two jobs then set how long a pull request waits: in the last CI runs before this decision (24 December 2026) the end-to-end core took 12.6 minutes at the median and 15.3 at most, and the unit tests 7.8 and 14.6, when every other blocking job on Linux ended within 7. Most of the unit time is two packages, `core` and `web`, tested one after the other.

**Each of the two suites runs in three jobs at once, split by the test runners themselves.** The `unit tests` and `end-to-end core` jobs are matrices of three parts, and each part passes `--shard=<part>/3` to the command a contributor runs. Vitest and Playwright then cut every package's spec files into three lists that share none and miss none, so a new spec lands in one part without anything to register. A part that fails leaves the others running, so one run still lists every failure. The specs tagged `@linux` run in the first part, the shortest.

**The parts are balanced by measure, not by a list of durations.** On the durations the CI recorded, the longest unit part is 4 % above the mean, and the longest end-to-end part 5 to 10 %. A new package needs at least three unit spec files: Vitest refuses to cut fewer into three, and the CI says so.

**Three parts, because runners are shared.** GitHub gives a free organisation 20 standard jobs at once, across every pull request. A pull request used to hold 5 and now holds 9, so two run at full speed side by side and the next ones queue. More parts would end no sooner than `integration tests`, about 6 minutes, and queue earlier.

**One job per platform saves the pnpm store, and only when no cache holds it.** Every job saved its own copy of the store, 293 MB each, on each run, because the install itself changes the store. The repository's caches stood above GitHub's 10 GB limit, which evicts the oldest. `lint and typecheck` now saves it for Linux and `end-to-end macOS` for macOS, after checking that no cache readable from the branch holds the store of that lockfile. Every other job only restores it.

**`ci-ok` stays the one required check.** GitHub gives a job made of parts one result, which is a success only when every part succeeded. `scripts/ci/ci-ok.mts` reads the results and refuses a job that failed, was cancelled, has no result, or was skipped where the run needed it.

Nothing is replaced: ADR-0115, ADR-0150 and ADR-0151 say which tests run and where, and that stays.

Rejected: a list of spec files per part with their durations, which goes stale and leaves a forgotten spec out; one job per package, since `core` and `web` alone take over 6 minutes each and the others under one; and more workers in one job, whose runner has four cores already in use.
