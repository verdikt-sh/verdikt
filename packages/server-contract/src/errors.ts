import { z } from "zod";

export const SERVER_ERROR_CODES = {
  AUTH_UNAUTHORIZED: "AUTH.UNAUTHORIZED",
  AUTH_FORBIDDEN: "AUTH.FORBIDDEN",
  AUTH_ORIGIN_REFUSED: "AUTH.ORIGIN_REFUSED",
  SERVER_MIGRATING: "SERVER.MIGRATING",
  SERVER_RATE_LIMITED: "SERVER.RATE_LIMITED",
  LINK_NOT_FOUND: "LINK.NOT_FOUND",
  LINK_USED: "LINK.USED",
  LINK_EXPIRED: "LINK.EXPIRED",
  MEMBER_EMAIL_TAKEN: "MEMBER.EMAIL_TAKEN",
  MEMBER_EMAIL_REQUIRED: "MEMBER.EMAIL_REQUIRED",
  MEMBER_NOT_FOUND: "MEMBER.NOT_FOUND",
  MEMBER_PROTECTED: "MEMBER.PROTECTED",
  DEVICE_NOT_FOUND: "DEVICE.NOT_FOUND",
  SYNC_MUTATION_OUT_OF_ORDER: "SYNC.MUTATION_OUT_OF_ORDER",
  SYNC_CLIENT_NOT_YOURS: "SYNC.CLIENT_NOT_YOURS",
  DOCUMENTS_HASH_MISMATCH: "DOCUMENTS.HASH_MISMATCH",
  DOCUMENTS_NOT_TEXT: "DOCUMENTS.NOT_TEXT",
  DOCUMENTS_NOT_FOUND: "DOCUMENTS.NOT_FOUND",
  DOCUMENTS_KIND_NOT_KEPT: "DOCUMENTS.KIND_NOT_KEPT",
  DOCUMENTS_TOO_LARGE: "DOCUMENTS.TOO_LARGE",
  CONVERSATIONS_HASH_MISMATCH: "CONVERSATIONS.HASH_MISMATCH",
  CONVERSATIONS_TOO_LARGE: "CONVERSATIONS.TOO_LARGE",
  CONVERSATIONS_CONFLICT: "CONVERSATIONS.CONFLICT",
  CONVERSATIONS_STORE_FULL: "CONVERSATIONS.STORE_FULL",
  CONVERSATIONS_NOT_FOUND: "CONVERSATIONS.NOT_FOUND",
  CONVERSATIONS_CHUNK_GONE: "CONVERSATIONS.CHUNK_GONE",
  STORAGE_CONFIRMATION_NEEDED: "STORAGE.CONFIRMATION_NEEDED",
  STORAGE_POLICY_CHANGED: "STORAGE.POLICY_CHANGED",
  STORAGE_STOP_REFUSED: "STORAGE.STOP_REFUSED",
  STORAGE_NOTHING_PENDING: "STORAGE.NOTHING_PENDING",
  SENDING_RULE_CHANGED: "SENDING.RULE_CHANGED",
  SENDING_RULE_REFUSED: "SENDING.RULE_REFUSED",
  SKILL_USES_PERSONAL: "SKILL_USES.PERSONAL",
  SERVER_UPDATE_NOT_OFFERED: "SERVER_UPDATE.NOT_OFFERED",
  SERVER_UPDATE_VERSION_REFUSED: "SERVER_UPDATE.VERSION_REFUSED",
  SERVER_UPDATE_RELEASE_UNREAD: "SERVER_UPDATE.RELEASE_UNREAD",
  SERVER_UPDATE_RUNNING: "SERVER_UPDATE.RUNNING",
  SERVER_UPDATE_NOT_ALLOWED: "SERVER_UPDATE.NOT_ALLOWED",
  SERVER_UPDATE_PINNED: "SERVER_UPDATE.PINNED",
  SERVER_UPDATE_OTHER_IMAGE: "SERVER_UPDATE.OTHER_IMAGE",
  SERVER_UPDATE_HOST_UNREACHABLE: "SERVER_UPDATE.HOST_UNREACHABLE",
} as const;

export type ServerErrorCode =
  (typeof SERVER_ERROR_CODES)[keyof typeof SERVER_ERROR_CODES];

export const RETRY_AFTER_SECONDS = 2;

