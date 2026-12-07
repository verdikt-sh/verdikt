---
status: accepted
---

# 0176 — The end-to-end macOS job runs before a release and on main

ADR-0150 and ADR-0151 kept on macOS only what needs it, in one `end-to-end macOS` job that `ci-ok` needs. Yet every pull request still waited for a macOS runner, the scarcest kind: few run at once, so pull requests queued behind each other for specs of macOS's own code paths that most changes never reach.

**A pull request runs the job only when it is release-please's.** The `end-to-end macOS` job runs on a pull request whose branch starts with `release-please--`, the one that cuts the next version (ADR-0117), on each push to `main`, and on a run started by hand. Any other pull request skips it. On `main` it runs after each merge, so a regression only macOS shows points at the merge that brought it, and covers the commits the release pull request's branch may not have caught up with yet.

**`ci-ok` lets it be skipped only where it does not run.** `ci-ok` still needs the job: it passes when the job passed, or when it was skipped on a pull request that is not release-please's, and it repeats the job's condition to tell the two apart. The release pull request cannot merge without the job green. The `main` ruleset requires only `ci-ok` and `pr-title`, so the skipped job blocks nothing.

This replaces, in ADR-0150's "macOS keeps what only it has", that the job runs on every pull request, and, in ADR-0151's "macOS still runs what only it has", that every pull request runs macOS's unit tests and license check.

Rejected: dropping the job from `main` and leaving the release pull request as its only run, which would find a regression only at release time, far from the merge that caused it; making it a job `ci-ok` does not need, which would let the release pull request merge with it red; running it nightly, which blurs which merge broke it; and a label that asks for it on any pull request, which a run started by hand on that branch already gives.
