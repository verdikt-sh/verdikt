import type { PtySize } from "@repo/core/modules/pty/adapters/pty/pty.port";

export const PTY_SCREEN_PORT = Symbol("PTY_SCREEN_PORT");

export const PTY_SCREEN_SCROLLBACK_LINES = 5000;

export const PTY_SCREEN_PART_LINES = 500;

export interface PtyScreen {
  write(text: string, parsed: () => void): void;
  resize(size: PtySize): void;
  snapshot(): Iterator<string, void>;
  last(): string | null;
  dispose(): void;
}

export interface PtyScreenPort {
  open(size: PtySize): PtyScreen;
}