export const retryLaterSchema = z.object({
  retryAfterSeconds: z.number().int().min(0),
});

export type RetryLater = z.infer<typeof retryLaterSchema>;

export const commonErrors = {
  [SERVER_ERROR_CODES.AUTH_UNAUTHORIZED]: {
    status: 401,
    message: "Sign in to the server first.",
  },
  [SERVER_ERROR_CODES.AUTH_FORBIDDEN]: {
    status: 403,
    message: "Your role does not allow this.",
  },
  [SERVER_ERROR_CODES.SERVER_MIGRATING]: {
    status: 503,
    message: "The server is updating its database. Try again shortly.",
    data: retryLaterSchema,
  },
  [SERVER_ERROR_CODES.SERVER_RATE_LIMITED]: {
    status: 429,
    message: "Too many attempts. Try again shortly.",
    data: retryLaterSchema,
  },
} as const;

export const signInErrors = {
  [SERVER_ERROR_CODES.AUTH_ORIGIN_REFUSED]: {
    status: 403,
    message: "This server refuses a sign-in sent by a page of another site.",
  },
} as const;

export const linkErrors = {
  [SERVER_ERROR_CODES.LINK_NOT_FOUND]: {
    status: 404,
    message: "This link does not exist on this server.",
  },
  [SERVER_ERROR_CODES.LINK_USED]: {
    status: 409,
    message: "This link was already used.",
  },
  [SERVER_ERROR_CODES.LINK_EXPIRED]: {
    status: 410,
    message: "This link has expired.",
  },
} as const;

export const memberErrors = {
  [SERVER_ERROR_CODES.MEMBER_EMAIL_TAKEN]: {
    status: 409,
    message: "A member of this organization already uses this email.",
  },
  [SERVER_ERROR_CODES.MEMBER_EMAIL_REQUIRED]: {
    status: 400,
    message: "This invitation needs the email of the person who joins.",
  },
  [SERVER_ERROR_CODES.MEMBER_NOT_FOUND]: {
    status: 404,
    message: "This member is not in the organization.",
  },
  [SERVER_ERROR_CODES.MEMBER_PROTECTED]: {
    status: 403,
    message: "Nobody can do this to themselves or to the owner.",
  },
} as const;

export const deviceErrors = {
  [SERVER_ERROR_CODES.DEVICE_NOT_FOUND]: {
    status: 404,
    message: "This device is not signed in to your account.",
  },
} as const;

export const mutationOutOfOrderSchema = z.object({
  lastMutationId: z.number().int().min(0),
});

export type MutationOutOfOrder = z.infer<typeof mutationOutOfOrderSchema>;

export const syncErrors = {
  [SERVER_ERROR_CODES.SYNC_MUTATION_OUT_OF_ORDER]: {
    status: 409,
    message:
      "These mutations do not follow the last one the server applied for this client.",
    data: mutationOutOfOrderSchema,
  },
  [SERVER_ERROR_CODES.SYNC_CLIENT_NOT_YOURS]: {
    status: 403,
    message: "This sync client belongs to another member.",
  },
} as const;

export const documentUploadErrors = {
  [SERVER_ERROR_CODES.DOCUMENTS_HASH_MISMATCH]: {
    status: 400,
    message: "This content does not have the hash it was sent under.",
  },
  [SERVER_ERROR_CODES.DOCUMENTS_NOT_TEXT]: {
    status: 400,
    message: "A document must be UTF-8 text without a NUL character.",
  },
  [SERVER_ERROR_CODES.DOCUMENTS_KIND_NOT_KEPT]: {
    status: 400,
    message: "This server does not keep documents of this kind.",
  },
  [SERVER_ERROR_CODES.DOCUMENTS_TOO_LARGE]: {
    status: 400,
    message: "This document is larger than this server keeps.",
  },
} as const;

export const documentReadErrors = {
  [SERVER_ERROR_CODES.DOCUMENTS_NOT_FOUND]: {
    status: 404,
    message: "This document does not exist or you cannot read it.",
  },
} as const;

