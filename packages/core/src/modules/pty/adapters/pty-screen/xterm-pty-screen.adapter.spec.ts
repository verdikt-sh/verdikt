import {
  PTY_SCREEN_PART_LINES,
  PTY_SCREEN_SCROLLBACK_LINES,
  type PtyScreen,
} from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";
import { XtermPtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/xterm-pty-screen.adapter";
import type { PtySize } from "@repo/core/modules/pty/adapters/pty/pty.port";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/headless";
import { afterEach, describe, expect, it, vi } from "vitest";

type Replica = { terminal: Terminal; serializer: SerializeAddon };

const SEEDS = [1, 2, 3, 4];
const GEOMETRIES: PtySize[] = [
  { cols: 80, rows: 24 },
  { cols: 120, rows: 40 },
  { cols: 200, rows: 60 },
];
const LCG_MULTIPLIER = 1_103_515_245;
const LCG_INCREMENT = 12_345;
const LCG_MODULUS = 2_147_483_648;

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    return state / LCG_MODULUS;
  };
}

function agentOutput({
  lines,
  cols,
  seed,
}: {
  lines: number;
  cols: number;
  seed: number;
}): string {
  const next = random(seed);
  const shapes = [
    (line: number) =>
      `\u001B[48;5;${String(17 + Math.floor(next() * 200))}m+ ${String(line)}${" ".repeat(cols)}\u001B[0m`,
    () => "\u001B[41mred then erased\u001B[K",
    () => `\u001B[48;2;30;60;90m${"wrapped ".repeat(Math.ceil(cols / 3))}`,
    () =>
      `\u001B[38;5;${String(Math.floor(next() * 255))}m✓ 日本語 😀\u001B[0m`,
    () => "",
    () => "\u001B[1;3;4mstyled\u001B[22;23;24m plain",
    () => "spinner\r\u001B[2Kdone",
    (line: number) =>
      `${"word ".repeat(Math.floor(next() * 30))}${String(line)}`,
  ];
  let text = "";
  for (let line = 0; line < lines; line += 1) {
    const shape = shapes[Math.floor(next() * shapes.length)] ?? (() => "");
    text += `${shape(line)}\r\n`;
  }
  return `${text}\u001B[33mthe pen stays yellow`;
}

function replica(size: PtySize): Replica {
  const terminal = new Terminal({
    cols: size.cols,
    rows: size.rows,
    scrollback: PTY_SCREEN_SCROLLBACK_LINES,
    allowProposedApi: true,
  });
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = "11";
  const serializer = new SerializeAddon();
  terminal.loadAddon(serializer);
  return { terminal, serializer };
}

function written(terminal: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => {
    terminal.write(text, resolve);
  });
}

function parsed(screen: PtyScreen, text: string): Promise<void> {
  return new Promise((resolve) => {
    screen.write(text, resolve);
  });
}

function parts(screen: PtyScreen): string[] {
  const taken: string[] = [];
  const iterator = screen.snapshot();
  for (let step = iterator.next(); step.done !== true; step = iterator.next()) {
    taken.push(step.value);
  }
  return taken;
}

function cells(terminal: Terminal): string[] {
  const rows: string[] = [];
  for (const buffer of [terminal.buffer.normal, terminal.buffer.alternate]) {
    const cell = buffer.getNullCell();
    for (let y = 0; y < buffer.length; y += 1) {
      const line = buffer.getLine(y);
      let row = line?.isWrapped === true ? "wrapped|" : "|";
      for (let x = 0; x < terminal.cols; x += 1) {
        line?.getCell(x, cell);
        row += [
          cell.getChars(),
          cell.getWidth(),
          cell.getFgColorMode(),
          cell.getFgColor(),
          cell.getBgColorMode(),
          cell.getBgColor(),
          cell.isBold(),
          cell.isItalic(),
          cell.isUnderline(),
        ].join(",");
      }
      rows.push(row);
    }
  }
  const active = terminal.buffer.active;
  rows.push(
    `${active.type} ${String(active.cursorX)},${String(active.cursorY)}`,
  );
  return rows;
}

async function restored(text: string[], size: PtySize): Promise<Terminal> {
  const { terminal } = replica(size);
  for (const part of text) {
    await written(terminal, part);
  }
  await written(terminal, "after");
  return terminal;
}

async function modeOf(terminal: Terminal, mode: number): Promise<string> {
  const answers: string[] = [];
  const listening = terminal.onData((data) => answers.push(data));
  await written(terminal, `\u001B[?${String(mode)}$p`);
  listening.dispose();
  return answers.join("");
}

