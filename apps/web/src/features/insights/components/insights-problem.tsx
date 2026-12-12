import type { ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { CircleAlert, CloudOff, Lock, Unplug } from "lucide-react";

import { Button } from "~/components/ui/button";
import { InsightsNotice } from "~/features/insights/components/insights-notice";
import { MESSAGES, messageOf } from "~/lib/messages";

type InsightsProblemProps = {
  error: unknown;
  connection: ServerConnection;
  onRetry: () => void;
};

export function InsightsProblem({
  error,
  connection,
  onRetry,
}: InsightsProblemProps) {
  const code = exceptionCodeOf(error);
  const server = connection.server.host;
  if (code === "SERVER.NOT_ALLOWED") {
    return <OwnersAndAdminsOnly />;
  }
  if (code === "SERVER.TOO_OLD") {
    return (
      <InsightsNotice
        icon={<Unplug aria-hidden="true" className="size-4.5" />}
        title={MESSAGES["INSIGHTS.SERVER_TOO_OLD"].text}
      >
        {messageOf("SERVER.TOO_OLD", { server }).text}
      </InsightsNotice>
    );
  }
  const unreachable = code === "SERVER.UNREACHABLE";
  return (
    <InsightsNotice
      icon={
        unreachable ? (
          <CloudOff aria-hidden="true" className="size-4.5" />
        ) : (
          <CircleAlert aria-hidden="true" className="size-4.5" />
        )
      }
      title={
        unreachable
          ? messageOf("SERVER.UNREACHABLE", { server }).text
          : MESSAGES["INSIGHTS.NOT_LOADED"].text
      }
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          {MESSAGES["INSIGHTS.NOT_LOADED"].action}
        </Button>
      }
    >
      {unreachable
        ? MESSAGES["INSIGHTS.UNREACHABLE"].text
        : MESSAGES["INSIGHTS.NOT_LOADED"].detail}
    </InsightsNotice>
  );
}

export function OwnersAndAdminsOnly() {
  return (
    <InsightsNotice
      icon={<Lock aria-hidden="true" className="size-4.5" />}
      title={MESSAGES["INSIGHTS.NOT_ALLOWED"].text}
    >
      {MESSAGES["INSIGHTS.NOT_ALLOWED"].detail}
    </InsightsNotice>
  );
}
