import {
  PTY_SCREEN_PART_LINES,
  PTY_SCREEN_SCROLLBACK_LINES,
  type PtyScreen,
  type PtyScreenPort,
} from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";
import type { PtySize } from "@repo/core/modules/pty/adapters/pty/pty.port";
import { isResumeHint } from "@repo/sdk/terminal-channel";
import serializeAddon from "@xterm/addon-serialize";
import unicode11Addon from "@xterm/addon-unicode11";
import xtermHeadless from "@xterm/headless";

const { SerializeAddon } = serializeAddon;
const { Unicode11Addon } = unicode11Addon;
const { Terminal } = xtermHeadless;

type Terminal = InstanceType<typeof Terminal>;

const DEFAULT_BACKGROUND = 0;

const SGR_MOUSE = 1006;
const SGR_PIXEL_MOUSE = 1016;
const SHOW_CURSOR = 25;
const ALTERNATE_SCREENS: ReadonlySet<number> = new Set([47, 1047, 1049]);
const ENTER_ALTERNATE = "\u001B[?1049h\u001B[H";

type KeptModes = {
  sgrMouse: boolean;
  sgrPixelMouse: boolean;
  hiddenCursor: boolean;
};

const RESET_MODES: KeptModes = {
  sgrMouse: false,
  sgrPixelMouse: false,
  hiddenCursor: false,
};

function switchesScreen(params: readonly (number | number[])[]): boolean {
  return params.some(
    (mode) => typeof mode === "number" && ALTERNATE_SCREENS.has(mode),
  );
}

function freshScreenBelow(rows: number): string {
  const up = rows > 1 ? `\u001B[${String(rows - 1)}A` : "";
  return `\u001B[0m${"\r\n".repeat(rows)}${up}`;
}

class XtermPtyScreen implements PtyScreen {
  private readonly terminal: Terminal;
  private readonly serializer: InstanceType<typeof SerializeAddon> =
    new SerializeAddon();
  private disposed = false;
  private modes: KeptModes = { ...RESET_MODES };
  private left: string | null = null;

  public constructor(size: PtySize) {
    this.terminal = new Terminal({
      cols: size.cols,
      rows: size.rows,
      scrollback: PTY_SCREEN_SCROLLBACK_LINES,
      allowProposedApi: true,
    });
    this.terminal.loadAddon(this.serializer);
    this.terminal.loadAddon(new Unicode11Addon());
    this.terminal.unicode.activeVersion = "11";
    this.keepModes();
    this.keepAlternateLeft();
  }

  public write(text: string, parsed: () => void): void {
    if (!this.disposed) {
      this.terminal.write(text, parsed);
    }
  }

  public resize(size: PtySize): void {
    if (!this.disposed) {
      this.terminal.resize(size.cols, size.rows);
    }
  }

  public *snapshot(): Iterator<string, void> {
    if (this.isDisposed()) {
      return;
    }
    const { rows } = this.terminal;
    const length = this.terminal.buffer.normal.length;
    const lastStart = length - rows - 1;
    const size = Math.max(PTY_SCREEN_PART_LINES, rows + 1);
    let start = 0;
    let from = start + size;
    while (from <= lastStart) {
      const to = Math.min(lastStart, from + PTY_SCREEN_PART_LINES - 1);
      const cut = this.firstCut(from, to);
      if (cut === null) {
        from = to + 1;
        yield "";
      } else {
        const part = this.serializer.serialize({
          range: { start, end: cut - 1 },
          excludeAltBuffer: true,
          excludeModes: true,
        });
        yield start === 0 ? part : `${freshScreenBelow(rows)}${part}`;
        start = cut;
        from = start + size;
      }
      if (this.isDisposed()) {
        return;
      }
    }
    const rest = `${this.serializer.serialize({
      scrollback: length - start - rows,
    })}${this.keptModes()}`;
    yield start === 0 ? rest : `${freshScreenBelow(rows)}${rest}`;
  }

