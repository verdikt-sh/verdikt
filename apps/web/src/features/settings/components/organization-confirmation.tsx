import type { Device, Member } from "@repo/sdk";

import { ConfirmDialog, type ConfirmFocus } from "~/components/confirm-dialog";
import { deviceName } from "~/lib/device-name";

export type Confirmation =
  | { kind: "remove"; member: Member; focus: ConfirmFocus }
  | { kind: "signOut"; device: Device; focus: ConfirmFocus };

type OrganizationConfirmationProps = {
  asked: Confirmation | null;
  organisation: string;
  onClose: () => void;
  onRemove: (member: Member) => void;
  onSignOut: (device: Device) => void;
};

export function OrganizationConfirmation({
  asked,
  organisation,
  onClose,
  onRemove,
  onSignOut,
}: OrganizationConfirmationProps) {
  if (asked === null) {
    return null;
  }
  if (asked.kind === "remove") {
    return (
      <ConfirmDialog
        title={`Remove ${asked.member.name} from ${organisation}?`}
        description="They are signed out of every device at once. Their documents stay."
        confirmLabel="Remove"
        focus={asked.focus}
        onClose={onClose}
        onConfirm={() => {
          onRemove(asked.member);
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      title={`Sign out of ${deviceName(asked.device)}?`}
      description="That device goes back to solo mode the next time it reaches the server. Its work stays on it."
      confirmLabel="Sign out"
      focus={asked.focus}
      onClose={onClose}
      onConfirm={() => {
        onSignOut(asked.device);
      }}
    />
  );
}
