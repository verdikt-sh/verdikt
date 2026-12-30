import { DynamicLink, ORPCError } from "@orpc/client";
import type { ClientLink } from "@orpc/client";

import { createUuidV7 } from "./uuid-v7.js";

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
  "SERVER.OTHER_MEMBER",
  "STORAGE.CONFIRMATION_NEEDED",
  "STORAGE.POLICY_CHANGED",
  "SERVER_UPDATE.NOT_OFFERED",
  "SERVER_UPDATE.VERSION_REFUSED",
  "SERVER_UPDATE.RUNNING",
  "SERVER_UPDATE.NOT_ALLOWED",
  "SERVER_UPDATE.PINNED",
  "SERVER_UPDATE.OTHER_IMAGE",
  "SERVER_UPDATE.HOST_UNREACHABLE",
  "SERVER_UPDATE.RELEASE_UNREAD",
  "GIT.MISSING",
  "GIT.TOO_OLD",
  "DATABASE.DISK_FULL",
  "REPO.NOT_A_REPOSITORY",
  "REPO.GONE",
  "REPO.BRANCH_GONE",
  "SCRIPT.WORKTREE_NOT_READY",
  "PORT.NONE_FREE",
  "SCRIPT.LAUNCH_NOT_PASSED",
  "CHECKPOINT.CODE_STAYS",
  "TASK.OFF",
  "PROCESS.CWD_INVALID",
  "AGENT.NOT_SET_UP",
  "AGENT.WITHOUT_SESSIONS",
  "AGENT.WITHOUT_COMMAND",
  "AGENT.CANNOT_LOCK",
  "AGENT.CANNOT_PLAY_STEP",
  "AGENT.SKILLS_UNREAD",
  "AGENT.MISSING",
  "AGENT.MODEL_NOT_LISTED",
  "AGENT_ACCOUNT.NOT_FOUND",
  "AGENT_ACCOUNT.NOT_OFFERED",
  "AGENT_ACCOUNT.OWN",
  "AGENT_ACCOUNT.PLAYS_FLOW_STEP",
  "AGENT_ACCOUNT.SIGN_IN_NOT_RUNNING",
  "AGENT_ACCOUNT.SIGN_OUT_FAILED",
  "SESSION.RUNS_ONCE",
  "SESSION.SKILL_FILE_MISSING",
  "SESSION.OFF",
  "SESSION.ALREADY_RUNNING",
  "SESSION.WAITING_FOR_INPUT",
  "SESSION.NOT_READY",
  "SESSION.CONVERSATION_NOT_FOUND",
  "SESSION.CONVERSATION_OUTDATED",
  "SESSION.CONVERSATION_UNREACHABLE",
  "SESSION.TASK_ARCHIVED",
  "SESSION.LOCK_NOT_READY",
  "SESSION.TASK_PUT_DOWN",
  "OPEN_IN.WORKTREE_NOT_READY",
  "OPEN_IN.FOLDER_MISSING",
  "OPEN_IN.APP_MISSING",
  "OPEN_IN.COMMAND_FAILED",
  "COMMAND_INSTALL.IN_THE_WAY",
  "COMMAND_INSTALL.NOT_WRITTEN",
  "COMMAND_INSTALL.UNAVAILABLE",
  "DOCUMENT.NOT_DELETABLE",
  "DOCUMENT.TASK_FOLDER_READ_ONLY",
  "DOCUMENT.TOO_LARGE_TO_SHOW",
  "DOCUMENT.NOT_DRAWN",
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
  "FLOW_START.NOT_TRUSTED",
  "FLOW_START.SCRIPT_GONE",
  "FLOW_START.SCRIPT_UNREADABLE",
  "FLOW_START.AGENT_MISSING",
  "FLOW_START.MISSING",
  "FLOW_START.REFUSED",
  "FLOW_START.NEEDS_OWN_TASK",
  "FLOW_START.SECRETS",
  "FLOW_START.SIGN_IN",
  "FLOW.VALUE_REFUSED",
  "FLOW.RUN_STALE",
  "FLOW.STEP_ENDED_WELL",
  "FLOW.STEP_IN_CONFLICT",
  "FLOW.CHILD_RUN_OVER",
  "FLOW.WORKTREE_NOT_BACK",
  "FLOW.LOCAL_NOT_DISCARDED",
  "FLOW.NOT_DELETED",
  "FLOW.FILE_NOT_DELETED",
  "FLOW.FOLDER_NOT_MADE",
  "FLOW.NAME_REFUSED",
  "FLOW.NAME_TAKEN",
  "AUTOMATION.NOT_FOUND",
  "NOTIFIER_TOOL.NOT_FOUND",
  "AUTOMATION.REPO_NOT_CONNECTED",
  "FLOW_RUN.UNREADABLE",
  "TOOL.NOT_FOUND",
  "TOOL.IN_LINKED_FOLDER",
  "TOOL.NOT_DELETED",
  "TOOL.NAME_REFUSED",
  "TOOL.NAME_TAKEN",
  "TOOL.NOT_CREATED",
  "TOOL.FOLDER_OUTSIDE",
  "TOOL.FILE_NOT_OPENED",
  "TOOL.CALL_NOT_FOUND",
  "TOOL.TRUST_NEEDS_PERSON",
  "TASK.NOT_PERSONAL",
  "TASK.ORGANISATION_NOT_CONNECTED",
  "LABEL.NOT_YOURS",
  "LABEL.REFUSED",
  "LABEL.NAMES_NOT_YOURS",
  "LABEL.KEY_TAKEN",
  "LABEL.NAMED_SINCE",
  "TASK.FOLDER_MISSING",
  "PROBLEM_REPORT.NOT_SENT",
  "PROBLEM_REPORT.SEARCH_FAILED",
  "PROBLEM_REPORT.GH_NOT_SIGNED_IN",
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

