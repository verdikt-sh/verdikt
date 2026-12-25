import type { Member, ServerConnection } from "@repo/sdk";

import { InviteDialog } from "~/features/settings/components/invite-dialog";
import { ResetPasswordDialog } from "~/features/settings/components/reset-password-dialog";
import { memberValuesOf } from "~/features/settings/hooks/use-member-refusal";
import { notify } from "~/lib/notify";

export type OpenMemberDialog =
  | { kind: "invite"; opener: HTMLElement | null }
  | { kind: "reset"; member: Member; opener: HTMLElement | null };

type MemberDialogsProps = {
  open: OpenMemberDialog | null;
  connection: ServerConnection;
  onClose: () => void;
  onRefused: (error: unknown, member?: Member) => void;
  onFailed: (error: unknown, member: Member) => void;
};

export function MemberDialogs({
  open,
  connection,
  onClose,
  onRefused,
  onFailed,
}: MemberDialogsProps) {
  if (open === null) {
    return null;
  }
  if (open.kind === "invite") {
    return (
      <InviteDialog
        orgId={connection.orgId}
        values={{
          ...memberValuesOf(connection),
          organisation: connection.organisation.name,
        }}
        opener={open.opener}
        onClose={onClose}
        onCopied={() => {
          onClose();
          notify("INVITATION.COPIED");
        }}
        onRefused={(error) => {
          onRefused(error);
        }}
      />
    );
  }
  const { member } = open;
  return (
    <ResetPasswordDialog
      orgId={connection.orgId}
      member={member}
      values={memberValuesOf(connection)}
      opener={open.opener}
      onClose={onClose}
      onCopied={() => {
        onClose();
        notify("RESET_LINK.COPIED", { name: member.name });
      }}
      onRefused={(error) => {
        onRefused(error, member);
      }}
      onFailed={(error) => {
        onFailed(error, member);
      }}
    />
  );
}
