import type { NotifierTool } from "@repo/sdk/notification";
import { Link } from "@tanstack/react-router";
import { ChevronRight, FileTerminal, Laptop, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button, buttonVariants } from "~/components/ui/button";
import { AddNotifierDialog } from "~/features/settings/components/add-notifier-dialog";
import { NotifierName } from "~/features/settings/components/notifier-name";
import {
  NotifierBadge,
  NotifierDetail,
} from "~/features/settings/components/notifier-status";
import { ReviewToolLink } from "~/features/settings/components/review-tool-link";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { useSendTest } from "~/features/settings/hooks/use-send-test";
import { NOTIFICATION_SETTINGS } from "~/features/settings/lib/notification-settings";
import {
  DEVICE_PLACE,
  notifierStateOf,
} from "~/features/settings/lib/notifier-tool";
import { cn } from "~/lib/cn";

function ToolAction({ tool }: { tool: NotifierTool }) {
  const test = useSendTest(tool);
  const { name, found } = tool;
  const state = notifierStateOf(tool);
  if (state === "gone") return null;
  if (state === "untrusted" || state === "broken") {
    return <ReviewToolLink name={name} />;
  }
  if (state === "failed" && found !== null && found.secrets.length > 0) {
    return (
      <Link
        to="/settings/notifications/tools/$"
        params={{ _splat: name }}
        className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
      >
        {found.secrets.length === 1
          ? "Change the secret"
          : "Change the secrets"}
      </Link>
    );
  }
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Send a test to ${name}`}
      disabled={test.sending}
      onClick={test.send}
    >
      Send a test
    </Button>
  );
}

function ToolPlace({ tool }: { tool: NotifierTool }) {
  return (
    <SettingLine
      icon={
        <FileTerminal
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      }
      title={
        <>
          <NotifierName name={tool.name} />
          <NotifierBadge tool={tool} />
        </>
      }
      detail={<NotifierDetail tool={tool} />}
    >
      <ToolAction tool={tool} />
      <Link
        to="/settings/notifications/tools/$"
        params={{ _splat: tool.name }}
        aria-label={`Open ${tool.name}`}
        className={buttonVariants({ variant: "ghost-muted", size: "icon-sm" })}
      >
        <ChevronRight aria-hidden="true" />
      </Link>
    </SettingLine>
  );
}

export function NotificationPlacesGroup({
  tools,
  children,
}: {
  tools: readonly NotifierTool[];
  children: ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <SettingGroup
      setting={NOTIFICATION_SETTINGS.notificationPlaces}
      action={
        <Button
          size="sm"
          variant="ghost-muted"
          onClick={() => {
            setAdding(true);
          }}
        >
          <Plus aria-hidden="true" />
          Add a tool
        </Button>
      }
    >
      <SettingLine
        icon={
          <Laptop
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
        }
        title={DEVICE_PLACE}
        detail="A banner while Verdikt is in front, a system notification otherwise."
      >
        {children}
      </SettingLine>
      {tools.map((tool) => (
        <ToolPlace key={tool.name} tool={tool} />
      ))}
      {adding && (
        <AddNotifierDialog
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </SettingGroup>
  );
}
