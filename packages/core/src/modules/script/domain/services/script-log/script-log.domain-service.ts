import { TextDecoder } from "node:util";

import { Injectable } from "@nestjs/common";
import type {
  ScriptLog,
  ScriptLogLine,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";

type StreamName = ScriptLogLine["stream"];

interface LogStream {
  readonly decoder: TextDecoder;
  pending: string;
}

export interface ScriptLogBuffer {
  lines: ScriptLogLine[];
  dropped: number;
  next: number;
  chars: number;
  readonly limits: ScriptLogLimits;
  readonly mask: LineMask;
  readonly streams: Record<StreamName, LogStream>;
}

export interface LineMask {
  text: (text: string) => string;
  cutAt: (text: string) => number;
}

const UNMASKED: LineMask = {
  text: (text) => text,
  cutAt: (text) => text.length,
};

export interface LogPiece {
  stream: StreamName;
  bytes: Uint8Array;
}

export interface ScriptLogLimits {
  lines: number;
  chars: number;
  lineChars: number;
}

export const SCRIPT_LOG_LIMITS: ScriptLogLimits = {
  lines: 5000,
  chars: 1024 * 1024,
  lineChars: 16 * 1024,
};

const ESCAPE = 0x1b;
const BELL = 0x07;
const TAB = 0x09;
const SPACE = 0x20;
const DELETE = 0x7f;
const CSI = "[";
const OSC = "]";
const CSI_FINAL_FIRST = 0x40;
const CSI_FINAL_LAST = 0x7e;
const INTERMEDIATE_LAST = 0x2f;

function isControl(code: number): boolean {
  return (code < SPACE && code !== TAB) || code === DELETE;
}

@Injectable()
export class ScriptLogDomainService {
  public buffer(
    limits: ScriptLogLimits = SCRIPT_LOG_LIMITS,
    mask: LineMask = UNMASKED,
  ): ScriptLogBuffer {
    return {
      lines: [],
      dropped: 0,
      next: 0,
      chars: 0,
      limits,
      mask,
      streams: {
        out: { decoder: new TextDecoder("utf-8"), pending: "" },
        err: { decoder: new TextDecoder("utf-8"), pending: "" },
      },
    };
  }

  public take(buffer: ScriptLogBuffer, piece: LogPiece): void {
    const stream = buffer.streams[piece.stream];
    const parts = (
      stream.pending + stream.decoder.decode(piece.bytes, { stream: true })
    ).split("\n");
    stream.pending = parts.pop() ?? "";
    for (const raw of parts) {
      this.push(buffer, { stream: piece.stream, raw });
    }
    const at =
      stream.pending.length > buffer.limits.lineChars
        ? buffer.mask.cutAt(stream.pending)
        : 0;
    if (at > 0) {
      this.push(buffer, {
        stream: piece.stream,
        raw: stream.pending.slice(0, at),
      });
      stream.pending = stream.pending.slice(at);
    }
    this.trim(buffer);
  }

  public flush(buffer: ScriptLogBuffer): void {
    for (const name of ["out", "err"] as const) {
      const stream = buffer.streams[name];
      const rest = stream.pending + stream.decoder.decode();
      stream.pending = "";
      if (rest !== "") {
        this.push(buffer, { stream: name, raw: rest });
      }
    }
    this.trim(buffer);
  }

  public after(buffer: ScriptLogBuffer, cursor: number): ScriptLogLine[] {
    return buffer.lines.slice(Math.max(0, cursor - buffer.dropped));
  }

  public log(buffer: ScriptLogBuffer): ScriptLog {
    return { lines: [...buffer.lines], dropped: buffer.dropped };
  }

  public clean(line: string): string {
    const kept = line.endsWith("\r") ? line.slice(0, -1) : line;
    const shown = kept.slice(kept.lastIndexOf("\r") + 1);
    let text = "";
    let index = 0;
    while (index < shown.length) {
      const code = shown.charCodeAt(index);
      if (code === ESCAPE) {
        index = this.skipEscape(shown, index + 1);
      } else {
        if (!isControl(code)) {
          text += shown.charAt(index);
        }
        index += 1;
      }
    }
    return text;
  }

  private push(
    buffer: ScriptLogBuffer,
    { stream, raw }: { stream: StreamName; raw: string },
  ): void {
    const text = buffer.mask.text(this.clean(raw));
    buffer.lines.push({ n: buffer.next, stream, text });
    buffer.next += 1;
    buffer.chars += text.length;
  }

  private trim(buffer: ScriptLogBuffer): void {
    const { limits } = buffer;
    let cut = Math.max(0, buffer.lines.length - limits.lines);
    let chars = buffer.chars;
    for (const line of buffer.lines.slice(0, cut)) {
      chars -= line.text.length;
    }
    while (chars > limits.chars && cut < buffer.lines.length - 1) {
      chars -= buffer.lines[cut]?.text.length ?? 0;
      cut += 1;
    }
    if (cut > 0) {
      buffer.lines.splice(0, cut);
      buffer.dropped += cut;
      buffer.chars = chars;
    }
  }

  private skipEscape(text: string, from: number): number {
    const kind = text.charAt(from);
    if (kind === CSI) {
      let index = from + 1;
      while (index < text.length) {
        const code = text.charCodeAt(index);
        index += 1;
        if (code >= CSI_FINAL_FIRST && code <= CSI_FINAL_LAST) {
          break;
        }
      }
      return index;
    }
    if (kind === OSC) {
      let index = from + 1;
      while (index < text.length) {
        const code = text.charCodeAt(index);
        if (code === BELL) {
          return index + 1;
        }
        if (code === ESCAPE) {
          return index + 2;
        }
        index += 1;
      }
      return index;
    }
    let index = from;
    while (
      index < text.length &&
      text.charCodeAt(index) >= SPACE &&
      text.charCodeAt(index) <= INTERMEDIATE_LAST
    ) {
      index += 1;
    }
    return index + 1;
  }
}
