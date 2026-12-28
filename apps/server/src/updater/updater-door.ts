import { createHash, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import type { Logger } from "@repo/logging/logger";
import { z } from "zod";

import type { ServerUpdater } from "~/updater/server-updater";
import {
  UPDATE_PATH,
  UPDATER_HEALTH_PATH,
  updateRequestSchema,
} from "~/updater/updater-protocol";

const LARGEST_BODY_BYTES = 1024;
const REQUEST_TIMEOUT_MS = 10_000;

const chunkSchema = z.instanceof(Uint8Array);

interface Answer {
  status: number;
  body: unknown;
}

export interface UpdaterDoorOptions {
  updater: Pick<ServerUpdater, "run" | "start">;
  secret: string;
  logger: Pick<Logger, "warn">;
}

function digestOf(text: string): Buffer {
  return createHash("sha256").update(text).digest();
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunkSchema.parse(chunk));
    size += bytes.length;
    if (size > LARGEST_BODY_BYTES) {
      return null;
    }
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

export class UpdaterDoor {
  public constructor(private readonly options: UpdaterDoorOptions) {}

  public server(): Server {
    const server = createServer((request, response) => {
      void this.serve(request, response);
    });
    server.requestTimeout = REQUEST_TIMEOUT_MS;
    return server;
  }

  private async serve(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    let answer: Answer;
    try {
      answer = await this.answer(request);
    } catch (error) {
      this.options.logger.warn("the updater failed to answer", { err: error });
      answer = { status: 500, body: { refusal: null } };
    }
    response
      .writeHead(answer.status, {
        "content-type": "application/json",
        connection: "close",
      })
      .end(JSON.stringify(answer.body));
  }

  private async answer(request: IncomingMessage): Promise<Answer> {
    const { method, url } = request;
    if (method === "GET" && url === UPDATER_HEALTH_PATH) {
      return { status: 200, body: { status: "up" } };
    }
    if (!this.isTheServer(request)) {
      return { status: 401, body: { refusal: "not-allowed" } };
    }
    if (url !== UPDATE_PATH || (method !== "GET" && method !== "POST")) {
      return { status: 404, body: { refusal: "not-allowed" } };
    }
    const { updater } = this.options;
    if (method === "GET") {
      return { status: 200, body: { run: updater.run } };
    }
    const asked = updateRequestSchema.safeParse(await bodyOf(request));
    const refusal = asked.success
      ? await updater.start(asked.data.version)
      : "version-refused";
    return refusal === null
      ? { status: 202, body: { run: updater.run } }
      : { status: 409, body: { refusal } };
  }

  private isTheServer({ headers }: IncomingMessage): boolean {
    return timingSafeEqual(
      digestOf(headers.authorization ?? ""),
      digestOf(`Bearer ${this.options.secret}`),
    );
  }
}
