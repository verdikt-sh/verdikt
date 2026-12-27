import type { IncomingMessage } from "node:http";

export function jsonOf(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

export interface ReadBody {
  readonly text: string | null;
  readonly bytes: number;
}

export function readBody(
  request: IncomingMessage,
  {
    limitBytes,
    onRead,
  }: { limitBytes: number; onRead: (body: ReadBody) => void },
): void {
  const chunks: Buffer[] = [];
  let bytes = 0;
  request.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes <= limitBytes) {
      chunks.push(chunk);
    } else {
      chunks.length = 0;
    }
  });
  request.on("end", () => {
    onRead({
      text: bytes > limitBytes ? null : Buffer.concat(chunks).toString("utf8"),
      bytes,
    });
  });
}

export function textOf(
  request: IncomingMessage,
  limitBytes: number,
): Promise<string | null> {
  return new Promise((resolve) => {
    readBody(request, {
      limitBytes,
      onRead: ({ text }) => {
        resolve(text);
      },
    });
  });
}
