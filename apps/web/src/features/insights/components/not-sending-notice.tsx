import type { ServerConnection } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { useSendRules } from "~/api/server-storage.queries";
import { useSendCoverage } from "~/features/insights/api/insights.queries";
import { notSendingText } from "~/features/insights/lib/not-sending";
import type { InsightsTab } from "~/lib/insights-search";

type NotSendingNoticeProps = {
  tab: InsightsTab;
  connection: ServerConnection;
};

export function NotSendingNotice({ tab, connection }: NotSendingNoticeProps) {
  const rules = useSendRules(connection.orgId).data?.rules;
  const members = useSendCoverage(connection.orgId).data?.members;
  const text =
    rules === undefined || members === undefined
      ? null
      : notSendingText({
          tab,
          organisation: connection.organisation.name,
          rules,
          members,
        });
  if (text === null) {
    return null;
  }
  return (
    <span className="text-item-detail-muted">
      {text}{" "}
      <Link
        to="/insights"
        search={{ tab: "storage" }}
        className="rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        See who sends what
      </Link>
    </span>
  );
}
