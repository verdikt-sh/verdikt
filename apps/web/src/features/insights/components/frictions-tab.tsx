import type { InsightsFrictions } from "@repo/sdk";
import { MessageSquareWarning } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { FrictionsTable } from "~/features/insights/components/frictions-table";
import { InsightsNotice } from "~/features/insights/components/insights-notice";
import { formatCount } from "~/lib/number-format";

type FrictionsTabProps = {
  frictions: InsightsFrictions;
  narrowed: boolean;
};

export function FrictionsTab({ frictions, narrowed }: FrictionsTabProps) {
  const { total, rows } = frictions;
  if (rows.length === 0) {
    return (
      <InsightsNotice
        icon={<MessageSquareWarning aria-hidden="true" className="size-4.5" />}
        title={narrowed ? "No friction matches" : "No frictions yet"}
      >
        {narrowed
          ? "No friction matches these filters. Try a longer period or another search."
          : "When an agent reports what slowed it down on a task of the organization, it shows up here."}
      </InsightsNotice>
    );
  }
  return (
    <div className="@container">
      <Card size="sm">
        <CardHeader>
          <CardTitle>
            {formatCount(total)} {total === 1 ? "friction" : "frictions"}
          </CardTitle>
          <CardDescription>
            {total > rows.length
              ? `The ${formatCount(rows.length)} most recent, newest first`
              : "Every report, newest first"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FrictionsTable rows={rows} />
        </CardContent>
      </Card>
    </div>
  );
}
