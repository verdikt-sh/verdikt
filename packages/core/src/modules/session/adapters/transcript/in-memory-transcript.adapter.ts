import {
  bufferLinesFrom,
  lastBufferLines,
} from "@repo/core/libs/fs/file-lines";
import type {
  TranscriptEnd,
  TranscriptLine,
  TranscriptPort,
  TranscriptRead,
} from "@repo/core/modules/session/adapters/transcript/transcript.port";

export class InMemoryTranscriptAdapter implements TranscriptPort {
  readonly #files = new Map<string, Buffer>();

  public linesFrom({
    file,
    offset,
    maxLines,
  }: TranscriptRead): Promise<readonly TranscriptLine[]> {
    const bytes = this.#files.get(file) ?? Buffer.alloc(0);
    return Promise.resolve(bufferLinesFrom(bytes, { offset, maxLines }));
  }

  public lastLines({
    file,
    maxBytes,
  }: TranscriptEnd): Promise<readonly string[]> {
    const bytes = this.#files.get(file) ?? Buffer.alloc(0);
    return Promise.resolve(lastBufferLines(bytes, { maxBytes }));
  }

  public append(file: string, text: string): void {
    const bytes = this.#files.get(file) ?? Buffer.alloc(0);
    this.#files.set(file, Buffer.concat([bytes, Buffer.from(text, "utf8")]));
  }
}
