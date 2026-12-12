import type { RunOutput } from "@repo/core/modules/process/process.service";

const decoder = new TextDecoder();

export function text(bytes: Uint8Array): string {
  return decoder.decode(bytes).trim();
}

export function succeeded(ran: RunOutput): boolean {
  return ran.exit.code === 0 && !ran.truncated && !ran.timedOut;
}

export function unreadError(message: string, ran: RunOutput): Error {
  return new Error(message, {
    cause: { code: ran.exit.code, stderr: text(ran.stderr) },
  });
}

export function lines(ran: RunOutput): string[] {
  return text(ran.output)
    .split("\n")
    .filter((line) => line !== "");
}
