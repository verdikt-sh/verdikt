import { mistyped } from "@repo/host/command/command-refusal";
import { type TrustAsked, trustIn } from "@repo/host/command/script-review";
import type { CreateTaskInput, StartCheck } from "@repo/sdk";

export interface StartToolOptions {
  readonly "without-tools": boolean;
  readonly "ask-for-tools": boolean;
}

export type StartToolAnswers = Pick<
  CreateTaskInput,
  "withoutTools" | "askToolsOf"
>;

export interface AnsweredStart {
  readonly answers: StartToolAnswers;
  readonly left: TrustAsked;
}

export function answeredStart(
  { questions, tools, flowTrusts }: StartCheck,
  { options, help }: { options: StartToolOptions; help: string },
): AnsweredStart {
  const asked = tools?.questions ?? [];
  if (
    options["without-tools"] &&
    asked.length > 0 &&
    tools?.canLeaveOut !== true
  ) {
    throw mistyped(
      `A step of the flow runs one of these tools, so they cannot be left out: ${asked.map(({ name }) => name).join(", ")}.`,
      help,
    );
  }
  const asks = options["ask-for-tools"];
  const isLeftOut = options["without-tools"];
  return {
    answers: {
      withoutTools: isLeftOut ? asked.map(({ name }) => name) : [],
      askToolsOf: asks ? flowTrusts.map(({ flow }) => flow) : [],
    },
    left: trustIn({
      questions,
      flowTrusts: asks ? [] : flowTrusts,
      tools: tools && { ...tools, questions: isLeftOut ? [] : asked },
    }),
  };
}

export function waysAround(left: TrustAsked): string[] {
  return [
    ...(left.tools.length + left.covered.length === 0
      ? []
      : ["--without-tools starts it without those tools."]),
    ...(left.flowTrusts.length === 0
      ? []
      : ["--ask-for-tools has the flow ask for each tool instead."]),
  ];
}
