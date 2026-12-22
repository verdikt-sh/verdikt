import type { ServerRole } from "@repo/sdk";
import { type ReactNode, useEffect, useRef } from "react";

import { PageHeader } from "~/components/app-shell/page";
import { MemberAvatar } from "~/components/member-avatar";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useConfirm } from "~/hooks/use-confirm";
import { capitalized } from "~/lib/capitalized";
import { ROLE_LABELS } from "~/lib/role-labels";
import { THIS_DEVICE } from "~/lib/secret-place";

type ConnectedMember = {
  name: string | null;
  email: string;
  role: ServerRole;
};

type AlreadyConnectedProps = {
  kind: "invitation" | "first-admin" | "reset";
  organisation: string;
  host: string;
  invitedBy: string | null;
  email: string | null;
  member: ConnectedMember;
  onBack: () => void;
  onOpenSettings: () => void;
};

type Header = { title: string; description: ReactNode };

function headerOf({
  kind,
  organisation,
  host,
  invitedBy,
  email,
}: Omit<
  AlreadyConnectedProps,
  "member" | "onBack" | "onOpenSettings"
>): Header {
  if (kind === "reset") {
    return {
      title: "This reset link is for another account",
      description: `It resets the password of ${email ?? "another account"}. ${capitalized(THIS_DEVICE.device)} is connected to ${organisation} as:`,
    };
  }
  const server = (
    <span className="font-mono text-command leading-5">{host}</span>
  );
  const who =
    kind === "invitation" && invitedBy !== null
      ? `${invitedBy} invited someone to`
      : "This link is for";
  return {
    title: `You're already in ${organisation}`,
    description: (
      <>
        {who} {organisation} on {server}. {capitalized(THIS_DEVICE.device)} is
        connected to it as:
      </>
    ),
  };
}

function whoseTasks(name: string | null): string {
  const first = name?.trim().split(/\s+/u)[0];
  return first === undefined || first === "" ? "Your" : `${first}'s`;
}

export function AlreadyConnected({
  member,
  onBack,
  onOpenSettings,
  ...link
}: AlreadyConnectedProps) {
  const back = useRef<HTMLButtonElement>(null);
  const header = headerOf(link);

  useEffect(() => {
    back.current?.focus();
  }, []);
  useConfirm(onBack, true);

  return (
    <>
      <PageHeader
        scale="blocking"
        title={header.title}
        description={header.description}
      />
      <div className="flex flex-col gap-5">
        <Card size="sm">
          <div className="flex items-center gap-3 px-3">
            <MemberAvatar name={member.name ?? member.email} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-item-title">
                {member.name ?? member.email}
              </div>
              {member.name !== null && (
                <div className="truncate text-note-muted">{member.email}</div>
              )}
            </div>
            <Badge variant="hint">{ROLE_LABELS[member.role]}</Badge>
          </div>
        </Card>
        <p className="text-body">
          To join as someone else, disconnect first in Settings › Organization.{" "}
          {whoseTasks(member.name)} tasks then come back to Personal on{" "}
          {THIS_DEVICE.device}.
        </p>
        <div className="flex items-center gap-3">
          <Button ref={back} size="sm" onClick={onBack}>
            Back to Verdikt
            <ShortcutHint id="confirm" tone="on-primary" className="ml-1" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onOpenSettings}>
            Open Settings › Organization
          </Button>
        </div>
      </div>
    </>
  );
}
