---
status: accepted
---

# 0246 — A beta can be forced past its checks

ADR-0179 lets the **Beta** workflow cut a beta only from `main`, once `ci-ok` passed on its commit. On 2026-12-23 no macOS runner came, so `ci-ok` never finished on a `main` the maintainer had already tried, and the beta had to be published by hand, outside the workflow.

**The maintainer can skip the checks.** `beta.yml` takes a boolean input, `force`, false by default. When set, the workflow skips both checks, that the run is on `main` and that `ci-ok` passed on its commit, and says which with a warning in the run; every other step runs as before: it still needs an open release pull request, numbers the beta the same way and builds it through `release.yml`. The pre-release's notes open with a warning that the beta was cut with `force`, from which branch, without main's CI passing, so whoever installs it knows. Left unset, nothing changes.

A beta forced from a branch other than `main` still builds, but the `release` environment (ADR-0200) lets only `main` and the `v*` tags deploy to it, so its jobs that read the environment are refused unless that branch is allowed there.

This replaces, in ADR-0179's "A beta is cut by hand from main", that the workflow always refuses a run off `main` or before `ci-ok` passed.

Rejected: publishing the beta by hand when CI is stuck, which skips the numbering, the notes and the builds the workflow does, and leaves no trace in the run history; and a `force` that skips only the `ci-ok` check, which would still block a beta of a fix not yet merged when the owner chooses to try it.
