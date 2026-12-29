import type { PtyTypingOutcome } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import {
  PAGE_PASTE_MAX_MS,
  PASTE_UNFINISHED_MAX_CHARS,
  PtyTypist,
} from "@repo/core/modules/pty/services/pty-runner/pty-typing.service";
import { Terminal } from "@xterm/headless";
import { describe, expect, it, vi } from "vitest";

const ON = "\u001B[?2004h";
const OFF = "\u001B[?2004l";
const OPEN = "\u001B[200~";
const CLOSE = "\u001B[201~";

function pasteOver(): { typist: PtyTypist; written: string[] } {
  const written: string[] = [];
  const typist = new PtyTypist({
    write: (text) => {
      written.push(text);
    },
  });
  return { typist, written };
}

function followed(...chunks: string[]): PtyTypist {
  const { typist } = pasteOver();
  for (const chunk of chunks) {
    typist.follow(chunk);
  }
  return typist;
}

function writtenTo(terminal: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => {
    terminal.write(text, resolve);
  });
}

function send(typist: PtyTypist, text: string): Promise<PtyTypingOutcome> {
  return typist.type({ kind: "message", text }, () => true);
}

describe("PtyTypist", () => {
  it("refuses a message before the program ever asked for bracketed paste, and writes nothing", async () => {
    const { typist, written } = pasteOver();
    typist.follow("$ ");

    await expect(send(typist, "hello")).resolves.toBe("not-ready");
    expect(written).toEqual([]);
  });

  it("writes the text in one bracketed frame, then Enter, once the program asked for it", async () => {
    const { typist, written } = pasteOver();
    typist.follow(`welcome${ON}> `);

    await expect(send(typist, "hello\nworld")).resolves.toBe("typed");
    expect(written).toEqual([`${OPEN}hello\nworld${CLOSE}`, "\r"]);
  });

  it("refuses again once the program turned bracketed paste off", async () => {
    const { typist, written } = pasteOver();
    typist.follow(ON);
    typist.follow(`${OFF}$ `);

    await expect(send(typist, "hello")).resolves.toBe("not-ready");
    expect(written).toEqual([]);
  });

  it("accepts again when the program asks once more after a Ctrl+C redraws its prompt", async () => {
    const typist = followed(ON, `^C${OFF}\r\n`, `${ON}> `);

    await expect(send(typist, "again")).resolves.toBe("typed");
  });

  it("reads the mode among other private modes of one sequence", async () => {
    await expect(send(followed("\u001B[?1004;2004h"), "a")).resolves.toBe(
      "typed",
    );
    await expect(send(followed(ON, "\u001B[?25;2004l"), "a")).resolves.toBe(
      "not-ready",
    );
    await expect(send(followed("\u001B[?20041h"), "a")).resolves.toBe(
      "not-ready",
    );
    await expect(send(followed("\u001B[2004h"), "a")).resolves.toBe(
      "not-ready",
    );
  });

  it("reads the 8-bit control sequence introducer", async () => {
    await expect(send(followed("\u009B?2004h"), "a")).resolves.toBe("typed");
    await expect(send(followed(`${ON}\u009B?2004l`), "a")).resolves.toBe(
      "not-ready",
    );
    await expect(send(followed(ON, "\u009B?2004l"), "a")).resolves.toBe(
      "not-ready",
    );
  });

  it("reads a sequence cut between two chunks, even inside its parameters", async () => {
    await expect(send(followed("text\u001B", "[?2004h"), "a")).resolves.toBe(
      "typed",
    );
    await expect(send(followed("\u001B[?20", "04h"), "a")).resolves.toBe(
      "typed",
    );
    await expect(
      send(followed("\u001B[?1004;", "2004", "h"), "a"),
    ).resolves.toBe("typed");
    await expect(send(followed("\u009B?2004", "h"), "a")).resolves.toBe(
      "typed",
    );
  });

  it("forgets an unfinished sequence longer than its limit", async () => {
    const long = `\u001B[?${"1;".repeat(PASTE_UNFINISHED_MAX_CHARS)}`;

    await expect(send(followed(long, "2004h"), "a")).resolves.toBe("not-ready");
  });

  it("ignores a sequence a cancel aborts, and other escapes", async () => {
    await expect(send(followed("\u001B[?2004\u0018h"), "a")).resolves.toBe(
      "not-ready",
    );
    await expect(
      send(followed("\u001B7\u001B\u001B[?2004h"), "a"),
    ).resolves.toBe("typed");
    await expect(send(followed(ON, "\u001B[?2004$p"), "a")).resolves.toBe(
      "typed",
    );
    await expect(
      send(followed(ON, "\u001B[0m\u001B[?2004m"), "a"),
    ).resolves.toBe("typed");
  });

  it("turns the mode off on a full reset and on a soft reset", async () => {
    await expect(send(followed(ON, "\u001Bc"), "a")).resolves.toBe("not-ready");
    await expect(send(followed(ON, "\u001B[!p"), "a")).resolves.toBe(
      "not-ready",
    );
    await expect(send(followed(ON, "\u001B", "c"), "a")).resolves.toBe(
      "not-ready",
    );
  });

  it("writes line ends as LF, never a CR inside the frame", async () => {
    const { typist, written } = pasteOver();
    typist.follow(ON);

    await send(typist, "one\r\ntwo\rthree\n");

    expect(written).toEqual([`${OPEN}one\ntwo\nthree\n${CLOSE}`, "\r"]);
    expect(written.slice(0, -1).join("")).not.toContain("\r");
  });

  it("refuses a text holding an escape or an 8-bit introducer, and writes nothing", async () => {
    const { typist, written } = pasteOver();
    typist.follow(ON);

    await expect(send(typist, `a${CLOSE}\r`)).resolves.toBe("unsafe");
    await expect(send(typist, "a\u009B201~")).resolves.toBe("unsafe");
    expect(written).toEqual([]);
  });

  it("keeps a text ending on a surrogate pair intact", async () => {
    const { typist, written } = pasteOver();
    typist.follow(ON);

    await send(typist, "note 😀");

    expect(written).toEqual([`${OPEN}note 😀${CLOSE}`, "\r"]);
  });

  it("sees the end of the page's paste wherever its marker is cut", async () => {
    for (let cut = 1; cut < CLOSE.length; cut += 1) {
      const typist = followed(ON);
      typist.followPage(`${OPEN}pasted`);
      typist.followPage(CLOSE.slice(0, cut));
      await expect(send(typist, "hello")).resolves.toBe("not-ready");

      typist.followPage(CLOSE.slice(cut));
      await expect(send(typist, "hello")).resolves.toBe("typed");
    }
  });

  it("types again after a paste of the page that never ends", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      const typist = followed(ON);
      typist.followPage(`${OPEN}pasted`);
      now.mockReturnValue(PAGE_PASTE_MAX_MS - 1);
      typist.followPage("more");
      await expect(send(typist, "hello")).resolves.toBe("not-ready");

      now.mockReturnValue(PAGE_PASTE_MAX_MS);
      await expect(send(typist, "hello")).resolves.toBe("typed");
    } finally {
      now.mockRestore();
    }
  });

  it("presses keys one by one, whether or not the program asked for bracketed paste", async () => {
    const { typist, written } = pasteOver();

    await expect(
      typist.type({ kind: "keys", keys: ["Down", "2", "Enter"] }, () => true),
    ).resolves.toBe("typed");

    expect(written).toEqual(["\u001B[B", "2", "\r"]);
  });

  it("stops pressing once the program no longer takes input", async () => {
    const { typist, written } = pasteOver();

    await expect(
      typist.type(
        { kind: "keys", keys: ["1", "Enter"] },
        () => written.length === 0,
      ),
    ).resolves.toBe("gone");

    expect(written).toEqual(["1"]);
  });

  describe("agrees with a real terminal on the mode", () => {
    it.each([
      { name: "never asked", chunks: ["$ "] },
      { name: "asked", chunks: [ON] },
      { name: "asked, then turned off", chunks: [ON, OFF] },
      { name: "asked again after a Ctrl+C", chunks: [ON, `^C${OFF}`, ON] },
      { name: "asked among other modes", chunks: ["\u001B[?1004;2004h"] },
      { name: "turned off among others", chunks: [ON, "\u001B[?25;2004l"] },
      { name: "a mode that only starts like it", chunks: ["\u001B[?20041h"] },
      { name: "a public mode of the same number", chunks: ["\u001B[2004h"] },
      { name: "an 8-bit introducer", chunks: ["\u009B?2004h"] },
      { name: "cut in its parameters", chunks: ["\u001B[?20", "04h"] },
      { name: "cut after the escape", chunks: ["\u001B", "[?2004h"] },
      { name: "a full reset", chunks: [ON, "\u001Bc"] },
      { name: "a soft reset", chunks: [ON, "\u001B[!p"] },
      { name: "both introducers", chunks: [`${ON}\u009B?2004l`] },
      { name: "other finals", chunks: [ON, "\u001B[0m\u001B[?2004m"] },
      { name: "a sequence a cancel aborts", chunks: ["\u001B[?2004\u0018h"] },
      { name: "another escape first", chunks: ["\u001B7\u001B\u001B[?2004h"] },
    ])("$name", async ({ chunks }) => {
      const terminal = new Terminal({ allowProposedApi: true });
      const typist = followed(...chunks);
      for (const chunk of chunks) {
        await writtenTo(terminal, chunk);
      }

      expect((await send(typist, "a")) === "typed").toBe(
        terminal.modes.bracketedPasteMode,
      );
      terminal.dispose();
    });
  });
});