export interface OtherMemberData {
  orgId: string;
  organisation: string;
  name: string | null;
  email: string | null;
}

interface FlowScriptsData {
  scripts: string[];
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || isString(value);
}

function otherMemberIn(data: object): OtherMemberData | null {
  const orgId: unknown = Reflect.get(data, "orgId");
  const organisation: unknown = Reflect.get(data, "organisation");
  const name: unknown = Reflect.get(data, "name");
  const email: unknown = Reflect.get(data, "email");
  return isString(orgId) &&
    isString(organisation) &&
    isStringOrNull(name) &&
    isStringOrNull(email)
    ? { orgId, organisation, name, email }
    : null;
}

function flowScriptsIn(data: object): FlowScriptsData | null {
  const scripts: unknown = Reflect.get(data, "scripts");
  return Array.isArray(scripts) && scripts.every(isString) ? { scripts } : null;
}

interface CodeStaysData {
  reason: string;
}

function codeStaysIn(data: object): CodeStaysData | null {
  const reason: unknown = Reflect.get(data, "reason");
  return isString(reason) ? { reason } : null;
}

interface DataByCode {
  "SERVER.OTHER_MEMBER": OtherMemberData;
  "FLOW_START.SCRIPT_GONE": FlowScriptsData;
  "FLOW_START.SCRIPT_UNREADABLE": FlowScriptsData;
  "CHECKPOINT.CODE_STAYS": CodeStaysData;
}

const EXCEPTION_DATA_READERS: {
  readonly [C in keyof DataByCode]: (data: object) => DataByCode[C] | null;
} = {
  "SERVER.OTHER_MEMBER": otherMemberIn,
  "FLOW_START.SCRIPT_GONE": flowScriptsIn,
  "FLOW_START.SCRIPT_UNREADABLE": flowScriptsIn,
  "CHECKPOINT.CODE_STAYS": codeStaysIn,
};

export type ExceptionCodeWithData = ExceptionCode & keyof DataByCode;

