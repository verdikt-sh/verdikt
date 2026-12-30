import type { OfferedNotifierTool } from "@repo/sdk/notification";
import { Link } from "@tanstack/react-router";
import { FileTerminal, Plus } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { useAddNotifierTool } from "~/api/notification.mutations";
import { useNotificationPlaces } from "~/api/notification.queries";
import { ErrorLine } from "~/components/error-line";
import { TrustBadge } from "~/components/script-to-trust-card";
import { Badge } from "~/components/ui/badge";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { NotifierName } from "~/features/settings/components/notifier-name";
import { ReviewToolLink } from "~/features/settings/components/review-tool-link";
import { SettingLine } from "~/features/settings/components/setting-line";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { cn } from "~/lib/cn";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

const NONE_OFFERED: readonly OfferedNotifierTool[] = [];

const ROW_ICON = "size-4 shrink-0 text-muted-foreground";

function OfferedBadges({
  tool: { problem, canChoose, canReply, trust },
}: {
  tool: OfferedNotifierTool;
}) {
  if (problem !== null) {
    return <Badge variant="destructive">Not valid</Badge>;
  }
  return (
    <>
      {(canChoose || canReply) && <Badge variant="hint">Can answer</Badge>}
      <TrustBadge trust={trust} />
    </>
  );
}

function OfferedDetail({
  tool: { problem, description, trust },
  changed,
}: {
  tool: OfferedNotifierTool;
  changed: boolean;
}) {
  if (changed) {
    return (
      <ErrorLine
        id="notifier-changed"
        text={MESSAGES["NOTIFICATION.TOOL_CHANGED"].text}
      />
    );
  }
  if (problem !== null) return problem;
  return (
    <>
      {description !== null && <p>{description}</p>}
      {trust !== "trusted" && <p>Adding it trusts its script as it is now.</p>}
    </>
  );
}

function OfferedGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <div id={id} className="pb-1 text-menu-label-muted">
        {title}
      </div>
      <div className="divide-y divide-border/60">{children}</div>
    </div>
  );
}

export function AddNotifierDialog({ onClose }: { onClose: () => void }) {
  const offered = useNotificationPlaces().data?.offered ?? NONE_OFFERED;
  const { agent, none } = useWritingAgent();
  const [changed, setChanged] = useState<string | null>(null);
  const add = useAddNotifierTool((error, { name }) => {
    notifyFailure(error, {
      code: "NOTIFICATION.TOOL_NOT_ADDED",
      values: { tool: name },
    });
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">Send notifications to a tool</DialogTitle>
          <DialogDescription scale="dialog">
            Any tool whose header says{" "}
            <span className="font-mono text-row">notifier: true</span>.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="max-h-[70dvh] overflow-y-auto">
          <div className="flex flex-col gap-5 pb-5">
            {offered.length > 0 && (
              <OfferedGroup title="Your tools">
                {offered.map((tool) => (
                  <SettingLine
                    key={tool.name}
                    icon={
                      <FileTerminal aria-hidden="true" className={ROW_ICON} />
                    }
                    title={
                      <>
                        <NotifierName name={tool.name} />
                        <OfferedBadges tool={tool} />
                      </>
                    }
                    detail={
                      <OfferedDetail
                        tool={tool}
                        changed={changed === tool.name}
                      />
                    }
                  >
                    {tool.problem !== null || changed === tool.name ? (
                      <ReviewToolLink name={tool.name} />
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Add ${tool.name}`}
                        disabled={add.isPending}
                        onClick={() => {
                          add.mutate(
                            { name: tool.name, fingerprint: tool.fingerprint },
                            {
                              onSuccess: ({ outcome }) => {
                                if (outcome === "added") onClose();
                                else setChanged(tool.name);
                              },
                            },
                          );
                        }}
                      >
                        Add
                      </Button>
                    )}
                  </SettingLine>
                ))}
              </OfferedGroup>
            )}
            <OfferedGroup
              title={
                none
                  ? "Write a new one"
                  : `Write a new one with ${agent?.shortLabel ?? "an agent"}`
              }
            >
              <SettingLine
                icon={<Plus aria-hidden="true" className={ROW_ICON} />}
                title="New tool"
                detail="Say where the notifications should go."
              >
                <Link
                  to="/flows/tools/new"
                  search={{ where: "personal", notifier: true }}
                  aria-label="Start a new tool"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                  )}
                >
                  Start
                </Link>
              </SettingLine>
            </OfferedGroup>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
