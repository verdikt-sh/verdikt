import { keysSaid, pressTyped } from "@repo/host/command/shortcut-keys";
import { chordOf } from "@repo/sdk/electron-bridge";
import { describe, expect, it } from "vitest";

function saidAgain(text: string): string | null {
  const press = pressTyped(text);
  return press && keysSaid({ ...chordOf(press, null), yieldsTo: [] }, "darwin");
}

describe("the keys of a shortcut as a person types them", () => {
  it.each([
    "cmd+k",
    "shift+cmd+k",
    "ctrl+tab",
    "alt+cmd+up",
    "cmd+,",
    "cmd+1",
    "cmd+f5",
  ])("reads %s and says it the same way", (text) => {
    expect(saidAgain(text)).toBe(text);
  });

  it("knows the other names of a modifier", () => {
    expect(saidAgain("Command+Option+K")).toBe("alt+cmd+k");
  });

  it.each(["", "cmd", "hyper+k", "cmd+kk"])("refuses %j", (text) => {
    expect(pressTyped(text)).toBeNull();
  });
});
