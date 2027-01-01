import type { RunOutput } from "@repo/core/modules/process/process.service";

const LOGGED_ERRORS_MAX_BYTES = 4096;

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

export function pathsIn(ran: RunOutput): string[] {
  return decoder
    .decode(ran.output)
    .split("\0")
    .filter((path) => path !== "");
}

export function lines(ran: RunOutput): string[] {
  return text(ran.output)
    .split("\n")
    .filter((line) => line !== "");
}

export function literalPathInAnyCase(path: string): string {
  return `:(icase,literal)${path}`;
}

export function literalPath(path: string): string {
  return `:(literal)${path}`;
}

export function startOfErrors(ran: RunOutput): string {
  return text(ran.stderr.subarray(0, LOGGED_ERRORS_MAX_BYTES));
}
