import type { Automation } from "@repo/sdk";
import { CloudDownload, Monitor } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { messageOf } from "~/lib/messages";

export function MovedBanner() {
  return (
    <Banner
      tone="muted"
      fit="wrap"
      role="status"
      icon={<Monitor aria-hidden="true" className="text-muted-foreground" />}
      title={messageOf("AUTOMATION.ELSEWHERE").text}
    />
  );
}

export function BackBanner({
  automations,
}: {
  automations: readonly Automation[];
}) {
  const { connection } = useCurrentConnection();
  if (automations.every(({ runsHere }) => runsHere)) {
    return null;
  }
  const back =
    connection !== null &&
    automations.every(({ runsHere, lastRun }) => !runsHere && lastRun === null);
  const Icon = back ? CloudDownload : Monitor;
  return (
    <Banner
      tone="muted"
      fit="wrap"
      icon={<Icon aria-hidden="true" className="text-muted-foreground" />}
      title={
        back
          ? messageOf("AUTOMATIONS.BACK", {
              organisation: connection.organisation.name,
            }).text
          : messageOf("AUTOMATIONS.SOME_ELSEWHERE").text
      }
    />
  );
}
