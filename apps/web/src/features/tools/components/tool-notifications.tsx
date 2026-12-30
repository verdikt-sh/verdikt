import type { ToolDetail, ToolSummary } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";

import {
  useAddNotifierTool,
  useRemoveNotifierTool,
} from "~/api/notification.mutations";
import { useNotificationPlaces } from "~/api/notification.queries";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { Button, buttonVariants } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { capitalized } from "~/lib/capitalized";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";

function whenSent(
  { trust }: Pick<ToolSummary, "trust">,
  { isOn, sends }: { isOn: boolean; sends: "always" | "away" },
): string | null {
  if (!isOn) {
    return trust === "trusted"
      ? null
      : "Turning it on trusts the script as it is now.";
  }
  if (trust !== "trusted") {
    return `Not until you trust its script. ${capitalized(THIS_DEVICE.device)} gets its notifications.`;
  }
  return sends === "away" ? "When you are away." : "Always.";
}

export function ToolNotifications({
  tool,
  detail,
}: {
  tool: ToolSummary;
  detail: ToolDetail | null;
}) {
  const { name } = tool;
  const id = useId();
  const [changed, setChanged] = useState(false);
  const places = useNotificationPlaces().data;
  const add = useAddNotifierTool((error) => {
    notifyFailure(error, {
      code: "NOTIFICATION.TOOL_NOT_ADDED",
      values: { tool: name },
    });
  });
  const remove = useRemoveNotifierTool((error) => {
    notifyFailure(error, {
      code: "NOTIFICATION.TOOL_NOT_REMOVED",
      values: { tool: name },
    });
  });
  const added = places?.tools.find((one) => one.name === name);
  const isOn = added !== undefined || add.isPending;
  const text = whenSent(add.isPending ? { trust: "trusted" } : tool, {
    isOn,
    sends: added?.sends ?? "away",
  });
  const needsTrust =
    added !== undefined && tool.trust !== "trusted" && tool.problem === null;
  const turn = (on: boolean): void => {
    setChanged(false);
    if (!on) {
      remove.mutate({ name });
      return;
    }
    if (detail === null) return;
    add.mutate(
      { name, fingerprint: detail.approval.fingerprint },
      {
        onSuccess: ({ outcome }) => {
          setChanged(outcome === "changed");
        },
      },
    );
  };
  return (
    <PageSection title="Notifications" titleRole="group" look="ruled">
      <div className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 py-2">
        <div className="min-w-0 flex-[1_1_12rem]">
          <div id={`${id}-title`} className="text-item">
            Send notifications to this tool
          </div>
          <div id={`${id}-detail`} className="mt-0.5 text-item-detail-muted">
            {text}
          </div>
          {changed && (
            <ErrorLine
              id={`${id}-changed`}
              text={MESSAGES["NOTIFICATION.TOOL_CHANGED"].text}
            />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {needsTrust && (
            <Button
              variant="outline"
              size="sm"
              disabled={detail === null || add.isPending}
              onClick={() => {
                turn(true);
              }}
            >
              Trust this version
            </Button>
          )}
          {added !== undefined && (
            <Link
              to="/settings/notifications/tools/$"
              params={{ _splat: name }}
              className={buttonVariants({ variant: "ghost-muted", size: "sm" })}
            >
              Settings
            </Link>
          )}
          <Switch
            tone="neutral"
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-detail`}
            checked={isOn}
            disabled={
              places === undefined ||
              add.isPending ||
              (!isOn && (detail === null || tool.problem !== null))
            }
            onCheckedChange={turn}
          />
        </div>
      </div>
    </PageSection>
  );
}
