import type { RunnerPlace } from "@repo/host/command/command-plan";
import { oneLine } from "@repo/host/command/command-text";
import { scriptText } from "@repo/host/command/script-review";
import type { ToolQuestion } from "@repo/sdk";

export function toolQuestionTitle({ by, name, ask }: ToolQuestion): string {
  if (ask.kind === "secret") {
    return `${by} runs ${name}, which needs the secret ${ask.secret}`;
  }
  return ask.kind === "trust"
    ? `${by} wants you to trust the ${ask.trust} tool ${name}`
    : `${by} wants to run ${name}`;
}

export function toolQuestionText(question: ToolQuestion): string {
  const { ask, name } = question;
  const title = `${toolQuestionTitle(question)}.`;
  if (ask.kind === "secret") {
    return title;
  }
  if (ask.kind === "confirm") {
    return [
      title,
      ...Object.entries(ask.given.values).map(
        ([input, values]) =>
          `  ${input}: ${values.map(oneLine).join(", ")}${ask.defaults.includes(input) ? " (its default)" : ""}`,
      ),
      ...(ask.given.arguments.length === 0
        ? []
        : [`  ${ask.given.arguments.map(oneLine).join(" ")}`]),
    ].join("\n");
  }
  return [
    title,
    ...(ask.secrets.length === 0
      ? []
      : [`It receives the secrets ${ask.secrets.join(", ")}.`]),
    ...(ask.loadsOutside
      ? ["It loads files outside .verdikt/tools, which this does not cover."]
      : []),
    "",
    scriptText({ name, content: ask.content, diff: ask.diff }).trimEnd(),
  ].join("\n");
}

export async function toolQuestionsNow({
  host,
  signal,
}: Pick<RunnerPlace, "host" | "signal">): Promise<ToolQuestion[]> {
  const left = new AbortController();
  try {
    const changes = await host.tool.watchQuestions(undefined, {
      signal: AbortSignal.any([signal, left.signal]),
    });
    for await (const { questions } of changes) {
      return questions;
    }
    return [];
  } finally {
    left.abort();
  }
}
