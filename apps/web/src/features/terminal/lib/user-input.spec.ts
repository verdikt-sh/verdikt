import { Terminal } from "@xterm/xterm";
import { expect, it } from "vitest";

import { watchUserInput } from "~/features/terminal/lib/user-input";

it("tells what the user typed from what the terminal says by itself, each once", () => {
  const term = new Terminal();
  const userInput = watchUserInput(term);

  term.input("typed");
  expect([userInput.take(), userInput.take()]).toEqual([true, false]);
  term.input("answered", false);
  expect(userInput.take()).toBe(false);

  userInput.dispose();
  term.input("typed");
  expect(userInput.take()).toBe(false);
});

it("says so when an upgrade of xterm takes that knowledge away", () => {
  const term = Object.assign(new Terminal(), { _core: {} });

  expect(() => watchUserInput(term)).toThrow(
    "xterm no longer tells what the user typed",
  );
});
