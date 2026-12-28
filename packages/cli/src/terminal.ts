import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import type { ReadStream } from "node:tty";

export interface TerminalStreams {
  readonly input: NodeJS.ReadableStream;
  readonly output: NodeJS.WritableStream;
  readonly onInterrupt: () => void;
}

export async function answerTyped(
  { input, output, onInterrupt }: TerminalStreams,
  { text, shown }: { text: string; shown: boolean },
): Promise<string | null> {
  const silent = new Writable({
    write: (_chunk, _encoding, done) => {
      done();
    },
  });
  const lines = createInterface({
    input,
    output: shown ? output : silent,
    terminal: true,
  });
  output.write(text);
  const answer = await new Promise<string | null>((resolve) => {
    lines.once("line", resolve);
    lines.once("SIGINT", () => {
      onInterrupt();
      resolve(null);
    });
    lines.once("close", () => {
      resolve(null);
    });
  });
  lines.close();
  if (!shown || answer === null) {
    output.write("\n");
  }
  return answer;
}

export async function textPiped(input: ReadStream): Promise<string | null> {
  if (input.isTTY) {
    return null;
  }
  const chunks: Uint8Array[] = [];
  try {
    for await (const chunk of input) {
      if (chunk instanceof Uint8Array) {
        chunks.push(chunk);
      }
    }
  } catch {
    return null;
  }
  return Buffer.concat(chunks).toString("utf8");
}