export const conversationChunkErrors = {
  [SERVER_ERROR_CODES.CONVERSATIONS_HASH_MISMATCH]: {
    status: 400,
    message:
      "This chunk does not unzip to bytes with the hash it was sent under.",
  },
  [SERVER_ERROR_CODES.CONVERSATIONS_TOO_LARGE]: {
    status: 400,
    message:
      "This chunk or the conversation it belongs to is larger than the server keeps.",
  },
  [SERVER_ERROR_CODES.CONVERSATIONS_CONFLICT]: {
    status: 409,
    message: "This chunk does not follow the copy it names: start a new copy.",
  },
  [SERVER_ERROR_CODES.CONVERSATIONS_STORE_FULL]: {
    status: 507,
    message:
      "The server has no room for more conversations now. Try again later.",
  },
} as const;

export const conversationReadErrors = {
  [SERVER_ERROR_CODES.CONVERSATIONS_NOT_FOUND]: {
    status: 404,
    message: "This conversation copy does not exist or you cannot read it.",
  },
  [SERVER_ERROR_CODES.CONVERSATIONS_CHUNK_GONE]: {
    status: 410,
    message: "The server no longer keeps this chunk of the conversation.",
  },
} as const;

export const skillUsesErrors = {
  [SERVER_ERROR_CODES.SKILL_USES_PERSONAL]: {
    status: 400,
    message: "A personal skill use never leaves its device.",
  },
} as const;

export const flowStepStartsErrors = {
  [SERVER_ERROR_CODES.SKILL_USES_PERSONAL]: {
    status: 400,
    message: "The flow step start of a personal flow never leaves its device.",
  },
} as const;

export const storagePolicyErrors = {
  [SERVER_ERROR_CODES.STORAGE_CONFIRMATION_NEEDED]: {
    status: 409,
    message: "This policy deletes what the server keeps: confirm it first.",
  },
  [SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED]: {
    status: 409,
    message: "This policy changed since it was read: read it again.",
  },
  [SERVER_ERROR_CODES.STORAGE_STOP_REFUSED]: {
    status: 400,
    message: "This kind only deletes its oldest once it is full.",
  },
} as const;

export const storageUndoErrors = {
  [SERVER_ERROR_CODES.STORAGE_NOTHING_PENDING]: {
    status: 409,
    message: "No deletion is waiting for this kind: nothing to undo.",
  },
  [SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED]:
    storagePolicyErrors[SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED],
} as const;

export const storageLimitErrors = {
  [SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED]:
    storagePolicyErrors[SERVER_ERROR_CODES.STORAGE_POLICY_CHANGED],
} as const;

export const sendingErrors = {
  [SERVER_ERROR_CODES.SENDING_RULE_CHANGED]: {
    status: 409,
    message: "The rules changed since they were read: read them again.",
  },
  [SERVER_ERROR_CODES.SENDING_RULE_REFUSED]: {
    status: 400,
    message: "The load of a computer is never required.",
  },
} as const;

export const serverUpdateErrors = {
  [SERVER_ERROR_CODES.SERVER_UPDATE_NOT_OFFERED]: {
    status: 409,
    message: "This server cannot update itself: update it by hand.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_VERSION_REFUSED]: {
    status: 409,
    message:
      "The server only updates to a stable release above the one it runs.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_RELEASE_UNREAD]: {
    status: 409,
    message:
      "The server could not check on GitHub that this release is still published.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_RUNNING]: {
    status: 409,
    message: "The server is already being updated.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_NOT_ALLOWED]: {
    status: 409,
    message: "What runs the server does not let it update itself.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_PINNED]: {
    status: 409,
    message: "The traffic of the server is held on one revision.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_OTHER_IMAGE]: {
    status: 409,
    message: "The server does not run the published image.",
  },
  [SERVER_ERROR_CODES.SERVER_UPDATE_HOST_UNREACHABLE]: {
    status: 409,
    message: "What runs the server did not answer.",
  },
} as const;

export const SYNC_REFUSAL_CODES = {
  UNKNOWN_MUTATION: "SYNC.UNKNOWN_MUTATION",
  INVALID_ARGUMENTS: "SYNC.INVALID_ARGUMENTS",
  NOT_OWNER: "SYNC.NOT_OWNER",
  PARENT_NOT_FOUND: "SYNC.PARENT_NOT_FOUND",
  BLOB_NOT_FOUND: "SYNC.BLOB_NOT_FOUND",
} as const;

export type SyncRefusalCode =
  (typeof SYNC_REFUSAL_CODES)[keyof typeof SYNC_REFUSAL_CODES];
