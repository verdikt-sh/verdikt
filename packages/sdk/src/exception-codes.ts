import { DynamicLink, ORPCError } from "@orpc/client";
import type { ClientLink } from "@orpc/client";

import { EXCEPTION_CODES, type ExceptionCode } from "./exception-code-list.js";
import { createUuidV7 } from "./uuid-v7.js";

export type { ExceptionCode } from "./exception-code-list.js";

const exceptionCodes: ReadonlySet<unknown> = new Set(
  Object.values(EXCEPTION_CODES),
);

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
