---
status: accepted
---

# 0179 — A beta is cut by hand from main and hears of betas

Release 0.4.0 shipped straight to stable with bugs a few days of use would have caught. The `beta` release channel (Verdikt Beta, its own bundle id, `verdikt-beta://` scheme and data) existed, but nothing published it, so the stable release was the first build anyone but its author ran.

**A beta is cut by hand from main.** `.github/workflows/beta.yml`, started by hand on `main` once `ci-ok` passed there, reads the version X.Y.Z of the open release pull request from its `.release-please-manifest.json`, tags the commit `main` is at `vX.Y.Z-beta.N`, N one more than the highest beta of that version, and publishes it as a GitHub pre-release. The repository's own token publishes it, which starts no workflow (ADR-0117), so the workflow calls `release.yml` itself for that tag, and hands it its secrets (`secrets: inherit`): a called workflow gets the secrets of the `release` environment (ADR-0200) only from its caller, and reads them empty otherwise. No commit is made: the build writes the tag's version into `apps/desktop/package.json` in its checkout only, and tells git to leave that file out of its status so the build info still calls the tagged code clean. A beta's deb carries its version with a tilde, `0.7.0~beta.2`, since dpkg would read `-beta.2` as a revision and order it above `0.7.0`, and apt would then take the stable release for a downgrade.

**A beta has only Verdikt Beta's downloads; a stable release has both.** `release.yml` reads the channel from the tag: a beta builds the beta channel, a stable release builds the stable and the beta channels, each for macOS and Linux and each arch, as a dmg and a zip or a deb, with one `SHA256SUMS.txt`. A beta builds no server image. A channel's downloads are named after its product name with dashes, `Verdikt-<version>-…` and `Verdikt-Beta-<version>-…`, since a GitHub release turns a space in a download's name into a dot.

**Promoting a beta is merging the release pull request.** It cuts the stable release from `main` as before; only the changelog and the version differ from the last beta's code when nothing else was merged since.

**A beta build hears of the highest beta or stable release, and stays a beta build.** A stable build still reads GitHub's latest release, which is never a pre-release. A beta build reads the newest releases, pre-releases included, and keeps the highest by semver whose Verdikt Beta downloads for its platform are all up, so it tells of the stable release its beta became once that release's beta downloads are there, and the user installs that version as Verdikt Beta, keeping its data. Each channel looks for its own downloads, so a stable build never counts a release before its Verdikt downloads are up.

This replaces, in ADR-0117's "The app tells of a newer release, and does nothing else", that only a stable build asks; in ADR-0117's "The published release starts the builds", that a release builds the stable downloads only; and in ADR-0150, that a release counts once both debs are up: it counts once the downloads of the asking build's channel are.

Rejected: a beta cut by release-please's prerelease mode, which would need a second release pull request or a commit per beta and would bump the version a stable release reads; a tag pushed by hand that starts the builds, which needs a token that starts workflows and puts the version's arithmetic on the maintainer; a beta build that only hears of betas, which would never tell of the stable release its beta became; a beta build that switches to the stable app on promotion, which would leave its data behind in Verdikt Beta's folder; and a server image per beta, which an organisation's server, shared by stable users, should never run.
