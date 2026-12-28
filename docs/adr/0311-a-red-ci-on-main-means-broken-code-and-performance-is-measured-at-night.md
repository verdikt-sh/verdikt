---
status: accepted
---

# 0311 — A red CI on main means broken code, and performance is measured at night

GitHub gives a free organisation few macOS runners. When none takes a job within about 15 minutes, GitHub cancels it, and that alone turns the whole run red, whatever `ci-ok` says. Of eight red runs of `main` looked at on 26 and 27 December 2026, four were red for that reason only, two of them for the `performance` job, which blocks nothing. A red cross nobody believes hides the real ones.

**After the reruns, a macOS job no machine took leaves the CI of `main` without a verdict, not red.** `ci-rerun.yml` still reruns it at most twice. After the third attempt, or at once when a newer commit of `main` took over, it runs the `macOS gate` job again. GitHub reruns the jobs that depend on it too, and on that attempt the gate has the macOS job skipped, and `ci-ok` with it. A skipped job does not fail a run, so the run is no longer red. This happens only when every other job passed: a run with a real failure stays red.

**It never reads as verified.** The gate's name becomes `macOS not verified, no machine`, the run's summary names the job that did not run, and the commit gets a pending `macOS checks` status, which GitHub shows as a yellow dot: neither the red of broken code nor the green of a checked commit. `ci-ok` is skipped, not passed, so `beta.yml` still refuses the commit. When someone runs all the jobs again and `ci-ok` passes, the status turns green.

**Only `main` is closed that way.** GitHub counts a skipped required check as passed, so a pull request, release-please's included, never gets there. The verification of a release and the release itself keep failing when no runner comes.

**The signal is who runs the gate again.** GitHub passes nothing to a rerun, but says who started it. An ordinary rerun of the failed jobs leaves out the gate, which passed and depends on no job. So the gate, run again by the workflow's own bot, knows that `ci-rerun.yml` gave up, and run again by a person, lets the macOS job try once more. `scripts/ci/stranded.mts` holds the decision, tested on the job lists of those eight runs.

**Performance and size are measured each night, on the newest commit of `main`.** They leave `ci.yml` for `performance.yml`, the built server's boot included, which can also be started by hand. A night whose commit already has its macOS figures in the history on `gh-pages` measures nothing. A night without a machine records nothing, ends without a failure by the same gate, and the next one tries again. The history is the same file, with fewer points: a figure that moved points at the merges of a day rather than at one. That is the price ADR-0177 refused to pay. It is worth it now, because each merge took one of the few macOS runners from the job that verifies the code, and a figure of a shared runner is only read as a trend.

This replaces, in ADR-0115's "Four levels, the same commands at each", that the CI on `main` records the performance figures; in ADR-0177, that each push to `main` measures the figures, that a run started by hand measures nothing, and its rejection of a nightly run, but not that no pull request measures them; in ADR-0142, that every run of `main` measures them, and that the integration job measures the server's boot; and in ADR-0261's "On `main`, the macOS jobs run for the newest commit", the `performance` job. All of them stay accepted for the rest.

Rejected: `continue-on-error` on the macOS job, which would hide its real failures as well; the macOS checks in a workflow of their own, which stays red on the commit all the same; a Linux job that waits for a macOS runner in its place, which holds a runner and cannot know whether one will come; and a neutral check instead of the pending status, which GitHub counts as a pass, so the commit would show green.
