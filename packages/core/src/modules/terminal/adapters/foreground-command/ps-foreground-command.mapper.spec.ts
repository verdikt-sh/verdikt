import {
  foregroundCommandsIn,
  heldTerminalsIn,
} from "@repo/core/modules/terminal/adapters/foreground-command/ps-foreground-command.mapper";
import { describe, expect, it } from "vitest";

describe("what holds the foreground of a shell, read from ps", () => {
  it("leaves out a shell that waits at its prompt, and one ps knows no terminal of", () => {
    expect(
      heldTerminalsIn(
        ["ttys001   400   400", "ttys002   500   612", "??   700   0", ""].join(
          "\n",
        ),
      ),
    ).toEqual([{ tty: "ttys002", foreground: 612 }]);
  });

  it("names the command with its arguments, the first of a pipe", () => {
    const listed = [
      "  500   500 -zsh",
      "  612   612 tail -f README.md",
      "  613   612 grep x",
      "  590   590 /usr/libexec/helper",
    ].join("\n");

    expect(
      foregroundCommandsIn(listed, [{ tty: "ttys002", foreground: 612 }]),
    ).toEqual(["tail -f README.md"]);
  });

  it("names what is left of a pipe whose first command ended", () => {
    expect(
      foregroundCommandsIn("  613   612 tail -f log\n", [
        { tty: "ttys002", foreground: 612 },
      ]),
    ).toEqual(["tail -f log"]);
  });

  it.each([
    ["-zsh", []],
    ["/bin/bash -l", []],
    ["bash ./scripts/watch.sh", ["bash ./scripts/watch.sh"]],
    ["fish", []],
  ])(
    "leaves out another shell that waits, not a script: %s",
    (command, expected) => {
      expect(
        foregroundCommandsIn(`612 612 ${command}`, [
          { tty: "ttys002", foreground: 612 },
        ]),
      ).toEqual(expected);
    },
  );
});