describe("XtermPtyScreenAdapter", () => {
  const opened: { dispose(): void }[] = [];

  function open(size: PtySize): PtyScreen {
    const screen = new XtermPtyScreenAdapter().open(size);
    opened.push(screen);
    return screen;
  }

  afterEach(() => {
    for (const screen of opened.splice(0)) {
      screen.dispose();
    }
  });

  describe.each(GEOMETRIES)("at $cols x $rows", (size) => {
    it.each(SEEDS)(
      "restores, part after part, the screen a whole serialize restores (seed %i)",
      async (seed) => {
        const screen = open(size);
        const source = replica(size);
        opened.push(source.terminal);
        const text = agentOutput({
          lines: PTY_SCREEN_SCROLLBACK_LINES + 1500,
          cols: size.cols,
          seed,
        });
        await parsed(screen, text);
        await written(source.terminal, text);

        const inParts = await restored(parts(screen), size);
        const whole = await restored([source.serializer.serialize()], size);
        opened.push(inParts, whole);

        expect(cells(inParts)).toEqual(cells(whole));
      },
    );
  });

  it("restores the alternate screen and the cursor after the parts of the normal one", async () => {
    const size = { cols: 80, rows: 24 };
    const screen = open(size);
    const source = replica(size);
    opened.push(source.terminal);
    const text = `${agentOutput({ lines: 1500, cols: size.cols, seed: 7 })}\u001B[?1049h\u001B[H\u001B[44malt\u001B[5;5Hhere\u001B[0m`;
    await parsed(screen, text);
    await written(source.terminal, text);

    const inParts = await restored(parts(screen), size);
    const whole = await restored([source.serializer.serialize()], size);
    opened.push(inParts, whole);

    expect(inParts.buffer.active.type).toBe("alternate");
    expect(cells(inParts)).toEqual(cells(whole));
  });

  async function shownBy(last: string | null): Promise<string[]> {
    const { terminal } = replica({ cols: 40, rows: 10 });
    opened.push(terminal);
    await written(terminal, last ?? "");
    const { active } = terminal.buffer;
    return Array.from({ length: active.length }, (_, row) =>
      (active.getLine(row)?.translateToString(true) ?? "").trimEnd(),
    ).filter((row) => row !== "");
  }

  describe("giving the last screen", () => {
    const size = { cols: 40, rows: 6 };

    it("gives what a program drew in the alternate screen, and not the screen behind it", async () => {
      const screen = open(size);
      await parsed(screen, "behind\u001B[?1049h\u001B[Hthe conversation");

      expect(await shownBy(screen.last())).toEqual(["the conversation"]);
    });

    it("gives what a program drew in the alternate screen once it left it to exit", async () => {
      const screen = open(size);
      await parsed(
        screen,
        "\u001B[?1049h\u001B[Hthe conversation\u001B[6;1H> \u001B[2;1H\u001B[?1006l\u001B[?1049l\u001B[?25h",
      );

      expect(await shownBy(screen.last())).toEqual(["the conversation", ">"]);
    });

    it("gives what a program said after leaving the alternate screen below what it drew there", async () => {
      const screen = open(size);
      await parsed(
        screen,
        "\u001B[?1049h\u001B[Hthe conversation\u001B[?1049lIt crashed",
      );

      expect(await shownBy(screen.last())).toEqual([
        "the conversation",
        "It crashed",
      ]);
    });

    it("leaves out how to resume the session, which Claude Code says as it exits", async () => {
      const screen = open(size);
      await parsed(
        screen,
        "\u001B[?1049h\u001B[Hthe conversation\u001B[?1049l\r\nResume this session with:\r\nclaude --resume 0190a4c0-0000-7000-9000-000000000001\r\n",
      );

      expect(await shownBy(screen.last())).toEqual(["the conversation"]);
    });

    it("forgets the alternate screen left before once the program enters it again", async () => {
      const screen = open(size);
      await parsed(
        screen,
        "\u001B[?1049h\u001B[Hone\u001B[?1049l\u001B[?1049h\u001B[H\u001B[2Jtwo",
      );

      expect(await shownBy(screen.last())).toEqual(["two"]);
    });

    it("gives nothing while the program showed nothing", async () => {
      const screen = open(size);
      await parsed(screen, "\u001B[?25l\r\n  ");

      expect(screen.last()).toBeNull();
    });
  });

  it("counts wide characters, emoji and ZWJ sequences as the page does, so its snapshot replays to the same cells and cursor", async () => {
    const size = { cols: 20, rows: 6 };
    const screen = open(size);
    const text = `日本語の端末\r\n😀 wide 👍🏽 ok\r\n👩‍💻 then ✓ and ⚡\r\n${"😀".repeat(15)}\r\n🧑‍🤝‍🧑 末尾 ${"⚡".repeat(12)} 中\u001B[2;1H⚡⚡⚡ ✓\u001B[2;5Hx\u001B[3;1H😀😀 wide\u001B[3;3Hy`;
    await parsed(screen, text);

    const replayed = await restored(parts(screen), size);
    const page = replica(size).terminal;
    await written(page, `${text}after`);
    opened.push(replayed, page);

    expect(cells(replayed)).toEqual(cells(page));
  });

  it("serializes at its new size once resized", async () => {
    const size = { cols: 80, rows: 24 };
    const larger = { cols: 120, rows: 30 };
    const screen = open(size);
    const source = replica(size);
    opened.push(source.terminal);
    const text = agentOutput({ lines: 1000, cols: size.cols, seed: 9 });
    await parsed(screen, text);
    await written(source.terminal, text);

    screen.resize(larger);
    source.terminal.resize(larger.cols, larger.rows);
    const inParts = await restored(parts(screen), larger);
    const whole = await restored([source.serializer.serialize()], larger);
    opened.push(inParts, whole);

    expect(inParts.cols).toBe(larger.cols);
    expect(cells(inParts)).toEqual(cells(whole));
  });

  it("stops a snapshot disposed before or between its parts without touching its terminal again", async () => {
    const text = agentOutput({ lines: 3000, cols: 80, seed: 5 });
    const unstarted = open({ cols: 80, rows: 24 });
    const started = open({ cols: 80, rows: 24 });
    await parsed(unstarted, text);
    await parsed(started, text);
    const complaints = [vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const waiting = unstarted.snapshot();
    const running = started.snapshot();
    running.next();

    unstarted.dispose();
    started.dispose();

    expect(waiting.next().done).toBe(true);
    expect(running.next().done).toBe(true);
    for (const complaint of complaints) {
      expect(complaint).not.toHaveBeenCalled();
      complaint.mockRestore();
    }
  });

  it("looks for a cut a few hundred lines per turn when no line can start a part, then restores the whole screen at once", async () => {
    const size = { cols: 200, rows: 50 };
    const screen = open(size);
    const source = replica(size);
    opened.push(source.terminal);
    const text = `\u001B[44m${"coloured ".repeat(PTY_SCREEN_SCROLLBACK_LINES * 25)}`;
    await parsed(screen, text);
    await written(source.terminal, text);

    const taken = parts(screen);
    const inParts = await restored(taken, size);
    const whole = await restored([source.serializer.serialize()], size);
    opened.push(inParts, whole);

    expect(taken.length).toBeGreaterThanOrEqual(
      PTY_SCREEN_SCROLLBACK_LINES / PTY_SCREEN_PART_LINES - 1,
    );
    expect(taken.slice(0, -1).every((part) => part === "")).toBe(true);
    expect(cells(inParts)).toEqual(cells(whole));
  });

  describe("restores the modes the serializer leaves out", () => {
    const size = { cols: 40, rows: 10 };

    async function restoredModes(text: string): Promise<string[]> {
      const screen = open(size);
      await parsed(screen, text);
      const terminal = await restored(parts(screen), size);
      opened.push(terminal);
      return [
        await modeOf(terminal, 1000),
        await modeOf(terminal, 1006),
        await modeOf(terminal, 1016),
        await modeOf(terminal, 25),
      ];
    }

    it("puts back SGR mouse reports, pixel ones and a hidden cursor", async () => {
      expect(
        await restoredModes("\u001B[?1000h\u001B[?1006h\u001B[?25lfull screen"),
      ).toEqual([
        "\u001B[?1000;1$y",
        "\u001B[?1006;1$y",
        "\u001B[?1016;2$y",
        "\u001B[?25;2$y",
      ]);
      expect(await restoredModes("\u001B[?1003h\u001B[?1016h")).toEqual([
        "\u001B[?1000;2$y",
        "\u001B[?1006;2$y",
        "\u001B[?1016;1$y",
        "\u001B[?25;1$y",
      ]);
    });

    it("forgets them once the program turns them off or resets the terminal", async () => {
      const off = [
        "\u001B[?1000;2$y",
        "\u001B[?1006;2$y",
        "\u001B[?1016;2$y",
        "\u001B[?25;1$y",
      ];
      expect(
        await restoredModes(
          "\u001B[?1000;1006h\u001B[?25l\u001B[?1000;1006l\u001B[?25h",
        ),
      ).toEqual(off);
      expect(
        await restoredModes("\u001B[?1006h\u001B[?25l\u001Bcafter"),
      ).toEqual(off);
      expect(
        await restoredModes("\u001B[?1006h\u001B[?25l\u001B[!pafter"),
      ).toEqual(off);
    });
  });
});
