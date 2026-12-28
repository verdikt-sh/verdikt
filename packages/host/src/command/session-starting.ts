import { outputOf } from "@repo/host/command/command-output";
import {
  type CallAnswer,
  type CommandOutput,
  type PlannedCall,
  planned,
} from "@repo/host/command/command-plan";
import type { CommandEntry } from "@repo/host/command/command-tree";

const START = "session.start";
const SHOWN_WHOLE = 60;

export function startDetail(
  prompt: string,
  { where, inputs }: { where: string; inputs: readonly string[] },
): string {
  const isWhole = prompt.length <= SHOWN_WHOLE && !prompt.includes("\n");
  return [where, ...inputs, ...(isWhole ? [] : [`Prompt: ${prompt}`])].join(
    "\n",
  );
}

export function isStart({ path }: PlannedCall): boolean {
  return path === START;
}

export function startingCall(sessionId: string): PlannedCall {
  return planned(START, { input: { sessionId }, about: { title: null } });
}

export function sessionsMadeIn(
  calls: readonly PlannedCall[],
): ReadonlyMap<string, string> {
  return new Map(
    calls.flatMap(({ path, input }): [string, string][] => {
      if (path !== "session.create") {
        return [];
      }
      const id: unknown = Reflect.get(Object(input), "id");
      const taskId: unknown = Reflect.get(Object(input), "taskId");
      return typeof id === "string" && typeof taskId === "string"
        ? [[id, taskId]]
        : [];
    }),
  );
}

export function toldWithoutStarts(
  entry: CommandEntry,
  {
    calls,
    answers,
  }: {
    calls: readonly PlannedCall[];
    answers: readonly CallAnswer[];
  },
): CommandOutput {
  return outputOf(entry, {
    calls: calls.filter(({ path }) => path !== START),
    answers: answers.filter(({ path }) => path !== START),
  });
}
