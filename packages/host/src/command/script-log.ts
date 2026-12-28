import { printable } from "@repo/host/command/command-text";
import type { ScriptLogLine } from "@repo/sdk";

export interface ScriptLog {
  readonly lines: readonly ScriptLogLine[];
  readonly dropped: number;
}

export function logText(
  { lines, dropped }: ScriptLog,
  end: string | null,
): string {
  const written = [
    ...(dropped > 0 ? [`(${String(dropped)} earlier lines are gone)`] : []),
    ...lines.map(({ text }) => printable(text)),
  ];
  return [
    ...(written.length === 0 && end === null
      ? ["Nothing written yet."]
      : written),
    ...(end === null ? [] : [end]),
  ].join("\n");
}
