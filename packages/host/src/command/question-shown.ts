import type { OpenCommandQuestionView } from "@repo/core/modules/command-question/command-question.service";
import { waitsForTrust } from "@repo/host/command/script-review";
import {
  type CommandQuestionShown,
  commandReportsSchema,
  commandTrustsScriptSchema,
  commandTrustsScriptsSchema,
} from "@repo/sdk/command-question";

const NOTE_AT_MOST = 160;
const STEP_TEST = "flow.trustStepTest";

type Asked = Pick<OpenCommandQuestionView, "review"> & {
  readonly calls: readonly OpenCommandQuestionView["calls"][number][];
  readonly details: readonly string[];
};

function scriptsIn({ procedure, input }: Asked["calls"][number]) {
  const flow = commandTrustsScriptsSchema.safeParse(input);
  if (flow.success && waitsForTrust(flow.data)) {
    return {
      kind: "scripts",
      ...flow.data,
      test: procedure === STEP_TEST,
    } as const;
  }
  const script = commandTrustsScriptSchema.safeParse(input);
  return script.success ? ({ kind: "script", ...script.data } as const) : null;
}

function reportIn({ input }: Asked["calls"][number]) {
  const report = commandReportsSchema.safeParse(input);
  return report.success
    ? ({ kind: "report", report: report.data } as const)
    : null;
}

function screenOf({ review, calls }: Asked): CommandQuestionShown | null {
  if (review !== "scripts" && review !== "report") {
    return null;
  }
  const read = review === "scripts" ? scriptsIn : reportIn;
  return (
    calls.map((call) => read(call)).find((shown) => shown !== null) ?? null
  );
}

function aboutOf({ review }: Asked): "step" | "scripts" | "details" {
  return review === "step" || review === "scripts" ? review : "details";
}

export function questionShown(asked: Asked): CommandQuestionShown | null {
  const text = asked.details.join("\n\n");
  const tooLong = text.length > NOTE_AT_MOST || text.includes("\n");
  return (
    screenOf(asked) ??
    (text !== "" && (asked.review !== null || tooLong)
      ? {
          kind: "text",
          text,
          about: aboutOf(asked),
        }
      : null)
  );
}
