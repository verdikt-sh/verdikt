---
status: accepted
---

# 0262 — A stable release is verified before it is merged, and every app is started

The release pull request could be merged once the CI passed on it: every Linux suite, the macOS job again at each update, and never the whole end-to-end suite nor the apps a user downloads. `release.yml` then built those apps and offered them without having started one.

**A stable release is verified by hand, on the exact commit about to be merged.** The `Verify the release` workflow (`verify-release.yml`) runs everything on the last commit of the release pull request: the whole CI, macOS included, the whole end-to-end suite (`pnpm test:e2e:all`) on macOS, and the eight apps a stable release offers, packaged on the runners `release.yml` uses, then started. Its `release-ok` check passes only when every one of those jobs did. The release pull request no longer runs the macOS job by itself at each update.

**`ci-ok` refuses the release pull request until that passed.** It stays the one check that blocks, so no setting of the repository changes. On release-please's branch it also looks for a passed `release-ok` on the pull request's current commit, and otherwise fails with the command to run. When the verification ends, it has GitHub run `ci-ok` again on that pull request, so nobody reruns a job by hand. A check belongs to one commit, so an older pass never counts for a newer one.

**The release pull request follows every merge.** release-please used to update it only when a merge changed the changelog, so it could sit behind `main` and pass for a commit that is not the one released. With `always-update`, each merge gives it a new commit, and `ci-ok` also refuses a commit behind `main`. The price is that a merge into `main` voids the verification: hold the merges while it runs. In the moment between a merge and release-please's update, the pull request still shows its old pass.

**A release starts each app before it offers it, a beta's as well as a stable one's.** `release.yml` fills a release already published, so the check sits in the job that builds the app, after it is signed and before the upload. An app that does not start is not uploaded, and as the update feed and the sums wait for every app, no installed app hears of that release. The apps that did start may already be on the release's page. The check installs the app as a user would, from the zip in Applications on macOS and from the deb on Linux, starts it, and waits up to two minutes for its log to say that the host and its pty process are ready and that the window's page is connected to the host. It reads the log because a shipped app accepts neither a debugger nor a test setting, which the packaged end-to-end specs need. Each of the four targets starts on the runner that built it. The dmg, Wayland and a Linux desktop with a keyring are not covered.

**The verification never meets the signing secrets.** It does not use the `release` environment and signs ad hoc, so the signed and notarized app is started for the first time by `release.yml`.

**The way out is the administrator's.** The rules of `main` already let an administrator merge past a required check. `release.yml` then opens the stable release's notes with a warning that its commit was not verified, as `force` does for a beta (ADR-0246). An app that does not start has no way out: fix it, and release again. When no macOS runner comes, a job waits and then fails, and `ci-rerun.yml` tries it again at most twice; it never passes.

This replaces, in ADR-0176's "A pull request runs the job only when it is release-please's", that the release pull request runs the macOS job; in ADR-0261's "A pull request skips the suites its files cannot reach", that the release pull request skips nothing; and in ADR-0179, that promoting a beta is only merging the release pull request. All of them stay accepted for the rest. A beta still trusts the `ci-ok` of `main` on its exact commit, and keeps `force`.

Rejected: a second required check, which needs a setting and shows on every other pull request as one that never comes; a verification at each update of the release pull request, which holds the few macOS runners for commits nobody releases; starting the apps in a job after the uploads, when they are already offered; and signing the verified apps for real, which would hand the secrets to a branch that is not `main`.
