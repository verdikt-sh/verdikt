---
status: accepted
---

# 0143 — The performance job never turns the run red

ADR-0142 let the `performance` job go red when a measure broke or a perf spec's functional check failed, so that a broken spec would be seen. Once the broken specs were fixed, what still turned it red was a shared macOS runner too loaded for a spec's wait, such as `task-view-budget.spec.ts` waiting more than 15 seconds for the host's answers. `ci-ok` does not need the job, so nothing was blocked, yet GitHub marks the whole run as failed and every such pull request shows a red cross that nobody has to act on.

**The step that runs `pnpm perf` continues on error, so the `performance` job always ends green.** Its outcome still reaches the report, whose jobs table says whether `pnpm perf` passed on macOS, and the figures it recorded are compared as before. A spec that fails is read in the report and fixed like any flaky test, not by watching the run's status.

This replaces, in ADR-0142's "Nothing blocks on a figure", that the `performance` job goes red when a measure breaks. The `bundle size` job keeps going red when its measure breaks: it runs on Linux, where it is not exposed to the macOS runners' load.

Rejected: retrying the perf specs, which hides a figure measured under load behind a second run and doubles the job's 17 minutes when a spec is really broken; and leaving the job red, which trains everyone to ignore a red run.
