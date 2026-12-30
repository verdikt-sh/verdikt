import { setTimeout as pause } from "node:timers/promises";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  PtyProcessToHost,
  PtyTypingRequest,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-process.schema";
import type {
  PtyKey,
  PtyTyping,
  PtyTypingOutcome,
  SpawnedPty,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import type { Pty } from "@repo/core/modules/pty/adapters/pty/pty.port";

export const PASTE_UNFINISHED_MAX_CHARS = 256;
export const BETWEEN_KEYS_MS = 60;
export const PAGE_PASTE_MAX_MS = 2000;

const BRACKETED_PASTE_MODE = 2004;
const ESCAPE = "\u001B";
const C1_CSI = "\u009B";
const ESC_CSI = "[";
const FULL_RESET = "c";
const PRIVATE_MARKER = "?";
const PARAMETER_SEPARATOR = ";";
const SOFT_RESET = { intermediates: "!", final: "p" };
const SET_FINAL = "h";
const RESET_FINAL = "l";
const PARAMETERS = { first: 0x30, last: 0x3f };
const INTERMEDIATES = { first: 0x20, last: 0x2f };
const FINALS = { first: 0x40, last: 0x7e };
const FRAME_OPEN = `${ESCAPE}[200~`;
const FRAME_CLOSE = `${ESCAPE}[201~`;
const LINE_ENDS = /\r\n?/gu;
const ENTER = "\r";

const KEY_SEQUENCES: Readonly<Record<PtyKey, string>> = {
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
  "9": "9",
  Enter: ENTER,
  Escape: ESCAPE,
  Tab: "\t",
  "Shift+Tab": `${ESCAPE}[Z`,
  Space: " ",
  Up: `${ESCAPE}[A`,
  Down: `${ESCAPE}[B`,
  Right: `${ESCAPE}[C`,
  Left: `${ESCAPE}[D`,
};

type ModeChange = boolean | null;

interface CharRange {
  first: number;
  last: number;
}

interface ControlSequence {
  parameters: string;
  intermediates: string;
  final: string;
}

interface Reading {
  change: ModeChange;
  next: number | null;
}

function skipped(
  text: string,
  { from, range }: { from: number; range: CharRange },
): number {
  let index = from;
  while (
    index < text.length &&
    text.charCodeAt(index) >= range.first &&
    text.charCodeAt(index) <= range.last
  ) {
    index += 1;
  }
  return index;
}

function namesTheMode(parameters: string): boolean {
  return parameters
    .slice(PRIVATE_MARKER.length)
    .split(PARAMETER_SEPARATOR)
    .some((parameter) => Number(parameter) === BRACKETED_PASTE_MODE);
}

function modeChangeOf({
  parameters,
  intermediates,
  final,
}: ControlSequence): ModeChange {
  if (
    intermediates === SOFT_RESET.intermediates &&
    final === SOFT_RESET.final
  ) {
    return false;
  }
  if (
    intermediates !== "" ||
    (final !== SET_FINAL && final !== RESET_FINAL) ||
    !parameters.startsWith(PRIVATE_MARKER) ||
    !namesTheMode(parameters)
  ) {
    return null;
  }
  return final === SET_FINAL;
}

function controlSequenceAt(text: string, body: number): Reading {
  const parametersEnd = skipped(text, { from: body, range: PARAMETERS });
  const finalAt = skipped(text, {
    from: parametersEnd,
    range: INTERMEDIATES,
  });
  if (finalAt === text.length) {
    return { change: null, next: null };
  }
  const final = text.charCodeAt(finalAt);
  if (final < FINALS.first || final > FINALS.last) {
    return { change: null, next: finalAt };
  }
  return {
    change: modeChangeOf({
      parameters: text.slice(body, parametersEnd),
      intermediates: text.slice(parametersEnd, finalAt),
      final: text.charAt(finalAt),
    }),
    next: finalAt + 1,
  };
}

function readingAt(text: string, at: number): Reading {
  if (text.charAt(at) === C1_CSI) {
    return controlSequenceAt(text, at + 1);
  }
  const next = text.charAt(at + 1);
  if (next === "") {
    return { change: null, next: null };
  }
  if (next === ESC_CSI) {
    return controlSequenceAt(text, at + 2);
  }
  return { change: next === FULL_RESET ? false : null, next: at + 1 };
}

function introducerFrom(text: string, from: number): number {
  const escape = text.indexOf(ESCAPE, from);
  const c1 = text.indexOf(C1_CSI, from);
  if (escape === -1 || c1 === -1) {
    return Math.max(escape, c1);
  }
  return Math.min(escape, c1);
}

export class PtyTypist {
  private bracketed = false;
  private unfinished = "";
  private pageTail = "";
  private pagePastesSince: number | null = null;

  public constructor(private readonly pty: Pick<Pty, "write">) {}

  public followPage(frame: string): void {
    const text = `${this.pageTail}${frame}`;
    const opened = text.lastIndexOf(FRAME_OPEN);
    const closed = text.lastIndexOf(FRAME_CLOSE);
    if (opened !== closed) {
      this.pagePastesSince = opened > closed ? performance.now() : null;
    }
    this.pageTail = text.slice(1 - FRAME_CLOSE.length);
  }

  public follow(chunk: string): void {
    const text = `${this.unfinished}${chunk}`;
    this.unfinished = "";
    let at = introducerFrom(text, 0);
    while (at !== -1) {
      const { change, next } = readingAt(text, at);
      if (next === null) {
        this.keep(text.slice(at));
        return;
      }
      if (change !== null) {
        this.bracketed = change;
      }
      at = introducerFrom(text, next);
    }
  }

  public async type(
    typing: PtyTyping,
    isRunning: () => boolean,
  ): Promise<PtyTypingOutcome> {
    if (this.isPagePasting()) {
      return "not-ready";
    }
    return typing.kind === "message"
      ? this.send(typing.text)
      : this.press(typing.keys, isRunning);
  }

  private isPagePasting(): boolean {
    return (
      this.pagePastesSince !== null &&
      performance.now() - this.pagePastesSince < PAGE_PASTE_MAX_MS
    );
  }

  private send(text: string): PtyTypingOutcome {
    if (!this.bracketed) {
      return "not-ready";
    }
    if (text.includes(ESCAPE) || text.includes(C1_CSI)) {
      return "unsafe";
    }
    this.pty.write(
      `${FRAME_OPEN}${text.replaceAll(LINE_ENDS, "\n")}${FRAME_CLOSE}`,
    );
    this.pty.write(ENTER);
    return "typed";
  }

  private async press(
    keys: readonly PtyKey[],
    isRunning: () => boolean,
  ): Promise<PtyTypingOutcome> {
    for (const [at, key] of keys.entries()) {
      if (at > 0) {
        await pause(BETWEEN_KEYS_MS);
      }
      if (!isRunning()) {
        return "gone";
      }
      this.pty.write(KEY_SEQUENCES[key]);
    }
    return "typed";
  }

  private keep(unfinished: string): void {
    this.unfinished =
      unfinished.length > PASTE_UNFINISHED_MAX_CHARS ? "" : unfinished;
  }
}

export async function typingAnswered(
  { requestId, typing }: PtyTypingRequest,
  {
    spawned,
    logger,
  }: { spawned: SpawnedPty | null; logger: Pick<LoggerPort, "warn"> },
): Promise<Extract<PtyProcessToHost, { type: "typed" }>> {
  let outcome: PtyTypingOutcome = "gone";
  try {
    outcome = (await spawned?.type(typing)) ?? "gone";
  } catch (error) {
    logger.warn("typing into the pty failed", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return { type: "typed", requestId, outcome };
}
