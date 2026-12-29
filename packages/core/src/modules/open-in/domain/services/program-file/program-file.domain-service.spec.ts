import type { InspectedPath } from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { ProgramFileDomainService } from "@repo/core/modules/open-in/domain/services/program-file/program-file.domain-service";
import { describe, expect, it } from "vitest";

function file(name: string, facts: Partial<InspectedPath> = {}): InspectedPath {
  return {
    real: `/code/platform/${name}`,
    kind: "file",
    isExecutable: false,
    firstBytes: "",
    ...facts,
  };
}

describe("ProgramFileDomainService", () => {
  const programs = new ProgramFileDomainService();

  it.each([
    ["ELF", "\u007FELF\u0002"],
    ["Mach-O of 64 bits", "\u00CF\u00FA\u00ED\u00FE"],
    ["Mach-O of 32 bits", "\u00CE\u00FA\u00ED\u00FE"],
    ["universal Mach-O", "\u00CA\u00FE\u00BA\u00BE"],
    ["Windows", "MZ\u0090"],
    ["macOS installer", "xar!\u0000"],
    ["Debian package", "!<arch>\ndebian-b"],
    ["RPM package", "\u00ED\u00AB\u00EE\u00DB"],
  ])("knows a %s by its first bytes", (_kind, firstBytes) => {
    expect(programs.isProgram(file("figures.dat", { firstBytes }))).toBe(true);
  });

  it.each([
    "export.zip",
    "report.pdf",
    "page.html",
    "figures.xlsx",
    "index.ts",
    "index.js",
    "app",
    ".exe-notes",
    "the.app.md",
    "archive.tar.gz",
    "...",
  ])("lets %s open", (name) => {
    expect(programs.isProgram(file(name))).toBe(false);
  });

  it.each([
    "disk.udif",
    "disk.toast",
    "disk.dvdr",
    "disk.dmgpart",
    "disk.asif",
    "team.configprofile",
    "team.provisionprofile",
    "docs.atloc",
    "docs.nslloc",
    "steps.wflow",
    "pane.sysprefex",
    "steps.caction",
    "words.osax",
    "phone.ipa",
    "window.tcl",
  ])("knows %s by its extension", (name) => {
    expect(programs.isProgram(file(name))).toBe(true);
  });

  it.each(["fix-the-login", "cal.com", "bun.sh", "x.run", "node.js"])(
    "lets the folder %s open",
    (name) => {
      expect(programs.isProgram(file(name, { kind: "directory" }))).toBe(false);
    },
  );

  it.each(["Tool.app", "steps.workflow", "disk.backupbundle", "Tool.APP"])(
    "knows the bundle %s, a folder the system opens as one thing",
    (name) => {
      expect(programs.isProgram(file(name, { kind: "directory" }))).toBe(true);
    },
  );
});
