---
status: accepted
---

# 0165 — Performance and size are measured on main only

ADR-0116 measured the figures on every run and, on a pull request, posted a report comparing them with `main`'s; ADR-0142 and ADR-0143 made sure none of them blocks. Yet every pull request still waited on the `performance` job, which runs on a macOS runner, the scarcest kind, and whose figures move from one run to the next on the same code. Nobody acted on its comment: a figure that moves 20 % on its own says little about one change, and the history on `gh-pages` is what shows a drift.

**The figures are measured on each push to `main`, after the merge, and never on a pull request.** The `performance`, `bundle size` and `performance report` jobs, and the step of `integration tests` that measures the built server's boot, run only on a `push` event, which the CI receives for `main` alone. A pull request runs none of them, whether its run was started by a push or by hand, and `ci-rerun.yml` no longer treats them as jobs it may rerun past. The report compares each figure with the runs of `main` before it and goes to the run's summary, and the figures join the history on `gh-pages` as before (ADR-0141); a drop shows there, after the merge.

**None of them turns a run red.** `ci-ok` needs none of them, and the `main` ruleset requires only `ci-ok` and `pr-title`. The `bundle size` measure now continues on error like `pnpm perf` (ADR-0143), and the report says when the sizes were not measured.

This replaces, in ADR-0116's "Figures are recorded, never a verdict", the report a separate workflow posted on each pull request: `perf-comment.yml` is gone, and `scripts/perf/report.mts` no longer writes a comment, which also replaces the comment ADR-0141's "Each time budget records the figure it compares with its budget" has it write. In ADR-0116's "Every workflow runs once the repository is public", a run started by hand no longer measures anything. In ADR-0142, "Every performance figure, size or time, desktop or server, is measured on every run" now reads on every run of `main`; its "A ceiling only ever goes up" sets the figures next to `main`'s in the report of each run on `main` rather than of each pull request; and its "Nothing blocks on a figure" no longer lets the `bundle size` job go red, nor does ADR-0143's last paragraph.

Rejected: keeping the job on pull requests but not required, which still holds a macOS runner and a pending check on each of them; keeping a run started by hand on a pull request, which would keep the comment workflow and its write token for a figure the noise makes hard to read; and running the figures nightly, which would blur which merge moved a figure.
