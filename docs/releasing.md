# Releasing

Verdikt ships one version for the whole repository (ADR-0117). A version goes out as one or more betas first, which only the people who installed Verdikt Beta receive, then as a stable release for everyone (ADR-0179). This page is for the maintainer who cuts them.

## How a version moves

1. Each `feat` or `fix` merged into `main` keeps release-please's pull request, `chore: release X.Y.Z`, open with the next version and its changelog. Every merge into `main` updates it, so it always holds what `main` holds.
2. A beta of X.Y.Z is cut from `main` whenever the maintainer wants to try what is merged: `vX.Y.Z-beta.1`, then `-beta.2` after more fixes, and so on.
3. Once a beta holds, **Verify the release** checks the release pull request's last commit, and merging the pull request cuts the stable release X.Y.Z from `main` (ADR-0262).

## Cut a beta

1. Merge what the beta should hold into `main`, and wait for `ci-ok` to pass on `main`'s last commit: the workflow refuses a commit whose `ci-ok` has not passed, unless you force it (below). The release pull request must be open.
2. Start the **Beta** workflow on `main`, from the Actions tab or with:

   ```sh
   gh workflow run beta.yml --ref main
   ```

   When `main`'s CI cannot finish, for instance when no macOS runner comes, and you still want the beta, start it with `force` (the **force** box in the Actions tab, or `-f force=true`). It skips both checks, that the run is on `main` and that `ci-ok` passed, warns in the run which ones it skipped, and opens the pre-release's notes with a warning that the beta was cut without main's CI passing (ADR-0246). The release pull request must still be open. Run off `main`, its jobs that read the `release` environment are refused, since only `main` and the `v*` tags may deploy to it.

3. It tags `main`'s commit `vX.Y.Z-beta.N`, publishes it as a pre-release whose notes point at the release pull request, then builds Verdikt Beta for macOS and Linux, each arch, and uploads the dmgs, zips, debs and `SHA256SUMS.txt`, with the install steps in the notes. It takes about as long as a stable release's builds.
4. Install Verdikt Beta from the pre-release's page. It sits next to Verdikt, with its own data, and its sidebar tells of the next beta or stable release, whichever is higher. A beta build already installed tells of the new beta within a day, once its downloads are up.

A beta builds no server image: an organisation's server keeps running the last stable release.

When a build of the beta fails, fix it on `main` and cut the next beta. To fill the same beta again, start the **Release** workflow by hand with its tag.

## Promote to stable

1. Check the release pull request: its changelog lists what the betas held, and nothing you did not mean to ship was merged since the last beta.
2. Hold the merges into `main`: each one gives the release pull request a new commit, which has to be verified again.
3. Start the **Verify the release** workflow, from the Actions tab or with:

   ```sh
   gh workflow run verify-release.yml --ref main
   ```

   Started on `main`, it starts itself again on the release pull request's branch: follow that second run. It runs every suite of the CI, macOS included, the whole end-to-end suite, and packages and starts each app, signed ad hoc. The pull request's `ci-ok` is red until then, and turns green by itself once the run passed.

4. Merge the pull request. release-please tags `vX.Y.Z` and publishes the stable release; the **Release** workflow fills it with the Verdikt downloads, the Verdikt Beta downloads of the same version, the sums and the server's image.
5. Stable builds tell of X.Y.Z, and so do beta builds, which install it as Verdikt Beta and keep their data.

The stable release is cut from `main` as it is when you merge: what was merged after the last beta ships too. Cut one more beta first when that matters.

## Signing and updates

The **Release** workflow reads the `release` GitHub environment (ADR-0200). With its five secrets set, it signs the macOS app with the Developer ID, notarizes it, and uploads each channel's update feed, `latest-mac.yml` and `beta-mac.yml`, once every download is up: the macOS apps of that channel then download the release and offer to restart. With none set, the app is signed ad hoc and the release has no feed. Some of them only stops the release. Every job that reads the environment waits on its protection rules, so give it no required reviewer, and let only `main` and the `v*` tags deploy to it.

| Secret             | Holds                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| `CSC_LINK`         | The Developer ID Application certificate and its private key, exported as a `.p12` and encoded in base64 |
| `CSC_KEY_PASSWORD` | The `.p12`'s password                                                                                    |
| `APPLE_API_KEY_P8` | The content of the App Store Connect API key's `.p8` file                                                |
| `APPLE_API_KEY_ID` | That key's ID                                                                                            |
| `APPLE_API_ISSUER` | The issuer ID of the team's App Store Connect API keys                                                   |

Keep the `.p12`: an app signed with another certificate cannot update the installed ones. A user of a release signed ad hoc installs the first notarized one by hand.

## When something goes wrong

- **The workflow says no release pull request is open.** Nothing releasable was merged since the last release: there is nothing to beta.
- **`ci-ok` is skipped on `main`.** The commit has a yellow dot and its CI run says `macOS not verified, no machine`: no macOS runner came. Run all the jobs of that run again. If none comes and you still want the beta, start the **Beta** workflow with `force`: see [Cut a beta](#cut-a-beta).
- **A beta was cut from the wrong commit.** Delete its pre-release and tag (`gh release delete vX.Y.Z-beta.N --cleanup-tag`), then cut the next one. Its number is not reused unless it was the highest.
- **`ci-ok` is red on the release pull request.** Its log says why: the commit was not verified, its verification failed, or it is behind `main`. If the verification passed and `ci-ok` is still red, look at that run's last job, which runs `ci-ok` again.
- **The verification waits for a macOS runner.** It never passes without one. An administrator can still merge past `ci-ok`, which the rules of `main` allow; the release's notes then open with a warning that it was not verified.
- **An app does not start.** The **Start the app** step of the **Release** workflow prints the app's logs. That app is not uploaded, and the release gets no update feed and no sums, so no installed app hears of it, but the apps that did start are on its page. Fix the cause on `main`, then release again.
- **A release lacks downloads.** Start the **Release** workflow by hand on its tag, so the workflow and the code are of the same version: `gh workflow run release.yml --ref vX.Y.Z -f tag=vX.Y.Z`. It uploads them again over the old ones.
- **The release stops on the signing secrets.** The `release` environment holds some of them only: set the missing ones, or remove them all, then fill the release again by hand.
- **Notarization fails.** The job's log shows notarytool's answer; `xcrun notarytool log <submission id>` with the same key tells why Apple refused it.
