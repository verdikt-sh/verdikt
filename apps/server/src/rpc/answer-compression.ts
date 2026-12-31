import { promisify } from "node:util";
import { gzip } from "node:zlib";

import type { StandardHandleResult } from "@orpc/server/standard";

import { acceptsGzip } from "~/libs/http/accepts-gzip";

const deflated = promisify(gzip);

const PROCEDURES_WITHOUT_A_SECRET: ReadonlySet<string> = new Set([
  "sync.pull",
  "costs.pull",
  "documents.list",
  "documents.read",
]);

const SMALLEST_COMPRESSED_BYTES = 1024;

const LARGEST_COMPRESSED_BYTES = 8 * 1024 * 1024;

const GZIP_LEVEL = 1;

interface AnswerContent {
  type: string;
  bytes: Uint8Array;
}

type StandardAnswer = Extract<
  StandardHandleResult,
  { matched: true }
>["response"];

export interface CompressibleAnswer {
  procedure: readonly string[];
  acceptEncoding: string | null;
  response: StandardAnswer;
}

export class AnswerCompression {
  public async apply({
    procedure,
    acceptEncoding,
    response,
  }: CompressibleAnswer): Promise<StandardAnswer> {
    if (!PROCEDURES_WITHOUT_A_SECRET.has(procedure.join("."))) {
      return response;
    }
    const plain = {
      ...response,
      headers: { ...response.headers, vary: "accept-encoding" },
    };
    if (!acceptsGzip(acceptEncoding)) {
      return plain;
    }
    const content = await this.contentOf(response.body);
    if (
      content === null ||
      content.bytes.length < SMALLEST_COMPRESSED_BYTES ||
      content.bytes.length > LARGEST_COMPRESSED_BYTES
    ) {
      return plain;
    }
    const compressed = await deflated(content.bytes, { level: GZIP_LEVEL });
    return {
      ...plain,
      headers: {
        ...plain.headers,
        "content-type": content.type,
        "content-encoding": "gzip",
        "content-length": String(compressed.length),
      },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(compressed);
          controller.close();
        },
      }),
    };
  }

  private async contentOf(body: unknown): Promise<AnswerContent | null> {
    if (body instanceof Blob) {
      return body.type.startsWith("text/")
        ? { type: body.type, bytes: new Uint8Array(await body.arrayBuffer()) }
        : null;
    }
    return {
      type: "application/json",
      bytes: Buffer.from(JSON.stringify(body)),
    };
  }
}
