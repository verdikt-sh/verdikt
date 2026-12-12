## Install

### macOS

Download `Verdikt-<version>-arm64.dmg` for an Apple Silicon Mac, or `Verdikt-<version>-x64.dmg` for an Intel Mac, from the [Releases](https://github.com/verdikt-sh/verdikt/releases) page, open it and drag Verdikt into Applications. Verdikt is signed with a Developer ID and notarized by Apple, so it opens at once.

Verdikt then updates itself: when a newer release is out, it downloads it in the background and offers to restart. A version older than the first notarized release cannot update itself: install this one by hand once, the same way.

### Linux

Verdikt runs on Debian, Ubuntu and the other distributions built on them. Download `Verdikt-<version>-amd64.deb` for an Intel or AMD machine, or `Verdikt-<version>-arm64.deb` for an ARM one, then install it:

```sh
sudo apt install ./Verdikt-<version>-amd64.deb
```

Verdikt keeps your sign-in to an organisation in the system keyring, such as GNOME Keyring or KWallet, which most desktops start for you. On Linux, Verdikt tells you when a newer release is out: install it the same way.

`SHA256SUMS.txt` lists the SHA-256 sum of each download.

### Verdikt Beta

Each release also offers Verdikt Beta, and the betas published ahead of a release, tagged `vX.Y.Z-beta.N` and marked as pre-releases, offer only it. Verdikt Beta installs next to Verdikt, keeps its own data, and on macOS updates itself to the next beta or stable release, whichever is higher; on Linux it tells you of it. Install it the same way from the `Verdikt-Beta-<version>-…` downloads: on macOS it opens as `/Applications/Verdikt Beta.app`, and on Linux it installs as the `verdikt-beta` package.