  public last(): string | null {
    if (this.isDisposed()) {
      return null;
    }
    const { active } = this.terminal.buffer;
    if (this.isBlank(active)) {
      return active.type === "normal" ? this.left : null;
    }
    if (active.type === "alternate") {
      return this.alternate();
    }
    if (this.left !== null && isResumeHint(this.lines(active))) {
      return this.left;
    }
    const shown = this.serializer.serialize({
      scrollback: 0,
      excludeModes: true,
    });
    return this.left === null ? shown : `${this.left}\r\n${shown}`;
  }

  public dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      this.terminal.dispose();
    }
  }

  private keepModes(): void {
    const { parser } = this.terminal;
    const set = (on: boolean) => (params: (number | number[])[]) => {
      for (const mode of params) {
        if (mode === SGR_MOUSE) this.modes.sgrMouse = on;
        if (mode === SGR_PIXEL_MOUSE) this.modes.sgrPixelMouse = on;
        if (mode === SHOW_CURSOR) this.modes.hiddenCursor = !on;
      }
      return false;
    };
    const reset = () => {
      this.modes = { ...RESET_MODES };
      return false;
    };
    parser.registerCsiHandler({ prefix: "?", final: "h" }, set(true));
    parser.registerCsiHandler({ prefix: "?", final: "l" }, set(false));
    parser.registerCsiHandler({ intermediates: "!", final: "p" }, reset);
    parser.registerEscHandler({ final: "c" }, reset);
  }

  private keepAlternateLeft(): void {
    const { parser, buffer } = this.terminal;
    parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
      if (switchesScreen(params)) this.left = null;
      return false;
    });
    parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
      const { active } = buffer;
      if (
        switchesScreen(params) &&
        active.type === "alternate" &&
        !this.isBlank(active)
      ) {
        const below = this.terminal.rows - 1 - active.cursorY;
        const toBottom = below > 0 ? `\u001B[${String(below)}B` : "";
        this.left = `${this.alternate()}\u001B[0m${toBottom}`;
      }
      return false;
    });
  }

  private alternate(): string {
    const whole = this.serializer.serialize({
      scrollback: 0,
      excludeModes: true,
    });
    return whole.slice(
      whole.lastIndexOf(ENTER_ALTERNATE) + ENTER_ALTERNATE.length,
    );
  }

  private *lines(buffer: Terminal["buffer"]["active"]) {
    for (let row = 0; row < this.terminal.rows; row += 1) {
      yield buffer.getLine(buffer.baseY + row);
    }
  }

  private isBlank(buffer: Terminal["buffer"]["active"]): boolean {
    for (const line of this.lines(buffer)) {
      if ((line?.translateToString(true) ?? "").trim() !== "") {
        return false;
      }
    }
    return true;
  }

  private keptModes(): string {
    const { sgrMouse, sgrPixelMouse, hiddenCursor } = this.modes;
    return [
      sgrMouse ? `\u001B[?${String(SGR_MOUSE)}h` : "",
      sgrPixelMouse ? `\u001B[?${String(SGR_PIXEL_MOUSE)}h` : "",
      hiddenCursor ? `\u001B[?${String(SHOW_CURSOR)}l` : "",
    ].join("");
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private firstCut(from: number, to: number): number | null {
    for (let line = from; line <= to; line += 1) {
      if (this.canStartAPart(line)) {
        return line;
      }
    }
    return null;
  }

  private canStartAPart(line: number): boolean {
    const buffer = this.terminal.buffer.normal;
    if (buffer.getLine(line)?.isWrapped !== false) {
      return false;
    }
    const lastOfFirstScreen = buffer
      .getLine(line + this.terminal.rows - 1)
      ?.getCell(this.terminal.cols - 1);
    return lastOfFirstScreen?.getBgColorMode() === DEFAULT_BACKGROUND;
  }
}

export class XtermPtyScreenAdapter implements PtyScreenPort {
  public open(size: PtySize): PtyScreen {
    return new XtermPtyScreen(size);
  }
}
