import type { NotifierTool } from "@repo/sdk/notification";

import { Badge } from "~/components/ui/badge";
import {
  DEVICE_PLACE,
  failedAtText,
  notifierStateOf,
  withoutPeriod,
} from "~/features/settings/lib/notifier-tool";
import { useNow } from "~/hooks/use-now";
import { messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

export function NotifierBadge({ tool }: { tool: NotifierTool }) {
  switch (notifierStateOf(tool)) {
    case "gone": {
      return <Badge variant="destructive">Gone</Badge>;
    }
    case "broken": {
      return <Badge variant="destructive">Not valid</Badge>;
    }
    case "untrusted": {
      return (
        <Badge variant="caution">
          {tool.found?.trust === "changed" ? "Changed" : "Not trusted"}
        </Badge>
      );
    }
    case "failed": {
      return <Badge variant="destructive">Failed</Badge>;
    }
    case "ready": {
      return tool.found?.canChoose === true || tool.found?.canReply === true ? (
        <Badge variant="hint">Can answer</Badge>
      ) : null;
    }
  }
}

function FailedDetail({
  failure: { at, reason, isTest },
}: {
  failure: NonNullable<NotifierTool["lastFailure"]>;
}) {
  const now = useNow();
  return (
    <>
      {isTest ? "Test not sent" : "Not sent"} {failedAtText(at, now)}
      {reason !== null && (
        <>
          : <span className="font-mono text-row">{withoutPeriod(reason)}</span>
        </>
      )}
      .
      {!isTest &&
        ` ${messageOf("NOTIFICATION.DEVICE_GOT_IT", { device: DEVICE_PLACE }).text}`}
    </>
  );
}

export function NotifierDetail({ tool }: { tool: NotifierTool }) {
  switch (notifierStateOf(tool)) {
    case "gone": {
      return messageOf("NOTIFICATION.TOOL_GONE", { device: DEVICE_PLACE }).text;
    }
    case "broken": {
      return messageOf("NOTIFICATION.TOOL_NOT_VALID", {
        device: DEVICE_PLACE,
        problem: withoutPeriod(tool.found?.problem ?? ""),
      }).text;
    }
    case "untrusted": {
      return messageOf(
        tool.found?.trust === "changed"
          ? "NOTIFICATION.TOOL_UNREVIEWED"
          : "NOTIFICATION.TOOL_NOT_TRUSTED",
        { device: DEVICE_PLACE },
      ).text;
    }
    case "failed": {
      return tool.lastFailure === null ? null : (
        <FailedDetail failure={tool.lastFailure} />
      );
    }
    case "ready": {
      return tool.sends === "away"
        ? `Only when you are away from ${THIS_DEVICE.device}.`
        : `Always, even when you are at ${THIS_DEVICE.device}.`;
    }
  }
}
