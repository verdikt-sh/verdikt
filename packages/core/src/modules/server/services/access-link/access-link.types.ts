import type { AppLinkKind } from "@repo/server-contract/app-link";
import type { SendKind, SendRule } from "@repo/server-contract/send-rule";

export type AccessLinkKind = "invitation" | "first-admin" | "reset";

export type AccessLinkState = "valid" | "used" | "expired" | "unknown";

export interface AccessLink {
  kind: AccessLinkKind;
  state: AccessLinkState;
  organisation: string | null;
  host: string;
  origin: string | null;
  invitedBy: string | null;
  email: string | null;
  copiesConversations: boolean;
  sendRules: { kind: SendKind; rule: SendRule }[] | null;
}

export interface OpenedAccessLink {
  kind: AppLinkKind;
  server: string;
  token: string;
}

export type AccessLinkTarget = Pick<AccessLink, "kind" | "host">;

export interface AccessLinkPassword {
  email: string | null;
  password: string;
  name: string | null;
}

export interface Joined {
  orgId: string;
}
