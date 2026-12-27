import type { ToolUse } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { toolKeyOf, type ToolRef } from "~/lib/tool-ref";

export function useToolUse(
  ref: ToolRef,
  { enabled }: { enabled: boolean },
): ToolUse | null {
  const { data } = useQuery(orpc.tool.uses.queryOptions({ enabled }));
  return data?.uses.find((use) => toolKeyOf(use) === toolKeyOf(ref)) ?? null;
}
