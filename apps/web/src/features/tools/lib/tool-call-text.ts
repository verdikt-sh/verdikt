import type { ToolCall, ToolCallDetail, ToolCaller } from "@repo/sdk";

export type CallState = "running" | "passed" | "failed" | "stopped" | "refused";

export function callerName(caller: ToolCaller): string {
  switch (caller.kind) {
    case "person": {
      return "You";
    }
    case "notification": {
      return "Verdikt";
    }
    case "agent": {
      return caller.agent === "" ? "An agent" : caller.agent;
    }
    case "flow": {
      return caller.flow === "" ? "A flow" : `/${caller.flow}`;
    }
  }
}

export function callStateOf({
  status,
  ending,
}: Pick<ToolCall, "status" | "ending">): CallState {
  if (ending === "stopped") return "stopped";
  return status === "waiting" ? "running" : status;
}

export function callSeconds({
  startedAt,
  endedAt,
}: Pick<ToolCall, "startedAt" | "endedAt">): number | null {
  if (startedAt === null || endedAt === null) return null;
  return (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000;
}

function parsed(value: string | null): unknown {
  if (value === null) return null;
  try {
    const read: unknown = JSON.parse(value);
    return typeof read === "string" ? value : read;
  } catch {
    return value;
  }
}

export function resultJson(
  outputs: NonNullable<ToolCallDetail["outputs"]>,
): string {
  return JSON.stringify(
    Object.fromEntries(outputs.map(({ name, value }) => [name, parsed(value)])),
    null,
    2,
  );
}
