import {
  installedText,
  statusText,
} from "@repo/host/command/command-line-text";
import type { CommandInstall } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const INSTALL: CommandInstall = {
  name: "verdikt",
  state: "installed",
  file: "/home/ada/.local/bin/verdikt",
  onPath: true,
  pathLine: null,
};
const LINE = 'export PATH="$HOME/.local/bin:$PATH"';

describe("what the command says of its own install", () => {
  it.each([
    ["absent", "Install it with: verdikt command-line install"],
    ["installed", "is installed: /home/ada/.local/bin/verdikt"],
    ["moved", "Repair it with: verdikt command-line install"],
    ["in-the-way", "Verdikt leaves it alone"],
  ] as const)("says what to do when it is %s", (state, said) => {
    expect(statusText({ ...INSTALL, state })).toContain(said);
  });

  it("gives the line of the startup file only when the terminal does not look there", () => {
    expect(installedText(INSTALL)).not.toContain("PATH");
    expect(
      installedText({ ...INSTALL, onPath: false, pathLine: LINE }),
    ).toContain(LINE);
  });
});
