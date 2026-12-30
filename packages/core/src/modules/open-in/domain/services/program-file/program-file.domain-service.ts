import { basename, extname } from "node:path";

import { Injectable } from "@nestjs/common";
import type { InspectedPath } from "@repo/core/modules/open-in/domain/open-in/open-in.types";

const MACOS_BUNDLES = [
  "app",
  "pkg",
  "mpkg",
  "sparsebundle",
  "backupbundle",
  "workflow",
  "action",
  "caction",
  "scptd",
  "osax",
  "prefpane",
  "sysprefex",
  "saver",
  "service",
  "kext",
];

const MACOS_PROGRAMS = [
  "command",
  "tool",
  "terminal",
  "dmg",
  "udif",
  "dmgpart",
  "iso",
  "img",
  "cdr",
  "toast",
  "dvdr",
  "asif",
  "sparseimage",
  "shortcut",
  "wflow",
  "scpt",
  "mobileconfig",
  "configprofile",
  "provisionprofile",
  "ipa",
];

const WINDOWS_PROGRAMS = [
  "exe",
  "com",
  "scr",
  "pif",
  "msi",
  "msp",
  "mst",
  "msix",
  "msixbundle",
  "appx",
  "appxbundle",
  "appinstaller",
  "application",
  "bat",
  "cmd",
  "ps1",
  "vbs",
  "vbe",
  "jse",
  "wsf",
  "wsh",
  "hta",
  "cpl",
  "msc",
  "reg",
  "inf",
  "chm",
];

const LINUX_PROGRAMS = [
  "deb",
  "udeb",
  "rpm",
  "apk",
  "appimage",
  "flatpak",
  "flatpakref",
  "flatpakrepo",
  "snap",
  "run",
];

const SHORTCUTS = [
  "lnk",
  "desktop",
  "webloc",
  "inetloc",
  "fileloc",
  "atloc",
  "nslloc",
  "ftploc",
  "afploc",
  "vncloc",
  "url",
];

const SCRIPTS_A_LAUNCHER_RUNS = [
  "sh",
  "bash",
  "zsh",
  "csh",
  "tcsh",
  "ksh",
  "fish",
  "pl",
  "py",
  "pyw",
  "pyc",
  "pyz",
  "pyzw",
  "jar",
  "jnlp",
  "class",
  "tcl",
];

const BUNDLE_EXTENSIONS: ReadonlySet<string> = new Set(MACOS_BUNDLES);

const PROGRAM_EXTENSIONS: ReadonlySet<string> = new Set([
  ...MACOS_BUNDLES,
  ...MACOS_PROGRAMS,
  ...WINDOWS_PROGRAMS,
  ...LINUX_PROGRAMS,
  ...SHORTCUTS,
  ...SCRIPTS_A_LAUNCHER_RUNS,
]);

const PROGRAM_FIRST_BYTES = [
  "\u007FELF",
  "\u00CF\u00FA\u00ED\u00FE",
  "\u00CE\u00FA\u00ED\u00FE",
  "\u00CA\u00FE\u00BA\u00BE",
  "MZ",
  "xar!",
  "!<arch>\ndebian",
  "\u00ED\u00AB\u00EE\u00DB",
];

const TRAILING_DOTS_AND_SPACES = /[. ]+$/u;

@Injectable()
export class ProgramFileDomainService {
  public isProgram({
    real,
    kind,
    isExecutable,
    firstBytes,
  }: InspectedPath): boolean {
    const extension = this.extensionOf(real);
    if (kind === "directory") {
      return BUNDLE_EXTENSIONS.has(extension);
    }
    return (
      isExecutable ||
      PROGRAM_EXTENSIONS.has(extension) ||
      PROGRAM_FIRST_BYTES.some((bytes) => firstBytes.startsWith(bytes))
    );
  }

  private extensionOf(path: string): string {
    const name = basename(path).replace(TRAILING_DOTS_AND_SPACES, "");
    return extname(name).slice(1).toLowerCase();
  }
}
