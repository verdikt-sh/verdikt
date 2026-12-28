import { useAgentsWithAccounts } from "~/api/agent-account.queries";
import { useInstalledAgents } from "~/api/agent.queries";
import { useReportWriterAgent } from "~/api/report-writer.queries";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { GENERAL_SETTINGS } from "~/features/settings/lib/general-settings";

export function useAbsentSettings(): readonly string[] {
  const { found, missing, unread } = useInstalledAgents();
  const withAccounts = useAgentsWithAccounts();
  const writer = useReportWriterAgent();
  return [
    ...(found.length + unread.length === 0
      ? [AGENT_SETTINGS["default-effort"].id]
      : []),
    ...(found.length < 2 ? [AGENT_SETTINGS["default-agent"].id] : []),
    ...(missing.length === 0 ? [AGENT_SETTINGS["add-agent"].id] : []),
    ...(withAccounts.length === 0 ? [AGENT_SETTINGS["agent-accounts"].id] : []),
    ...(writer === null ? [GENERAL_SETTINGS["report-writer"].id] : []),
  ];
}
