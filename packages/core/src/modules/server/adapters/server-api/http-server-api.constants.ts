import type {
  AcceptAccessLinkRefusal,
  AppendSkillUsesRefusal,
  CommonRefusal,
  ForbiddenRefusal,
  InspectAccessLinkRefusal,
  MemberRefusal,
  PutConversationChunkRefusal,
  PutDocumentRefusal,
  ReadDocumentRefusal,
  RevokeAccessLinkRefusal,
  SignInRefusal,
  SignOutDeviceRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export interface RefusalRule<Refusal extends string> {
  when: string | number;
  reason: Refusal;
}

export const BUSY: RefusalRule<CommonRefusal> = { when: 429, reason: "busy" };

export const SIGN_IN_REFUSALS: readonly RefusalRule<SignInRefusal>[] = [
  { when: 400, reason: "credentials" },
  { when: 401, reason: "credentials" },
];

export const SIGN_OUT_DEVICE_REFUSALS: readonly RefusalRule<SignOutDeviceRefusal>[] =
  [{ when: "DEVICE.NOT_FOUND", reason: "device-gone" }];

export const INSPECT_ACCESS_LINK_REFUSALS: readonly RefusalRule<InspectAccessLinkRefusal>[] =
  [
    { when: "LINK.NOT_FOUND", reason: "link-unknown" },
    { when: 400, reason: "link-unknown" },
  ];

export const ACCEPT_ACCESS_LINK_REFUSALS: readonly RefusalRule<AcceptAccessLinkRefusal>[] =
  [
    { when: "LINK.USED", reason: "link-used" },
    { when: "LINK.EXPIRED", reason: "link-expired" },
    { when: "LINK.NOT_FOUND", reason: "link-unknown" },
    { when: "MEMBER.EMAIL_TAKEN", reason: "email-taken" },
    { when: "MEMBER.EMAIL_REQUIRED", reason: "email-required" },
    { when: 400, reason: "email-required" },
  ];

const FORBIDDEN_STATUS = 403;

export const FORBIDDEN_REFUSALS: readonly RefusalRule<ForbiddenRefusal>[] = [
  { when: FORBIDDEN_STATUS, reason: "forbidden" },
];

export const MEMBER_REFUSALS: readonly RefusalRule<MemberRefusal>[] = [
  { when: "MEMBER.NOT_FOUND", reason: "member-gone" },
  { when: "MEMBER.PROTECTED", reason: "forbidden" },
  { when: FORBIDDEN_STATUS, reason: "forbidden" },
];

export const REVOKE_ACCESS_LINK_REFUSALS: readonly RefusalRule<RevokeAccessLinkRefusal>[] =
  [
    { when: "LINK.NOT_FOUND", reason: "link-unknown" },
    { when: 400, reason: "link-unknown" },
    { when: FORBIDDEN_STATUS, reason: "forbidden" },
  ];

export const PUT_DOCUMENT_REFUSALS: readonly RefusalRule<PutDocumentRefusal>[] =
  [
    { when: "DOCUMENTS.HASH_MISMATCH", reason: "hash-mismatch" },
    { when: "DOCUMENTS.NOT_TEXT", reason: "not-text" },
  ];

export const PUT_CONVERSATION_CHUNK_REFUSALS: readonly RefusalRule<PutConversationChunkRefusal>[] =
  [
    { when: "CONVERSATIONS.HASH_MISMATCH", reason: "hash-mismatch" },
    { when: "CONVERSATIONS.TOO_LARGE", reason: "too-large" },
    { when: "CONVERSATIONS.CONFLICT", reason: "conflict" },
    { when: "CONVERSATIONS.STORE_FULL", reason: "store-full" },
  ];

export const APPEND_SKILL_USES_REFUSALS: readonly RefusalRule<AppendSkillUsesRefusal>[] =
  [{ when: 400, reason: "invalid" }];

export const READ_DOCUMENT_REFUSALS: readonly RefusalRule<ReadDocumentRefusal>[] =
  [{ when: "DOCUMENTS.NOT_FOUND", reason: "document-gone" }];

export const LINK_KINDS = {
  invite: "invitation",
  "first-admin": "first-admin",
  reset: "reset",
} as const;
