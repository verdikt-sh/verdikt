import {
  onMessagePortClose,
  postMessagePortMessage,
  type SupportedMessagePort,
} from "@orpc/client/message-port";
import { ErrorEvent, ORPCError } from "@orpc/server";
import { StandardRPCHandler } from "@orpc/server/standard";
import { createServerPeerHandleRequestFn } from "@orpc/server/standard-peer";
import { type EncodedMessage, ServerPeer } from "@orpc/standard-server-peer";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_TO_STATUS_MAP } from "@repo/core/libs/exceptions/exception.codes";
import { AT_THE_WINDOW } from "@repo/host/command/actor";
import type {
  HostContext,
  HostRouter,
  HostServices,
} from "@repo/host/rpc/host.router";
import {
  isExceptionCode,
  isStream,
  REQUEST_ID_HEADER,
  streamRethrowing,
} from "@repo/sdk/exception-codes";
import { isTerminalPortFrame } from "@repo/sdk/terminal-channel";

export type ServerPort = SupportedMessagePort & {
  start(): void;
  close(): void;
};

export type TerminalPortListener = (
  terminalId: string,
  port: ServerPort,
) => void;

export type RpcFailureLevel = "warn" | "error";

export interface RpcFailure {
  readonly error: unknown;
  readonly procedure: string | null;
  readonly requestId: string | null;
  readonly level: RpcFailureLevel;
}

const SAFE_REQUEST_ID = /^[\w-]{1,64}$/u;

function procedureOf(url: URL): string {
  return url.pathname.split("/").filter(Boolean).join(".");
}

function requestIdOf(
  header: string | readonly string[] | undefined,
): string | null {
  return typeof header === "string" && SAFE_REQUEST_ID.test(header)
    ? header
    : null;
}

type RawListener = (data: unknown, ports: readonly unknown[]) => void;

type EventListening = {
  addEventListener(type: "message", listener: (event: unknown) => void): void;
};

type EmitterListening = {
  on(event: "message", listener: (event: unknown) => void): void;
};

function listensByEvent(port: object): port is EventListening {
  return typeof Reflect.get(port, "addEventListener") === "function";
}

function listensByEmitter(port: object): port is EmitterListening {
  return typeof Reflect.get(port, "on") === "function";
}

function isEncodedMessage(value: unknown): value is EncodedMessage {
  return (
    typeof value === "string" ||
    value instanceof Uint8Array ||
    value instanceof ArrayBuffer
  );
}

function isServerPort(value: unknown): value is ServerPort {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "postMessage") === "function" &&
    typeof Reflect.get(value, "start") === "function" &&
    typeof Reflect.get(value, "close") === "function"
  );
}

function readEvent(event: unknown): { data: unknown; ports: unknown[] } {
  if (typeof event !== "object" || event === null) {
    return { data: null, ports: [] };
  }
  const ports: unknown = Reflect.get(event, "ports");
  return {
    data: Reflect.get(event, "data"),
    ports: Array.isArray(ports) ? ports : [],
  };
}

function onRawMessage(port: ServerPort, listener: RawListener): void {
  const deliver = (event: unknown): void => {
    const { data, ports } = readEvent(event);
    listener(data, ports);
  };
  const target: object = port;
  if (listensByEvent(target)) {
    target.addEventListener("message", deliver);
  } else if (listensByEmitter(target)) {
    target.on("message", deliver);
  } else {
    throw new TypeError("the rpc port can be listened to by no known means");
  }
}

function originalOf(error: unknown): unknown {
  const told = error instanceof ErrorEvent ? error.cause : error;
  return told instanceof ORPCError && told.cause instanceof ExceptionBase
    ? told.cause
    : told;
}

function isRefusal(error: unknown): error is ExceptionBase {
  return error instanceof ExceptionBase && isExceptionCode(error.code);
}

const STATUS_OF_CODE: ReadonlyMap<string, number> = new Map(
  Object.entries(EXCEPTION_TO_STATUS_MAP),
);

