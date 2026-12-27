import type { IncomingMessage } from "node:http";

export function jsonOf(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

export function textOf(
  request: IncomingMessage,
  limitBytes: number,
): Promise<string | null> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  request.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes <= limitBytes) {
      chunks.push(chunk);
    }
  });
  return new Promise((resolve) => {
    request.on("end", () => {
      resolve(
        bytes > limitBytes ? null : Buffer.concat(chunks).toString("utf8"),
      );
    });
  });
}
