import type { ToolCall } from "@repo/sdk";

import { formatCounted } from "~/lib/format";

export type UsedTool = Pick<ToolCall, "name" | "level"> & {
  calls: readonly ToolCall[];
};

const CALL = { one: "call", other: "calls" };

export function usedToolsOf(calls: readonly ToolCall[]): UsedTool[] {
  const byTool = new Map<string, ToolCall[]>();
  for (const call of calls) {
    const key = `${call.level}:${call.name}`;
    const known = byTool.get(key);
    if (known === undefined) byTool.set(key, [call]);
    else known.push(call);
  }
  return [...byTool.values()]
    .flatMap((ofTool) => {
      const [first] = ofTool;
      return first === undefined
        ? []
        : [{ name: first.name, level: first.level, calls: ofTool }];
    })
    .toSorted((one, other) => one.name.localeCompare(other.name));
}

export function callsText(calls: readonly ToolCall[]): string {
  if (calls.some(({ status }) => status === "waiting")) return "Waiting";
  if (calls.some(({ status }) => status === "running")) return "Running";
  const ran = calls.filter(({ status }) => status !== "refused").length;
  return ran === 0 ? "Not run" : formatCounted(ran, CALL);
}
