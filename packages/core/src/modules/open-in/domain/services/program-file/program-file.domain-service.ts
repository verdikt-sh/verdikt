import { basename, extname } from "node:path";

import { Injectable } from "@nestjs/common";
import type { InspectedPath } from "@repo/core/modules/open-in/domain/open-in/open-in.types";

const MACOS_PROGRAMS = [
  "app",
  "command",
  "tool",
  "terminal",
  "pkg",
  "mpkg",
  "dmg",
  "iso",
  "img",
  "cdr",
  "sparseimage",
  "sparsebundle",
  "workflow",
  "action",
  "shortcut",
  "scpt",
  "scptd",
  "prefpane",
  "saver",
  "service",
  "kext",
  "mobileconfig",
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
];

const PROGRAM_EXTENSIONS: ReadonlySet<string> = new Set([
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
  public isProgram({ real, isExecutable, firstBytes }: InspectedPath): boolean {
    return (
      isExecutable ||
      PROGRAM_EXTENSIONS.has(this.extensionOf(real)) ||
      PROGRAM_FIRST_BYTES.some((bytes) => firstBytes.startsWith(bytes))
    );
  }

  private extensionOf(path: string): string {
    const name = basename(path).replace(TRAILING_DOTS_AND_SPACES, "");
    return extname(name).slice(1).toLowerCase();
  }
}
