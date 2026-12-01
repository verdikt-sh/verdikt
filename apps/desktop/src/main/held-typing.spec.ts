import { describe, expect, it } from "vitest";

import { replayOf } from "./held-typing.js";
import type { KeyInput } from "./shortcut-matcher.js";

function keyInput(input: Partial<KeyInput> & { key: string }): KeyInput {
  return {
    type: "keyDown",
    code: "",
    meta: false,
    alt: false,
    shift: false,
    control: false,
    isAutoRepeat: false,
    isComposing: false,
    ...input,
  };
}

describe("replayOf", () => {
  it("replays a typed letter as its press, its character and its release", () => {
    expect([
      ...replayOf(keyInput({ key: "p" })),
      ...replayOf(keyInput({ key: "p", type: "keyUp" })),
    ]).toEqual([
      { type: "keyDown", keyCode: "p", modifiers: [] },
      { type: "char", keyCode: "p", modifiers: [] },
      { type: "keyUp", keyCode: "p", modifiers: [] },
    ]);
  });

  it("keeps the shift and the character it typed, and the option character", () => {
    expect(replayOf(keyInput({ key: "P", shift: true }))).toEqual([
      { type: "keyDown", keyCode: "P", modifiers: ["shift"] },
      { type: "char", keyCode: "P", modifiers: ["shift"] },
    ]);
    expect(replayOf(keyInput({ key: "π", alt: true }))).toEqual([
      { type: "keyDown", keyCode: "π", modifiers: ["alt"] },
      { type: "char", keyCode: "π", modifiers: ["alt"] },
    ]);
  });

  it("names a space, the arrows and a plus the way Electron sends them", () => {
    expect(replayOf(keyInput({ key: " " }))[0]?.keyCode).toBe("Space");
    expect(replayOf(keyInput({ key: " " }))[1]?.keyCode).toBe(" ");
    expect(replayOf(keyInput({ key: "ArrowDown" }))).toEqual([
      { type: "keyDown", keyCode: "Down", modifiers: [] },
    ]);
    expect(replayOf(keyInput({ key: "+" }))[0]?.keyCode).toBe("Plus");
  });

  it("types no character for a named key or a chord with ⌘ or control", () => {
    expect(replayOf(keyInput({ key: "Enter" }))).toEqual([
      { type: "keyDown", keyCode: "Enter", modifiers: [] },
    ]);
    expect(replayOf(keyInput({ key: "a", meta: true }))).toEqual([
      { type: "keyDown", keyCode: "a", modifiers: ["meta"] },
    ]);
    expect(
      replayOf(keyInput({ key: "a", control: true, isAutoRepeat: true })),
    ).toEqual([
      { type: "keyDown", keyCode: "a", modifiers: ["control", "isautorepeat"] },
    ]);
  });

  it("drops a modifier alone and a key it cannot name", () => {
    expect(replayOf(keyInput({ key: "Meta", type: "keyUp" }))).toEqual([]);
    expect(replayOf(keyInput({ key: "Shift", shift: true }))).toEqual([]);
    expect(replayOf(keyInput({ key: "Dead", alt: true }))).toEqual([]);
  });
});
