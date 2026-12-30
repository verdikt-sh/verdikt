import type { OtherMemberData } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

export type OtherMemberCode =
  | "OTHER_MEMBER.CONNECTED"
  | "OTHER_MEMBER.JOINED"
  | "OTHER_MEMBER.PASSWORD_SET";

export const OTHER_MEMBER_MESSAGES = {
  "OTHER_MEMBER.CONNECTED": {
    text: "{organisation} is connected as {name}. {action}",
    action: "Disconnect it first.",
  },
  "OTHER_MEMBER.JOINED": {
    text: "Your account is ready, but {device} still holds {name}'s work in {organisation}. {action}, then connect as {joining} in Settings › Organizations.",
    action: "Remove {organisation} from {device}",
  },
  "OTHER_MEMBER.PASSWORD_SET": {
    text: "Your new password is set, but {device} still holds {name}'s work in {organisation}. {action}, then connect as {joining} in Settings › Organizations.",
    action: "Remove {organisation} from {device}",
  },
} as const satisfies Record<OtherMemberCode, Message>;

export function otherMemberValues({
  organisation,
  name,
  email,
}: OtherMemberData): Readonly<Record<string, string>> {
  return {
    organisation,
    name: name ?? email ?? "another member",
    email: email ?? name ?? "another member",
  };
}
