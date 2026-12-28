import type { Agent } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useAgentOf } from "~/api/agent.queries";
import { reportWriterQuery } from "~/lib/report-writer-query";

export function useReportWriterAgent(): Agent | null | undefined {
  const agentOf = useAgentOf();
  const { data } = useQuery(reportWriterQuery());
  if (data === undefined) {
    return undefined;
  }
  return data.agent === null ? null : agentOf(data.agent);
}
