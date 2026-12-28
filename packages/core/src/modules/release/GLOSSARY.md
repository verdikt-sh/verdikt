# Release

Capability: tells whether a newer release of Verdikt is published.

`ReleaseService` answers `FindNewerReleaseQuery` from the project's GitHub Releases, asked at most once a day and only by a stable or a beta build, and answers nothing when they cannot be read, nor before the downloads of the build's release channel for the host platform are up (ADR-0117, ADR-0150, ADR-0152, ADR-0179). It answers `CheckReleasesNowQuery` right away, when the user checks for updates, saying whether the releases could be read, and keeps that answer for the daily check. `stableAbove` tells the server update module which stable release is above the version a server runs (ADR-0332).

## Language

**Release**:
A version of Verdikt published on the project's GitHub Releases with its downloads: a stable release tagged `vX.Y.Z`, or a beta.
_Avoid_: build, version

**Beta**:
A release published ahead of a stable release so its code can be tried, with the downloads of the beta release channel only. GitHub shows it as a pre-release, and its version carries a `-beta.N` suffix (`v0.7.0-beta.2`).
_Avoid_: preview, release candidate

**Release version**:
The version a release's tag gives, ordered as semver orders it: `0.7.0-beta.2` is above `0.7.0-beta.1` and below `0.7.0`.
_Avoid_: semver

**Newer release**:
The highest release a build of its release channel can install, when its version is above the running app's: the latest stable release for a stable build, the highest beta or stable release for a beta build.
_Avoid_: update, upgrade

**Breaking changes**:
What the releases above one version and up to another say they break, read from the "BREAKING CHANGES" section of each release's notes as plain text. They are incomplete when the notes of a release in between could not be read.
_Avoid_: incompatibilities, migration notes
