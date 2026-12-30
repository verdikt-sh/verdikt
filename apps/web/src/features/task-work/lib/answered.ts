import type { RecordedAnswer } from "@repo/sdk";

export type Answerer = Pick<RecordedAnswer, "by" | "via" | "kind" | "script">;

const ANSWERERS: Record<RecordedAnswer["kind"], string> = {
  person: "you",
  step: "a judge step",
  script: "a notify script",
};

const IN_THE_APP = "by you, in the app";

export function answeredBy({ by, via, kind, script }: Answerer): string {
  const where = via ?? (kind === "script" ? script : null);
  if (where === null && by === null && kind === "person") {
    return IN_THE_APP;
  }
  const who = `by ${by ?? ANSWERERS[kind]}`;
  return where === null ? who : `${who} through ${where}`;
}