export type ExceptionData<C extends ExceptionCodeWithData> = DataByCode[C];

export function exceptionDataOf<C extends ExceptionCodeWithData>(
  error: unknown,
  code: C,
): ExceptionData<C> | null {
  if (exceptionCodeOf(error) !== code) {
    return null;
  }
  const data: unknown = error instanceof ORPCError ? error.data : null;
  return typeof data === "object" && data !== null
    ? EXCEPTION_DATA_READERS[code](data)
    : null;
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

export const REQUEST_ID_HEADER = "x-request-id";

export interface FailedRequest {
  readonly requestId: string;
  readonly procedure: string;
  readonly sessionId: string | null;
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

const failedRequests = new WeakMap<object, FailedRequest>();

export function failedRequestOf(error: unknown): FailedRequest | null {
  return typeof error === "object" && error !== null
    ? (failedRequests.get(error) ?? null)
    : null;
}

export function isStream(value: unknown): value is AsyncIterator<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "next") === "function" &&
    typeof Reflect.get(value, Symbol.asyncIterator) === "function"
  );
}

export function streamRethrowing(
  stream: AsyncIterator<unknown>,
  rethrow: (error: unknown) => never,
): AsyncIterableIterator<unknown> {
  const ending: AsyncIterableIterator<unknown> = {
    next: async () => stream.next().catch(rethrow),
    return: async (value?: unknown) =>
      (await stream.return?.(value)) ?? { done: true, value },
    [Symbol.asyncIterator]: () => ending,
  };
  return ending;
}

function sessionIdIn(input: unknown): string | null {
  if (typeof input !== "object" || input === null) {
    return null;
  }
  const sessionId: unknown = Reflect.get(input, "sessionId");
  return typeof sessionId === "string" && UUID.test(sessionId)
    ? sessionId
    : null;
}

export function tracingRequests(
  currentLink: () => Promise<ClientLink<object>>,
): ClientLink<object> {
  const link = new DynamicLink<object>(currentLink);
  return {
    call: async (path, input, options) => {
      const requestId = createUuidV7();
      const rethrow = (error: unknown): never => {
        if (typeof error === "object" && error !== null) {
          failedRequests.set(error, {
            requestId,
            procedure: path.join("."),
            sessionId: sessionIdIn(input),
          });
        }
        throw error;
      };
      const output = await link
        .call(path, input, {
          ...options,
          context: { ...options.context, [REQUEST_ID_HEADER]: requestId },
        })
        .catch(rethrow);
      return isStream(output) ? streamRethrowing(output, rethrow) : output;
    },
  };
}

export function requestIdHeaders(options: {
  readonly context: object;
}): Record<string, string> {
  const requestId: unknown = Reflect.get(options.context, REQUEST_ID_HEADER);
  return typeof requestId === "string"
    ? { [REQUEST_ID_HEADER]: requestId }
    : {};
}

export type PortLife = { ended: AbortController };

function endingWithPort(
  life: PortLife,
  signal: AbortSignal | undefined,
): AbortSignal {
  return signal === undefined
    ? life.ended.signal
    : AbortSignal.any([signal, life.ended.signal]);
}

function rethrowingAsLost(
  life: PortLife,
  signal: AbortSignal | undefined,
): (error: unknown) => never {
  return (error) => {
    if (life.ended.signal.aborted && signal?.aborted !== true) {
      throw new HostConnectionLostError({ cause: error });
    }
    throw error;
  };
}

export function failingAsLost(
  life: PortLife,
  link: ClientLink<object>,
): ClientLink<object> {
  return {
    call: async (path, input, options) => {
      const rethrow = rethrowingAsLost(life, options.signal);
      const output = await link
        .call(path, input, {
          ...options,
          signal: endingWithPort(life, options.signal),
        })
        .catch(rethrow);
      return isStream(output) ? streamRethrowing(output, rethrow) : output;
    },
  };
}
