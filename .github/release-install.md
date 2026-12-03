## Install

### macOS

1. Download `Verdikt-<version>-arm64.dmg` for an Apple Silicon Mac, or `Verdikt-<version>-x64.dmg` for an Intel Mac, from the [Releases](https://github.com/verdikt-sh/verdikt/releases) page, open it and drag Verdikt into Applications.
2. Verdikt is not notarized by Apple yet, so macOS refuses to open it the first time. Open **System Settings → Privacy & Security** and click **Open Anyway**, or run:

   ```sh
   xattr -dr com.apple.quarantine /Applications/Verdikt.app
   ```

### Linux

Verdikt runs on Debian, Ubuntu and the other distributions built on them. Download `Verdikt-<version>-amd64.deb` for an Intel or AMD machine, or `Verdikt-<version>-arm64.deb` for an ARM one, then install it:

```sh
sudo apt install ./Verdikt-<version>-amd64.deb
```

Verdikt keeps your sign-in to an organisation in the system keyring, such as GNOME Keyring or KWallet, which most desktops start for you.

`SHA256SUMS.txt` lists the SHA-256 sum of each download. Verdikt does not update itself yet: install a newer release the same way.
