import type { ToolUse } from "@repo/sdk";

import { formatNames } from "~/lib/format";

function flowNames(names: readonly string[]): string {
  return formatNames(names.map((name) => `/${name}`));
}

export function toolDeletionText(file: string, use: ToolUse | null): string {
  const { usedBy, allowedIn } = use ?? { usedBy: [], allowedIn: [] };
  const verb = usedBy.length === 1 ? "runs" : "run";
  return [
    ...(usedBy.length === 0
      ? []
      : [`${flowNames(usedBy)} ${verb} it and will fail.`]),
    ...(allowedIn.length === 0
      ? []
      : [`The agents of ${flowNames(allowedIn)} can no longer use it.`]),
    `${file} is deleted. This can't be undone.`,
  ].join(" ");
}
