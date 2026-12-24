import {
  ESCAPE_TAIL_MAX_CHARS,
  escapeTail,
} from "@repo/core/libs/process/escape-tail";
import { Terminal } from "@xterm/headless";
import { describe, expect, it } from "vitest";

function written(terminal: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => {
    terminal.write(text, resolve);
  });
}

describe("escapeTail", () => {
  it("gives back a colour sequence cut before its final byte", () => {
    expect(escapeTail("\u001B[0m     \u001B[38;5;3")).toBe("\u001B[38;5;3");
  });

  it("gives nothing for plain text, or text whose sequences all ended", () => {
    expect(escapeTail("hello\r\n")).toBe("");
    expect(escapeTail("\u001B[38;5;34m✓\u001B[0m done")).toBe("");
    expect(escapeTail("")).toBe("");
  });

  it("gives back a lone escape, and an escape with only its intermediates", () => {
    expect(escapeTail("text\u001B")).toBe("\u001B");
    expect(escapeTail("text\u001B(")).toBe("\u001B(");
    expect(escapeTail("text\u001B(B")).toBe("");
    expect(escapeTail("text\u001B7")).toBe("");
  });

  it("gives back a title or a link that has not reached its terminator", () => {
    expect(escapeTail("a\u001B]0;my ti")).toBe("\u001B]0;my ti");
    expect(escapeTail("a\u001B]0;title\u0007b")).toBe("");
    expect(escapeTail("a\u001B]8;;https://x\u001B\\link")).toBe("");
    expect(escapeTail("a\u001B]0;title\u001B")).toBe("\u001B]0;title\u001B");
  });

  it("gives back a device control string that has not reached its terminator", () => {
    expect(escapeTail("dcs \u001BP1$r")).toBe("\u001BP1$r");
    expect(escapeTail("dcs \u001BP1$r0m\u001B\\")).toBe("");
    expect(escapeTail("apc \u001B_payload")).toBe("\u001B_payload");
  });

  it("knows the single-character introducers a program can send as UTF-8", () => {
    expect(escapeTail("a\u009B38;5")).toBe("\u009B38;5");
    expect(escapeTail("a\u009B38;5m")).toBe("");
    expect(escapeTail("a\u009D0;t")).toBe("\u009D0;t");
    expect(escapeTail("a\u009D0;t\u009C")).toBe("");
  });

  it("keeps a sequence cut across several outputs whole", () => {
    let tail = escapeTail("x\u001B");
    tail = escapeTail(`${tail}[38;`);
    tail = escapeTail(`${tail}2;156`);

    expect(tail).toBe("\u001B[38;2;156");
    expect(escapeTail(`${tail};220;254m`)).toBe("");
  });

  it("keeps only the introducer of a string too long to repeat", () => {
    const payload = "q".repeat(ESCAPE_TAIL_MAX_CHARS);

    expect(escapeTail(`\u001BP${payload}`)).toBe("\u001BP");
    expect(escapeTail(`\u001B]${payload}`)).toBe("\u001B]");
  });

  it("keeps the escape that starts the terminator of a string too long to repeat, so the next output ends it", async () => {
    const clipboard = `\u001B]52;c;${"QUJD".repeat(ESCAPE_TAIL_MAX_CHARS)}\u001B`;
    const tail = escapeTail(`before${clipboard}`);
    const terminal = new Terminal({
      cols: 40,
      rows: 4,
      allowProposedApi: true,
    });

    await written(terminal, `${tail}\\shown`);

    expect(tail).toBe("\u001B]\u001B");
    expect(escapeTail(`${tail}\\shown`)).toBe("");
    expect(terminal.buffer.active.getLine(0)?.translateToString(true)).toBe(
      "shown",
    );
    terminal.dispose();
  });

  it.each([
    ["CAN", "\u0018"],
    ["SUB", "\u001A"],
  ])("gives nothing once %s cancelled a sequence", (_name, cancel) => {
    expect(escapeTail(`a\u001B]0;my ti${cancel}shown`)).toBe("");
    expect(escapeTail(`a\u001B[38;5${cancel}12`)).toBe("");
    expect(
      escapeTail(`\u001BP${cancel}${"q".repeat(ESCAPE_TAIL_MAX_CHARS)}`),
    ).toBe("");
  });

  it("goes on with a device control string past a bell, which ends only a title", () => {
    expect(escapeTail("a\u001BPtmux;\u0007rest")).toBe(
      "\u001BPtmux;\u0007rest",
    );
    expect(escapeTail("a\u0090q\u0007rest")).toBe("\u0090q\u0007rest");
    expect(escapeTail("a\u009D0;t\u0007rest")).toBe("");
  });

  it.each(["\u0090", "\u0098", "\u009E", "\u009F", "\u001BX", "\u001B^"])(
    "gives back a string opened by %j until its terminator",
    (opening) => {
      expect(escapeTail(`a${opening}payload`)).toBe(`${opening}payload`);
      expect(escapeTail(`a${opening}payload\u009Cb`)).toBe("");
    },
  );

  it("keeps a tail as long as its limit, and only the escape of one longer", () => {
    const title = `\u001B]${"q".repeat(ESCAPE_TAIL_MAX_CHARS - 2)}`;
    const spaces = " ".repeat(ESCAPE_TAIL_MAX_CHARS);

    expect(escapeTail(title)).toBe(title);
    expect(escapeTail(`${title}q`)).toBe("\u001B]");
    expect(escapeTail(`\u001B${spaces}`)).toBe("\u001B");
    expect(escapeTail(`\u009D${spaces}`)).toBe("\u009D");
  });

  it("ends a sequence on the first and the last byte that may end it", () => {
    expect(escapeTail("\u001B[1@")).toBe("");
    expect(escapeTail("\u001B[1~")).toBe("");
    expect(escapeTail("\u001B[1?")).toBe("\u001B[1?");
    expect(escapeTail("\u001B /")).toBe("\u001B /");
    expect(escapeTail("\u001B 0")).toBe("");
  });

  it.each([
    ["a string terminator", "\u009C"],
    ["the first C1 control", "\u0080"],
    ["another C1 control", "\u0085"],
  ])(
    "gives nothing once %s, sent as one character, ended a sequence",
    (_name, control) => {
      expect(escapeTail(`a\u009B${control}1`)).toBe("");
      expect(escapeTail(`a\u001B[38;5${control}12`)).toBe("");
      expect(escapeTail(`a\u001B]0;my ti${control}shown`)).toBe("");
      expect(escapeTail(`a\u001BP1$r${control}shown`)).toBe("");
    },
  );

  it("gives nothing once a character outside ASCII broke a sequence off", () => {
    expect(escapeTail("a\u001B[38;5é12")).toBe("");
  });

  it("goes on with a title past a character outside ASCII", () => {
    expect(escapeTail("a\u001B]0;Issue n°\u00A0é")).toBe(
      "\u001B]0;Issue n°\u00A0é",
    );
  });

  it("goes on with an escape past a control the terminal runs inside it, and leaves the control out", () => {
    expect(escapeTail("a\u001B\u0007")).toBe("\u001B");
    expect(escapeTail("a\u001B(\u0007")).toBe("\u001B(");
    expect(escapeTail("a\u001B((\n\u007F")).toBe("\u001B((");
    expect(escapeTail("a\u001B((\u0007B")).toBe("");
    expect(escapeTail("a\u001B((\u0007\u0018")).toBe("");
  });

  it("reads what an escape opens past a control the terminal runs inside it", () => {
    expect(escapeTail("a\u001B\u0007[1;\n3")).toBe("\u001B[1;3");
    expect(escapeTail("a\u001B\u0007[1;3m")).toBe("");
    expect(escapeTail("a\u001B\u0007]0;t")).toBe("\u001B]0;t");
    expect(escapeTail("a\u001B\u0007]0;t\u0007b")).toBe("");
    expect(escapeTail("a\u001B\u0007Ptmux;\u0007b")).toBe(
      "\u001BPtmux;\u0007b",
    );
  });

  it.each([
    { name: "an escape", before: "a\u001B((\n", after: "Bq" },
    { name: "a colour", before: "a\u001B[1\n", after: "mq" },
    {
      name: "a colour, before its opening,",
      before: "a\u001B\n",
      after: "[1mq",
    },
  ])(
    "moves the cursor once for a line feed inside $name cut in two",
    async ({ before, after }) => {
      const terminal = new Terminal({
        cols: 40,
        rows: 4,
        allowProposedApi: true,
      });

      await written(terminal, "a\n");
      await written(terminal, `${escapeTail(before)}${after}`);

      const { active } = terminal.buffer;
      expect(active.cursorY).toBe(1);
      expect(active.getLine(1)?.translateToString(true)).toBe(" q");
      terminal.dispose();
    },
  );

  it("prints once what follows a sequence that a string terminator ended", async () => {
    const terminal = new Terminal({
      cols: 40,
      rows: 4,
      allowProposedApi: true,
    });
    const shown = "\u009B\u009C1";

    await written(terminal, `${shown}${escapeTail(shown)}mq`);

    expect(terminal.buffer.active.getLine(0)?.translateToString(true)).toBe(
      "1mq",
    );
    terminal.dispose();
  });
});
