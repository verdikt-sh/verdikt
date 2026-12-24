import {
  PTY_SCREEN_PART_LINES,
  PTY_SCREEN_SCROLLBACK_LINES,
  type PtyScreen,
  type PtyScreenPort,
} from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";
import type { PtySize } from "@repo/core/modules/pty/adapters/pty/pty.port";

const LINE_BREAK = "\n";

export class FakePtyScreen implements PtyScreen {
  public size: PtySize;
  public disposed = false;
  public parseLater = false;
  public readonly unparsed: (() => void)[] = [];
  private lines: string[] = [""];

  public constructor(size: PtySize) {
    this.size = size;
  }

  public write(text: string, parsed: () => void): void {
    if (this.disposed) {
      return;
    }
    const [first = "", ...rest] = text.split(LINE_BREAK);
    this.lines[this.lines.length - 1] += first;
    this.lines.push(...rest);
    const kept = PTY_SCREEN_SCROLLBACK_LINES + this.size.rows;
    if (this.lines.length > kept) {
      this.lines = this.lines.slice(-kept);
    }
    if (this.parseLater) {
      this.unparsed.push(parsed);
    } else {
      setImmediate(parsed);
    }
  }

  public parseAll(): void {
    this.parseLater = false;
    for (const parsed of this.unparsed.splice(0)) {
      parsed();
    }
  }

  public text(): string {
    return this.lines.join(LINE_BREAK);
  }

  public resize(size: PtySize): void {
    if (!this.disposed) {
      this.size = size;
    }
  }

  public *snapshot(): Iterator<string, void> {
    for (
      let start = 0;
      start < this.lines.length;
      start += PTY_SCREEN_PART_LINES
    ) {
      const end = start + PTY_SCREEN_PART_LINES;
      const part = this.lines.slice(start, end).join(LINE_BREAK);
      yield end < this.lines.length ? `${part}${LINE_BREAK}` : part;
    }
  }

  public last(): string | null {
    const shown = this.lines.slice(-this.size.rows).join(LINE_BREAK);
    return shown.trim() === "" ? null : shown;
  }

  public dispose(): void {
    this.disposed = true;
  }
}

export class FakePtyScreenAdapter implements PtyScreenPort {
  public readonly opened: FakePtyScreen[] = [];

  public open(size: PtySize): FakePtyScreen {
    const screen = new FakePtyScreen(size);
    this.opened.push(screen);
    return screen;
  }
}
