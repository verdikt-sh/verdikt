import { text } from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export const FETCH_ARGS = ["fetch", "--quiet", "--progress", "--no-tags"];

const HEARD = /^(?:remote: |Receiving objects: )/mu;

const PROGRESS_WRITTEN_OVER = /[^\n]*\r(?!\n)/gu;

export function listenerOf(
  onHeard: () => void = () => undefined,
): (bytes: Uint8Array) => void {
  return (bytes) => {
    if (HEARD.test(text(bytes))) {
      onHeard();
    }
  };
}

export function fetchFailureOf(
  ran: RunOutput | null,
  remote: string,
): {
  outcome: "failed" | "unheard";
  told: {
    remote: string;
    code: number | null;
    timedOut: boolean;
    stderr: string;
  };
} {
  const stderr = ran === null ? "" : text(ran.stderr);
  return {
    outcome: ran === null || HEARD.test(stderr) ? "failed" : "unheard",
    told: {
      remote,
      code: ran?.exit.code ?? null,
      timedOut: ran?.timedOut ?? false,
      stderr: stderr.replaceAll(PROGRESS_WRITTEN_OVER, ""),
    },
  };
}
