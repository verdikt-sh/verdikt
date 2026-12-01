---
status: accepted
---

# 0151 — The checks that need no macOS run on Linux

ADR-0115 ran the CI on macOS, the only platform the app shipped on, and ADR-0116 kept on Linux only the tests that need Docker. macOS runners are far fewer than Linux ones and often busy, so a pull request waited in the queue for a lint, a typecheck and unit tests that never needed macOS. Once the app builds and its unit tests pass on Linux, nothing ties them to a Mac.

**Lint, typecheck and the unit tests run on Linux.** The `lint and typecheck` and `unit tests` jobs run on an ubuntu runner, with the same commands as before. The unit tests that read the real machine, such as git on disk, the process table or the shell, run against Linux's, and say so where the two differ: a branch whose name differs only by case clashes only on a disk that folds case, as macOS's does, and a root that exits before the table could date it is dated a second early, since Linux gives a start time from a boot time rounded down to the second. The end-to-end core and the performance job stay on macOS until the app runs there end to end.

**macOS still runs what only it has, in a job it already runs.** The unit tests of macOS's own adapters, such as the `sysctl` process table or the apps LaunchServices finds, skip on Linux, and pnpm installs on Linux only the Linux builds of a package, so the license check never reads the macOS ones. The end-to-end job that runs on macOS also runs `pnpm test` and `pnpm lint:licenses`, so a pull request waits for no other macOS runner.

This replaces, in ADR-0115's "The CI runs on macOS", the lint, the typecheck and the unit tests, and in ADR-0116's "The tests that need Docker run on Linux, the app's tests on macOS", the same three; both stay accepted for the rest.

Rejected: running the three as jobs of their own on both platforms, which keeps each pull request waiting for more macOS runners; naming a spec after its platform, as `foo.macos.spec.ts`, which would split the contract specs that run one suite over every adapter of a port; and moving them before the unit tests passed on Linux, which would have turned the CI red for every pull request.
