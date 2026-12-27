import {
  type CommandFrame,
  LineSplitter,
  readFrame,
} from "@repo/host/command/command-frames";

export async function* framesIn(
  chunks: AsyncIterable<unknown>,
): AsyncGenerator<CommandFrame> {
  const lines = new LineSplitter();
  for await (const chunk of chunks) {
    if (chunk instanceof Uint8Array) {
      for (const line of lines.push(chunk)) {
        const frame = readFrame(line);
        if (frame !== null) {
          yield frame;
        }
      }
    }
  }
}
