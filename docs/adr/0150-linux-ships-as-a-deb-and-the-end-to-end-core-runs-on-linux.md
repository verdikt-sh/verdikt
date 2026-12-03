---
status: accepted
---

# 0150 — Linux ships as a deb, and the end-to-end core runs on Linux

ADR-0117 releases the macOS app alone, and ADR-0115 and ADR-0116 run the end-to-end core on macOS, the platform the app shipped on. The app now runs on Linux, and macOS runners are the scarce ones: a pull request waited for one to drive the app with keys and folders that are no longer macOS's alone.

**Each release ships a deb per arch.** `release.yml` builds the Linux app as a deb for arm64 on an `ubuntu-24.04-arm` runner and for x64, which Debian names `amd64`, on an `ubuntu-24.04` runner, since `stage.ts` copies the native modules of the machine it runs on; one `desktop` job builds every platform and arch from one matrix, each row naming the downloads it must upload. electron-builder names the package `verdikt`, installs it under `/opt`, depends on `libsecret-1-0` for the keyring, registers the channel's scheme as a `x-scheme-handler` in `verdikt.desktop`, whose name matches the window's `app_id` so the desktop shows its icon, and adds the AppArmor profile Ubuntu needs for Electron's sandbox. The `SHA256SUMS.txt` and the install steps cover the debs, and the app tells of a release only once both debs are up on Linux, as it waits for both dmgs on macOS. Like the macOS app, the deb does not update itself.

**The end-to-end core runs on Linux.** The `end-to-end core` job runs `pnpm test:e2e` on an ubuntu runner under `xvfb-run`, with Postgres from Testcontainers, since the Linux runner has Docker. The specs take each shortcut's chord from the registry for the platform they run on, so one spec checks both platforms' chords where it runs.

**Under test, Linux keeps the session in Chromium's basic store.** A runner has no keyring, and a developer's real one must never hold a test's session, so the harness starts the app with `--password-store=basic`, as it starts it with `--use-mock-keychain` on macOS, and the main process accepts the plain-text `basic_text` backend for a launch on a test home alone. Every other launch still reads it as no secret.

**macOS keeps what only it has.** The `end-to-end macOS` job, which `ci-ok` needs, runs the specs tagged `@macos`, of macOS's own code paths, such as a closed window that leaves the app running, and the packaged app's specs tagged `@packaged`, its layout and its ad hoc signature. The specs of Linux's own code paths, tagged `@linux`, run after the core on Linux, so a branch of either platform runs somewhere. The performance job stays on macOS, the platform whose figures the history has kept since its start.

This replaces, in ADR-0117's "The published release starts the builds", the macOS app as the only download, and in its "The app tells of a newer release, and does nothing else", the dmgs as the only downloads a release waits for; in ADR-0033's "A silent keychain means signed out", the plain-text backend for a launch under test; in ADR-0115's "The CI runs on macOS" and ADR-0116's "The tests that need Docker run on Linux, the app's tests on macOS", the end-to-end core, which ADR-0151 left on macOS. All four stay accepted for the rest.

Rejected: an AppImage beside the deb, which needs `libfuse2` that recent Ubuntu does not install, its own link registration and its own update path, for the distributions the deb already covers; one deb cross-built for both arches, whose native modules would be the runner's; running the whole end-to-end core on both platforms, which keeps every pull request waiting for a macOS runner; and moving the performance job, whose history would mix the figures of two platforms.
