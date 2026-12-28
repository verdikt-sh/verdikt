import { createHash, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import {
  type AnswerRefusalReason,
  type ChannelArrivals,
  type HookHandlers,
  type HookReceiverPort,
  type OnOutputArrival,
  type OutputVerdict,
  type RunCommand,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { answerCommand } from "@repo/core/modules/session/adapters/hook-receiver/node-http-command-exchange.client";
import {
  jsonOf,
  readBody,
  textOf,
} from "@repo/core/modules/session/adapters/hook-receiver/request-body.mapper";
import {
  type OnToolRoute,
  receiveTool,
  STILL_THERE_MS,
  TOOL_PATH,
} from "@repo/core/modules/session/adapters/hook-receiver/tool-request.mapper";
import { receiveForVerdict } from "@repo/core/modules/session/adapters/hook-receiver/verdict-request.mapper";
import { FRICTION_SENTENCE_LONGEST } from "@repo/core/modules/session/domain/services/friction-sentence/friction-sentence.domain-service";
import {
  STEP_OUTPUT_KEY_LONGEST,
  STEP_OUTPUT_TOO_LARGE,
  STEP_OUTPUT_VALUE_BYTES,
  type StepOutputRefusalReason,
} from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";

const HOST = "127.0.0.1";
const HOOK_PATH = /^\/hook\/([A-Za-z]+)$/u;
const BEARER = /^Bearer (\S+)$/u;
const JSON_TYPE = /^application\/json\s*(?:;.*)?$/iu;
const TEXT_TYPE = /^text\/plain\s*(?:;.*)?$/iu;
const FRICTION_PATH = "/friction";
const DIAGNOSTICS_PATH = "/diagnostics";
const OUTPUT_PATH = "/output";
const ANSWER_PATH = "/answer";
const FLOW_CHECK_PATH = "/flow-check";
const COMMAND_PATH = "/command";
const LABEL_PATH = "/label";

const LABEL_BODY_LIMIT_BYTES = 4 * 1024;

export const FLOW_CHECK_BODY_LIMIT_BYTES = 1024;

export const ANSWER_BODY_LIMIT_BYTES = 16 * 1024;

const ANSWER_TOO_LARGE = "The answer is too large.";

const ANSWER_REFUSAL_STATUS: Record<AnswerRefusalReason, number> = {
  invalid: 400,
  closed: 409,
};

const UTF8_BYTES_PER_CHARACTER_AT_MOST = 3;

export const FRICTION_BODY_LIMIT_BYTES =
  (UTF8_BYTES_PER_CHARACTER_AT_MOST + 1) * FRICTION_SENTENCE_LONGEST;

export const HOOK_BODY_LIMIT_BYTES = 32 * 1024 * 1024;

export const OUTPUT_BODY_LIMIT_BYTES =
  STEP_OUTPUT_KEY_LONGEST + 1 + STEP_OUTPUT_VALUE_BYTES;

const OUTPUT_REFUSAL_STATUS: Record<StepOutputRefusalReason, number> = {
  invalid: 400,
  undeclared: 422,
  "too-large": 413,
  "too-many": 429,
};

export interface NodeHttpHookReceiverOptions {
  maxBodyBytes?: number;
  stillThereMs?: number;
}

interface AdmittedToken {
  digest: Buffer;
  n: number;
  channel: ChannelArrivals | null;
}

interface Arrival {
  token: string;
  n: number;
  event: string;
}

type Exchange = [request: IncomingMessage, response: ServerResponse];
type Route = (...at: Exchange) => void;
type Refusal = 403 | 404 | 405 | 415;

function digestOf(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

export class NodeHttpHookReceiverAdapter implements HookReceiverPort {
  private readonly tokens = new Map<string, AdmittedToken>();
  private readonly routes = new Map<string, Route>([
    [FRICTION_PATH, this.receiveFriction.bind(this)],
    [DIAGNOSTICS_PATH, (...at) => void this.receiveDiagnostics(...at)],
    [OUTPUT_PATH, this.receiveOutput.bind(this)],
    [FLOW_CHECK_PATH, (...at) => void this.receiveFlowCheck(...at)],
    [LABEL_PATH, (...at) => void this.receiveLabel(...at)],
    [ANSWER_PATH, this.receiveAnswer.bind(this)],
  ]);
  private readonly maxBodyBytes: number;
  private readonly stillThereMs: number;
  private listening: Promise<string> | null = null;
  private server: Server | null = null;
  private host: string | null = null;
  private handlers: HookHandlers | null = null;

  public constructor(options: NodeHttpHookReceiverOptions = {}) {
    this.maxBodyBytes = options.maxBodyBytes ?? HOOK_BODY_LIMIT_BYTES;
    this.stillThereMs = options.stillThereMs ?? STILL_THERE_MS;
  }

  public listen(handlers: HookHandlers): Promise<string> {
    this.handlers = handlers;
    this.listening ??= this.open().catch((error: unknown) => {
      this.listening = null;
      throw error;
    });
    return this.listening;
  }

  public admit(token: string): void {
    this.tokens.set(token, { digest: digestOf(token), n: 0, channel: null });
  }

  public admitChannel(token: string, arrivals: ChannelArrivals): void {
    this.tokens.set(token, {
      digest: digestOf(token),
      n: 0,
      channel: arrivals,
    });
  }

  public revoke(token: string): void {
    this.tokens.delete(token);
  }

  public async close(): Promise<void> {
    const { server } = this;
    this.server = null;
    this.listening = null;
    this.handlers = null;
    if (server === null) {
      return;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }

  private open(): Promise<string> {
    const server = createServer((request, response) => {
      this.receive(request, response);
    });
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, HOST, () => {
        server.off("error", reject);
        const address = server.address();
        if (address === null || typeof address === "string") {
          server.close();
          reject(new Error("the hook receiver has no port"));
          return;
        }
        server.unref();
        this.server = server;
        this.host = `${HOST}:${String(address.port)}`;
        resolve(`http://${this.host}`);
      });
    });
  }

  private receive(request: IncomingMessage, response: ServerResponse): void {
    const route = this.routes.get(request.url ?? "");
    if (route !== undefined) {
      route(request, response);
      return;
    }
    if (request.url === COMMAND_PATH) {
      answerCommand({ request, response, run: this.commandOf(request) });
      return;
    }
    if (request.url === TOOL_PATH) {
      const token = this.admittedOf(request, JSON_TYPE);
      void receiveTool(
        { request, response },
        {
          onTool: typeof token === "number" ? token : this.toolOf(token),
          stillThereMs: this.stillThereMs,
        },
      );
      return;
    }
    const arrival = this.arrivalOf(request);
    if (typeof arrival === "number") {
      response.writeHead(arrival, { "content-length": "0" }).end();
      request.resume();
      return;
    }
    readBody(request, {
      limitBytes: this.maxBodyBytes,
      onRead: ({ text, bytes }) => {
        response.writeHead(200, { "content-length": "0" }).end();
        const body = text === null ? null : jsonOf(text);
        this.handlers?.onReport({ ...arrival, body, bytes });
      },
    });
  }

  private receiveFriction(
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    const token = this.sessionTokenOf(request, TEXT_TYPE);
    if (typeof token === "number") {
      response.writeHead(token, { "content-length": "0" }).end();
      request.resume();
      return;
    }
    void textOf(request, FRICTION_BODY_LIMIT_BYTES).then((text) => {
      const handlers = this.handlers;
      if (text === null || handlers === null) {
        response
          .writeHead(handlers === null ? 403 : 413, { "content-length": "0" })
          .end();
        return;
      }
      const verdict = handlers.onFriction({ token, text });
      if (verdict.accepted) {
        response.writeHead(204).end();
        return;
      }
      response
        .writeHead(verdict.reason === "too-many" ? 429 : 400, {
          "content-type": "text/plain; charset=utf-8",
        })
        .end(verdict.refusal);
    });
  }

  private async receiveDiagnostics(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const token = this.sessionTokenOf(request, TEXT_TYPE);
    request.resume();
    if (typeof token === "number") {
      response.writeHead(token, { "content-length": "0" }).end();
      return;
    }
    let text: string | null;
    try {
      text = (await this.handlers?.onDiagnostics(token)) ?? null;
    } catch {
      response.writeHead(500, { "content-length": "0" }).end();
      return;
    }
    if (text === null) {
      response.writeHead(403, { "content-length": "0" }).end();
      return;
    }
    response
      .writeHead(200, { "content-type": "text/plain; charset=utf-8" })
      .end(text);
  }

  private receiveFlowCheck(...[request, response]: Exchange): Promise<void> {
    return receiveForVerdict(
      { request, response },
      {
        token: this.sessionTokenOf(request, TEXT_TYPE),
        limitBytes: FLOW_CHECK_BODY_LIMIT_BYTES,
        onText: async ({ token, text }) =>
          (await this.handlers?.onFlowCheck({ token, name: text })) ?? null,
      },
    );
  }

  private receiveLabel(...[request, response]: Exchange): Promise<void> {
    return receiveForVerdict(
      { request, response },
      {
        token: this.admittedOf(request, TEXT_TYPE),
        limitBytes: LABEL_BODY_LIMIT_BYTES,
        onText: async (arrival) => {
          const channel = this.tokens.get(arrival.token)?.channel ?? null;
          return (
            (await (channel === null
              ? this.handlers?.onLabel(arrival)
              : channel.onLabel?.(arrival.text))) ?? null
          );
        },
      },
    );
  }

  private receiveOutput(
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    const token = this.admittedOf(request, TEXT_TYPE);
    if (typeof token === "number") {
      request.resume();
      response.writeHead(token, { "content-length": "0" }).end();
      return;
    }
    const channel = this.tokens.get(token)?.channel?.onOutput ?? null;
    void textOf(request, OUTPUT_BODY_LIMIT_BYTES).then((text) => {
      if (text === null) {
        this.answer(response, {
          status: OUTPUT_REFUSAL_STATUS["too-large"],
          message: STEP_OUTPUT_TOO_LARGE,
        });
        return;
      }
      void this.verdictOf({ token, text }, channel).then(
        (verdict) => {
          this.answerOutput(response, verdict);
        },
        () => {
          response.writeHead(500, { "content-length": "0" }).end();
        },
      );
    });
  }

  private receiveAnswer(
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    const token = this.admittedOf(request, JSON_TYPE);
    const onAnswer =
      typeof token === "number"
        ? null
        : (this.tokens.get(token)?.channel?.onAnswer ?? null);
    if (typeof token === "number" || onAnswer === null) {
      request.resume();
      response
        .writeHead(typeof token === "number" ? token : 403, {
          "content-length": "0",
        })
        .end();
      return;
    }
    void textOf(request, ANSWER_BODY_LIMIT_BYTES).then((text) => {
      if (text === null) {
        this.answer(response, { status: 413, message: ANSWER_TOO_LARGE });
        return;
      }
      void onAnswer(text).then(
        (verdict) => {
          if (verdict.accepted) {
            response.writeHead(204).end();
            return;
          }
          this.answer(response, {
            status: ANSWER_REFUSAL_STATUS[verdict.reason],
            message: verdict.refusal,
          });
        },
        () => {
          response.writeHead(500, { "content-length": "0" }).end();
        },
      );
    });
  }

  private commandOf(request: IncomingMessage): RunCommand | Refusal {
    const token = this.admittedOf(request, JSON_TYPE);
    if (typeof token === "number") {
      return token;
    }
    const channel = this.tokens.get(token)?.channel ?? null;
    return (
      (channel === null
        ? this.handlers?.commandOf(token)
        : channel.onCommand) ?? 403
    );
  }

  private toolOf(token: string): OnToolRoute | null {
    const channel = this.tokens.get(token)?.channel ?? null;
    return channel === null
      ? async (arrival) => (await this.handlers?.onTool(token, arrival)) ?? null
      : channel.onTool;
  }

  private async verdictOf(
    arrival: { token: string; text: string },
    channel: OnOutputArrival | null,
  ): Promise<OutputVerdict | null> {
    if (channel !== null) {
      return channel(arrival.text);
    }
    return (await this.handlers?.onOutput(arrival)) ?? null;
  }

  private answerOutput(
    response: ServerResponse,
    verdict: OutputVerdict | null,
  ): void {
    if (verdict === null) {
      response.writeHead(403, { "content-length": "0" }).end();
      return;
    }
    if (!verdict.accepted) {
      this.answer(response, {
        status: OUTPUT_REFUSAL_STATUS[verdict.reason],
        message: verdict.refusal,
      });
      return;
    }
    response.writeHead(204).end();
  }

  private answer(
    response: ServerResponse,
    { status, message }: { status: number; message: string },
  ): void {
    response
      .writeHead(status, { "content-type": "text/plain; charset=utf-8" })
      .end(message);
  }

  private arrivalOf(request: IncomingMessage): Arrival | number {
    const event = HOOK_PATH.exec(request.url ?? "")?.[1] ?? null;
    if (event === null) {
      return request.method === "POST" ? 404 : 405;
    }
    const token = this.admittedOf(request, JSON_TYPE);
    const admitted =
      typeof token === "number" ? null : (this.tokens.get(token) ?? null);
    if (typeof token === "number" || admitted?.channel !== null) {
      return typeof token === "number" ? token : 403;
    }
    admitted.n += 1;
    return { token, n: admitted.n, event };
  }

  private sessionTokenOf(
    request: IncomingMessage,
    type: RegExp,
  ): string | Refusal {
    const token = this.admittedOf(request, type);
    if (typeof token === "number") {
      return token;
    }
    return this.tokens.get(token)?.channel === null ? token : 403;
  }

  private admittedOf(request: IncomingMessage, type: RegExp): string | Refusal {
    if (request.method !== "POST") {
      return 405;
    }
    if (!type.test(request.headers["content-type"] ?? "")) {
      return 415;
    }
    if (
      request.headers.host !== this.host ||
      request.headers.origin !== undefined
    ) {
      return 403;
    }
    return this.admittedToken(request.headers.authorization ?? "") ?? 403;
  }

  private admittedToken(authorization: string): string | null {
    const candidate = BEARER.exec(authorization)?.[1] ?? null;
    if (candidate === null) {
      return null;
    }
    const digest = digestOf(candidate);
    let found: string | null = null;
    for (const [token, admitted] of this.tokens) {
      if (timingSafeEqual(admitted.digest, digest)) {
        found = token;
      }
    }
    return found;
  }
}
