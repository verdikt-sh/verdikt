import type { OutputBytes } from "@repo/core/libs/process/line-answer";

export function outputLines(
  stream: "err" | "out",
  onLine: (line: string) => void,
): (piece: OutputBytes) => void {
  const decoder = new TextDecoder();
  let pending = "";
  return (piece) => {
    if (piece.stream !== stream) {
      return;
    }
    const lines =
      `${pending}${decoder.decode(piece.bytes, { stream: true })}`.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      onLine(line);
    }
  };
}
