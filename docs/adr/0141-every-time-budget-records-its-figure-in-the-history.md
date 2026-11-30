---
status: accepted
---

# 0141 — Every time budget records its figure in the history

The history on `gh-pages` held the web app's bundle sizes alone: a time budget only said pass or fail, so a change that made a screen twice as slow while staying under its budget went unseen, and so did the slow drift of many such changes.

**Each time budget records the figure it compares with its budget.** It calls `recordPerfFigure` from `scripts/test-env/perf-figures.mts` with a name that says which statistic the figure is (`p99`, `median of 5`, `one run`), its value, its unit and its budget, before it asserts. The spec measures exactly as before. The CI sets `VERDIKT_PERF_FIGURES` on its perf steps and keeps the folder as an artifact; `scripts/perf/report.mts` merges those files with size-limit's output into the benchmark file, keeping a figure's worst value when it was recorded twice, and writes the pull request's comment.

**The history keeps each figure's group and budget in `extra`.** github-action-benchmark keeps only a bench's name, value, unit, range and `extra` string, so `extra` holds `{"group", "budget"}` as JSON. An older bench without it is a size when its unit is bytes. Renaming a figure starts a new series: the old name stays in the history under its last value.

**A figure is worse beyond noise past 1 % of growth for a size and past 20 % for a time.** A size is deterministic; a time on a shared runner moves by tens of percent from run to run. The mark informs the reviewer and never blocks, as ADR-0115 asks of any verdict that depends on load.

**The page of the history lives in the repository.** `.github/perf/index.html` is plain HTML and SVG with no build step and no dependency; the record job copies it to `gh-pages` on every record, since the action writes its own page only when none exists.

Rejected: a separate benchmark per group, which splits one merge into several records; and the action's default page, which draws every figure on one scale, with no budget, no grouping and no summary of the last merge.