function isServerFault(code: string): boolean {
  return (STATUS_OF_CODE.get(code) ?? 500) >= 500;
}

function levelOf(error: unknown): RpcFailureLevel {
  return isRefusal(error) && !isServerFault(error.code) ? "warn" : "error";
}

function publicDataOf(error: ExceptionBase): Record<string, unknown> | null {
  return error.isMetadataPublic ? error.metadata : null;
}

function rethrowWithCode(error: unknown): never {
  if (isRefusal(error)) {
    const data = publicDataOf(error);
    throw data === null
      ? new ORPCError(error.code, { cause: error })
      : new ORPCError(error.code, { cause: error, data });
  }
  throw error;
}

async function exposeExceptionCode(options: {
  next: () => Promise<unknown>;
}): Promise<unknown> {
  const output = await options.next().catch(rethrowWithCode);
  return isStream(output) ? streamRethrowing(output, rethrowWithCode) : output;
}

const TYPED_ONLY: ReadonlySet<string> = new Set(["repo.addFolder"]);

async function refuseTypedOnly({
  path,
  next,
}: {
  path: readonly string[];
  next: () => Promise<unknown>;
}): Promise<unknown> {
  if (TYPED_ONLY.has(path.join("."))) {
    throw new ORPCError("FORBIDDEN");
  }
  return next();
}

export class HostRpcServer {
  private readonly handler: StandardRPCHandler<HostContext>;
  private terminalPorts: TerminalPortListener | null = null;

  public constructor(
    router: HostRouter,
    private readonly onFailure: (failure: RpcFailure) => void,
  ) {
    this.handler = new StandardRPCHandler(router, {
      interceptors: [
        async (call) => {
          const { request } = call;
          const report = (error: unknown): never => {
            const original = originalOf(error);
            onFailure({
              error: original,
              procedure: procedureOf(request.url),
              requestId: requestIdOf(request.headers[REQUEST_ID_HEADER]),
              level: levelOf(original),
            });
            throw error;
          };
          const result = await call.next().catch(report);
          const body = result.response?.body;
          return result.matched && isStream(body)
            ? {
                ...result,
                response: {
                  ...result.response,
                  body: streamRethrowing(body, (error) => {
                    if (request.signal?.aborted === true) {
                      throw error;
                    }
                    return report(error);
                  }),
                },
              }
            : result;
        },
      ],
      clientInterceptors: [refuseTypedOnly, exposeExceptionCode],
    });
  }

  public acceptTerminalPorts(listener: TerminalPortListener): void {
    this.terminalPorts = listener;
  }

  public connect(port: ServerPort, services: HostServices): void {
    const peer = new ServerPeer((message) => {
      postMessagePortMessage(port, message);
    });
    const handleRequest = createServerPeerHandleRequestFn(this.handler, {
      context: { ...services, actor: AT_THE_WINDOW },
    });
    onRawMessage(port, (data, ports) => {
      if (isTerminalPortFrame(data)) {
        this.receiveTerminalPort(data.terminalId, ports);
        return;
      }
      if (!isEncodedMessage(data)) {
        this.reportFrame(new TypeError("an rpc frame is not text or bytes"));
        return;
      }
      peer.message(data, handleRequest).catch((error: unknown) => {
        this.reportFrame(error);
      });
    });
    onMessagePortClose(port, () => {
      peer.close();
    });
    port.start();
  }

  private reportFrame(error: unknown): void {
    this.onFailure({
      error,
      procedure: null,
      requestId: null,
      level: levelOf(error),
    });
  }

  private receiveTerminalPort(
    terminalId: string,
    ports: readonly unknown[],
  ): void {
    const [port] = ports;
    if (!isServerPort(port) || this.terminalPorts === null) {
      this.reportFrame(new Error("a terminal port frame came without a port"));
      if (isServerPort(port)) {
        port.close();
      }
      return;
    }
    this.terminalPorts(terminalId, port);
  }
}
