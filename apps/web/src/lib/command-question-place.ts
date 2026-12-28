import type { CommandQuestionOwner } from "@repo/sdk";

export type CommandQuestionPlace =
  | { kind: "session"; sessionId: string }
  | { kind: "step"; runId: string; seq: number };

export function isAskedAt(
  owner: CommandQuestionOwner,
  place: CommandQuestionPlace,
): boolean {
  if (owner.kind === "session") {
    return place.kind === "session" && place.sessionId === owner.sessionId;
  }
  return (
    place.kind === "step" &&
    place.runId === owner.runId &&
    place.seq === owner.seq
  );
}
