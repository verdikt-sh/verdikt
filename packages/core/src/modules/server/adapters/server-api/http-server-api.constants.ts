import type { SyncTable } from "@repo/core/libs/sync/sync-table";
import type {
  AcceptAccessLinkRefusal,
  AppendSkillUsesRefusal,
  PutFrictionsRefusal,
  CommonRefusal,
  DeleteConversationCopiesRefusal,
  ForbiddenRefusal,
  InspectAccessLinkRefusal,
  MemberRefusal,
  PutConversationChunkRefusal,
  PutDocumentRefusal,
  ReadConversationChunkRefusal,
  ReadDocumentRefusal,
  RevokeAccessLinkRefusal,
  SignInRefusal,
  SignOutDeviceRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { SetSendRuleRefusal } from "@repo/core/modules/server/domain/server/server-sending.types";
import type {
  SetStorageLimitRefusal,
  SetStoragePolicyRefusal,
  UndoStoragePolicyRefusal,
} from "@repo/core/modules/server/domain/server/server-storage.types";
import type { StartServerUpdateRefusal } from "@repo/core/modules/server/domain/server/server-update.types";
import { SIGN_IN_INVALID_EMAIL_CODE } from "@repo/server-contract/sign-in";

interface NamedRefusalRule<Refusal extends string> {
  when: string | number;
  reason: Refusal;
}

interface LoggedRefusalRule<
  Refusal extends string,
> extends NamedRefusalRule<Refusal> {
  log: true;
}

export type RefusalRule<Refusal extends string> =
  | NamedRefusalRule<Refusal>
  | LoggedRefusalRule<Refusal>;

export const SYNC_TABLES: readonly SyncTable[] = [
  "task",
  "comment_thread",
  "comment",
  "document",
  "task_activity",
  "automation_copy",
  "label_name",
];

export const BUSY: RefusalRule<CommonRefusal> = { when: 429, reason: "busy" };

export const MIGRATING = "SERVER.MIGRATING";

export const UNAUTHORIZED_STATUS = 401;

export const SERVER_ERROR_STATUS = 500;

export const SIGN_IN_REFUSALS: readonly RefusalRule<SignInRefusal>[] = [
  { when: SIGN_IN_INVALID_EMAIL_CODE, reason: "email-invalid" },
  { when: 401, reason: "credentials" },
  { when: 400, reason: "bad-request", log: true },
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

export const SET_STORAGE_POLICY_REFUSALS: readonly RefusalRule<SetStoragePolicyRefusal>[] =
  [
    { when: "STORAGE.CONFIRMATION_NEEDED", reason: "confirmation-needed" },
    { when: "STORAGE.POLICY_CHANGED", reason: "policy-changed" },
    { when: FORBIDDEN_STATUS, reason: "forbidden" },
  ];

export const UNDO_STORAGE_POLICY_REFUSALS: readonly RefusalRule<UndoStoragePolicyRefusal>[] =
  [
    { when: "STORAGE.NOTHING_PENDING", reason: "nothing-pending" },
    { when: "STORAGE.POLICY_CHANGED", reason: "policy-changed" },
    { when: FORBIDDEN_STATUS, reason: "forbidden" },
  ];

export const SET_STORAGE_LIMIT_REFUSALS: readonly RefusalRule<SetStorageLimitRefusal>[] =
  [
    { when: "STORAGE.POLICY_CHANGED", reason: "policy-changed" },
    { when: FORBIDDEN_STATUS, reason: "forbidden" },
  ];

export const SET_SEND_RULE_REFUSALS: readonly RefusalRule<SetSendRuleRefusal>[] =
  [
    { when: "SENDING.RULE_CHANGED", reason: "rule-changed" },
    { when: "SENDING.RULE_REFUSED", reason: "rule-refused" },
    { when: FORBIDDEN_STATUS, reason: "forbidden" },
  ];

export const START_SERVER_UPDATE_REFUSALS: readonly RefusalRule<StartServerUpdateRefusal>[] =
  [
    { when: "SERVER_UPDATE.NOT_OFFERED", reason: "not-offered" },
    { when: "SERVER_UPDATE.VERSION_REFUSED", reason: "version-refused" },
    { when: "SERVER_UPDATE.RUNNING", reason: "running" },
    { when: "SERVER_UPDATE.NOT_ALLOWED", reason: "not-allowed" },
    { when: "SERVER_UPDATE.PINNED", reason: "pinned" },
    { when: "SERVER_UPDATE.OTHER_IMAGE", reason: "other-image" },
    { when: "SERVER_UPDATE.HOST_UNREACHABLE", reason: "host-unreachable" },
    { when: "SERVER_UPDATE.RELEASE_UNREAD", reason: "release-unread" },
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
    { when: "DOCUMENTS.KIND_NOT_KEPT", reason: "kind-not-kept" },
    { when: "DOCUMENTS.TOO_LARGE", reason: "too-large" },
  ];

export const PUT_CONVERSATION_CHUNK_REFUSALS: readonly RefusalRule<PutConversationChunkRefusal>[] =
  [
    { when: "CONVERSATIONS.HASH_MISMATCH", reason: "hash-mismatch" },
    { when: "CONVERSATIONS.TOO_LARGE", reason: "too-large" },
    { when: "CONVERSATIONS.CONFLICT", reason: "conflict" },
    { when: "CONVERSATIONS.STORE_FULL", reason: "store-full" },
  ];

export const DELETE_CONVERSATION_COPIES_REFUSALS: readonly RefusalRule<DeleteConversationCopiesRefusal>[] =
  [{ when: SERVER_ERROR_STATUS, reason: "unfinished" }];

export const LIST_SIDE_FILES_REFUSALS: readonly RefusalRule<"copy-gone">[] = [
  { when: "CONVERSATIONS.NOT_FOUND", reason: "copy-gone" },
];

export const READ_CONVERSATION_CHUNK_REFUSALS: readonly RefusalRule<ReadConversationChunkRefusal>[] =
  [
    { when: "CONVERSATIONS.NOT_FOUND", reason: "copy-gone" },
    { when: "CONVERSATIONS.CHUNK_GONE", reason: "chunk-gone" },
  ];

export const APPEND_SKILL_USES_REFUSALS: readonly RefusalRule<AppendSkillUsesRefusal>[] =
  [{ when: 400, reason: "invalid" }];

export const PUT_FRICTIONS_REFUSALS: readonly RefusalRule<PutFrictionsRefusal>[] =
  [{ when: 400, reason: "invalid" }];

export const READ_DOCUMENT_REFUSALS: readonly RefusalRule<ReadDocumentRefusal>[] =
  [{ when: "DOCUMENTS.NOT_FOUND", reason: "document-gone" }];

export const LINK_KINDS = {
  invite: "invitation",
  "first-admin": "first-admin",
  reset: "reset",
} as const;
