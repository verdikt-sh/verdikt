import xtermHeadless from "@xterm/headless";
import { afterEach, expect, it } from "vitest";

import { keepAlternateLeft } from "~/features/terminal/lib/alternate-left";

const { Terminal } = xtermHeadless;

const opened: { dispose(): void }[] = [];

afterEach(() => {
  for (const term of opened.splice(0)) term.dispose();
});

async function after(output: string) {
  const term = new Terminal({ cols: 40, rows: 6, allowProposedApi: true });
  const alternate = keepAlternateLeft(term);
  opened.push(alternate, term);
  const write = (text: string) =>
    new Promise<void>((resolve) => {
      term.write(text, resolve);
    });
  await write(output);
  return {
    putBack: async () => {
      const screen = alternate.takeLeft();
      if (screen !== null) await write(screen);
      return screen !== null;
    },
    rows: () =>
      Array.from({ length: term.buffer.active.length }, (_, row) =>
        (term.buffer.active.getLine(row)?.translateToString(true) ?? "").trim(),
      ).filter((row) => row !== ""),
  };
}

it("puts back what a program drew in the alternate screen it left to exit", async () => {
  const term = await after(
    "\u001B[?1049h\u001B[Hthe conversation\u001B[6;1H>\u001B[2;1H\u001B[?1049l",
  );
  expect(term.rows()).toEqual([]);

  await expect(term.putBack()).resolves.toBe(true);

  expect(term.rows()).toEqual(["the conversation", ">"]);
  await expect(term.putBack()).resolves.toBe(false);
});

it("keeps what the program said after it left the alternate screen, below it", async () => {
  const term = await after(
    "\u001B[?1049h\u001B[Hthe conversation\u001B[?1049lIt crashed",
  );

  await term.putBack();

  expect(term.rows()).toEqual(["the conversation", "It crashed"]);
});

it("leaves out how to resume the session, which Claude Code says as it exits", async () => {
  const term = await after(
    "\u001B[?1049h\u001B[Hthe conversation\u001B[?1049l\r\nResume this session with:\r\nclaude --resume 0190a4c0-0000-7000-9000-000000000001\r\n",
  );

  await term.putBack();

  expect(term.rows()).toEqual(["the conversation"]);
});

it("leaves a program that never entered the alternate screen, or is still in it, as it is", async () => {
  const inline = await after("all inline");
  const inside = await after(
    "\u001B[?1049h\u001B[Hone\u001B[?1049l\u001B[?1049h\u001B[Htwo",
  );

  await expect(inline.putBack()).resolves.toBe(false);
  await expect(inside.putBack()).resolves.toBe(false);
  expect(inside.rows()).toEqual(["two"]);
});
