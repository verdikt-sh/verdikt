import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal, notFound } from "@repo/host/command/command-refusal";
import { printable } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type {
  ToolCall,
  ToolCallDetail,
  ToolCallOutput,
  ToolCaller,
} from "@repo/sdk";

const LINES_AT_MOST = 200;

export function callerSaid(caller: ToolCaller): string {
  if (caller.kind === "person") {
    return "you";
  }
  if (caller.kind === "notification") {
    return "Verdikt, for a notification";
  }
  return caller.kind === "agent" ? caller.agent : `the flow ${caller.flow}`;
}

export function callState({ status, ending, exitCode }: ToolCall): string {
  if (status !== "failed") {
    return status;
  }
  return ending === "code"
    ? `failed, exit ${String(exitCode ?? 0)}`
    : `failed, ${ending ?? "it did not end"}`;
}

function outputSaid({ name, value, isCut }: ToolCallOutput): string {
  return `${name}: ${value === null ? "not given" : printable(value)}${isCut ? " (cut)" : ""}`;
}

export function callResult(
  call: ToolCallDetail,
  lines: readonly string[],
): CommandOutput {
  const outputs = call.outputs ?? [];
  const isPassed = call.status === "passed";
  const failure = call.failure ?? null;
  const isSaid = failure === null || lines.join("\n").includes(failure);
  return {
    data: { call, lines },
    verbatim: true,
    text: [
      ...lines,
      ...outputs.map(outputSaid),
      ...(isSaid ? [] : [failure]),
      ...(isPassed
        ? lines.length + outputs.length === 0
          ? [`${call.name} passed. It wrote nothing.`]
          : []
        : [`${call.name}: ${callState(call)}.`]),
    ].join("\n"),
    exit: isPassed ? COMMAND_EXIT.done : COMMAND_EXIT.refused,
  };
}

export async function callEnded(
  { host, signal }: Pick<RunnerPlace, "host" | "signal">,
  callId: string,
): Promise<CommandOutput> {
  let lines: string[] = [];
  let call: ToolCallDetail | null = null;
  const changes = await host.tool.watchCall({ callId, after: 0 }, { signal });
  for await (const change of changes) {
    call = change.call ?? call;
    lines = [...lines, ...change.lines.map(({ text }) => text)].slice(
      -LINES_AT_MOST,
    );
  }
  if (call === null) {
    throw notFound("This call is no longer kept.", "verdikt tool calls");
  }
  if (call.endedAt === null) {
    throw new CommandRefusal({
      code: "COMMAND.STILL_WORKING",
      message: "The call still runs. Nothing was stopped.",
      help: `verdikt tool wait ${shortIdOf(callId)}`,
      exit: COMMAND_EXIT.stillWorking,
    });
  }
  return callResult(call, lines);
}
