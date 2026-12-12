import { ORPCError } from "@orpc/client";

export const EXCEPTION_CODES = [
  "GENERIC.ARGUMENT_INVALID",
  "GENERIC.ARGUMENT_NOT_PROVIDED",
  "GENERIC.ARGUMENT_OUT_OF_RANGE",
  "GENERIC.VERSIONED_JSON_INVALID",
  "GENERIC.VERSIONED_JSON_FROM_NEWER_VERSION",
  "TERMINAL.GONE",
  "TERMINAL.LIMIT_REACHED",
  "SERVER.UNREACHABLE",
  "SERVER.APP_TOO_OLD",
  "SERVER.TOO_OLD",
  "SERVER.SESSION_ENDED",
  "SERVER.SIGN_IN_REFUSED",
  "SERVER.ADDRESS_INVALID",
  "SERVER.KEYCHAIN_UNAVAILABLE",
  "SERVER.TOO_MANY_ATTEMPTS",
  "SERVER.ACCESS_LINK_SPENT",
  "SERVER.EMAIL_TAKEN",
  "SERVER.EMAIL_REQUIRED",
  "SERVER.NOT_ALLOWED",
  "SERVER.MEMBER_GONE",
  "SERVER.EMAIL_INVALID",
  "SERVER.SIGN_IN_FAILED",
  "SERVER.ORIGIN_TAKEN",
  "GIT.MISSING",
  "GIT.TOO_OLD",
  "DATABASE.DISK_FULL",
  "REPO.NOT_A_REPOSITORY",
  "REPO.GONE",
  "SCRIPT.WORKTREE_NOT_READY",
  "PORT.NONE_FREE",
  "SCRIPT.LAUNCH_NOT_PASSED",
  "TASK.OFF",
  "PROCESS.CWD_INVALID",
  "CLAUDE_CODE.MISSING",
  "CLAUDE_CODE.MODEL_NOT_LISTED",
  "SESSION.OFF",
  "SESSION.ALREADY_RUNNING",
  "SESSION.CONVERSATION_NOT_FOUND",
  "SESSION.TASK_ARCHIVED",
  "SESSION.LOCK_NOT_READY",
  "SESSION.TASK_PUT_DOWN",
  "OPEN_IN.WORKTREE_NOT_READY",
  "OPEN_IN.FOLDER_MISSING",
  "OPEN_IN.APP_MISSING",
  "OPEN_IN.COMMAND_FAILED",
  "DOCUMENT.NOT_DELETABLE",
  "DOCUMENT.TASK_FOLDER_READ_ONLY",
  "COMMENT.THREAD_NOT_FOUND",
  "COMMENT.DOCUMENT_REFUSED",
  "COMMENT.NOT_FOUND",
  "COMMENT.NOT_THE_AUTHOR",
  "COMMENT.ID_TAKEN",
  "EXPORT.FAILED",
  "EXPORT.NOT_FOUND",
  "TEAM.DOCUMENT_UNAVAILABLE",
  "TEAM.MEMBER_TASK_GONE",
  "TEAM.PICK_UP_REPO_UNKNOWN",
  "TEAM.NOT_PICKED_UP",
  "SESSION.MEMBER_TASK_GONE",
  "TASK.PICKED_UP_WORKTREE_NOT_READY",
  "FLOW.NOT_FOUND",
  "TASK.NOT_PERSONAL",
  "TASK.ORGANISATION_NOT_CONNECTED",
] as const;

export type ExceptionCode = (typeof EXCEPTION_CODES)[number];

const exceptionCodes: ReadonlySet<unknown> = new Set(EXCEPTION_CODES);

export function isExceptionCode(code: unknown): code is ExceptionCode {
  return exceptionCodes.has(code);
}

export function exceptionCodeOf(error: unknown): ExceptionCode | null {
  if (!(error instanceof ORPCError)) {
    return null;
  }
  const code: unknown = error.code;
  return isExceptionCode(code) ? code : null;
}

export class HostUnavailableError extends Error {
  public constructor() {
    super("the Verdikt host is not running");
    this.name = "HostUnavailableError";
  }
}

export function isHostUnavailable(error: unknown): boolean {
  return error instanceof HostUnavailableError;
}

export class HostConnectionLostError extends Error {
  public constructor(options?: ErrorOptions) {
    super("the Verdikt host stopped before it answered", options);
    this.name = "HostConnectionLostError";
  }
}

export function isHostConnectionLost(error: unknown): boolean {
  return error instanceof HostConnectionLostError;
}
