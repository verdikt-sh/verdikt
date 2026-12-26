import type { RecordedAnswer } from "@repo/sdk";

const ANSWERERS: Record<RecordedAnswer["kind"], string> = {
  person: "you, in the app",
  step: "a judge step",
  script: "a notify script",
};

export function answeredBy({ by, via, kind, script }: RecordedAnswer): string {
  const where = via ?? (kind === "script" ? script : null);
  const who = `by ${by ?? ANSWERERS[kind]}`;
  return where === null ? who : `${who} through ${where}`;
}
