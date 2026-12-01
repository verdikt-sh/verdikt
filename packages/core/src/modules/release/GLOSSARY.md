# Release

Capability: tells whether a newer release of Verdikt is published.

`ReleaseService` answers `FindNewerReleaseQuery` from the latest release on the project's GitHub Releases, asked at most once a day and only by a stable build, and answers nothing when it cannot be read, nor before the downloads of the host platform are up (ADR-0117, ADR-0150, ADR-0152).

## Language

**Release**:
A version of Verdikt published on the project's GitHub Releases with its downloads, tagged `vX.Y.Z`.
_Avoid_: build, version

**Newer release**:
The latest release when its version is above the running app's.
_Avoid_: update, upgrade
