# Releasing

Verdikt ships one version for the whole repository (ADR-0117). A version goes out as one or more betas first, which only the people who installed Verdikt Beta receive, then as a stable release for everyone (ADR-0179). This page is for the maintainer who cuts them.

## How a version moves

1. Each `feat` or `fix` merged into `main` keeps release-please's pull request, `chore: release X.Y.Z`, open and up to date with the next version and its changelog.
2. A beta of X.Y.Z is cut from `main` whenever the maintainer wants to try what is merged: `vX.Y.Z-beta.1`, then `-beta.2` after more fixes, and so on.
3. Once a beta holds, merging the release pull request cuts the stable release X.Y.Z from `main`.

## Cut a beta

1. Merge what the beta should hold into `main`, and wait for `ci-ok` to pass on `main`'s last commit: the workflow refuses a commit whose `ci-ok` has not passed. The release pull request must be open.
2. Start the **Beta** workflow on `main`, from the Actions tab or with:

   ```sh
   gh workflow run beta.yml --ref main
   ```

3. It tags `main`'s commit `vX.Y.Z-beta.N`, publishes it as a pre-release whose notes point at the release pull request, then builds Verdikt Beta for macOS and Linux, each arch, and uploads the dmgs, zips, debs and `SHA256SUMS.txt`, with the install steps in the notes. It takes about as long as a stable release's builds.
4. Install Verdikt Beta from the pre-release's page. It sits next to Verdikt, with its own data, and its sidebar tells of the next beta or stable release, whichever is higher. A beta build already installed tells of the new beta within a day, once its downloads are up.

A beta builds no server image: an organisation's server keeps running the last stable release.

When a build of the beta fails, fix it on `main` and cut the next beta. To fill the same beta again, start the **Release** workflow by hand with its tag.

## Promote to stable

1. Check the release pull request: its changelog lists what the betas held, and nothing you did not mean to ship was merged since the last beta.
2. Merge it. release-please tags `vX.Y.Z` and publishes the stable release; the **Release** workflow fills it with the Verdikt downloads, the Verdikt Beta downloads of the same version, the sums and the server's image.
3. Stable builds tell of X.Y.Z, and so do beta builds, which install it as Verdikt Beta and keep their data.

The stable release is cut from `main` as it is when you merge: what was merged after the last beta ships too. Cut one more beta first when that matters.

## When something goes wrong

- **The workflow says no release pull request is open.** Nothing releasable was merged since the last release: there is nothing to beta.
- **A beta was cut from the wrong commit.** Delete its pre-release and tag (`gh release delete vX.Y.Z-beta.N --cleanup-tag`), then cut the next one. Its number is not reused unless it was the highest.
- **A release lacks downloads.** Start the **Release** workflow by hand with its tag: it uploads them again over the old ones.
