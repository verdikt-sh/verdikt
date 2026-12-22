import type { IncomingMessage, ServerResponse } from "node:http";

import { ORPCError } from "@orpc/server";
import { REQUEST_BODY_LIMIT_BYTES } from "@repo/server-contract/access";

function byteLengthOf(chunk: unknown): number {
  if (typeof chunk === "string") {
    return Buffer.byteLength(chunk);
  }
  return chunk instanceof Uint8Array ? chunk.byteLength : 0;
}

export class RequestBodyLimit {
  #limitBytes = REQUEST_BODY_LIMIT_BYTES;

  #receivedBytes = 0;

  readonly #emit: IncomingMessage["emit"];

  public constructor(
    private readonly request: IncomingMessage,
    private readonly response: ServerResponse,
  ) {
    const emit = request.emit.bind(request);
    this.#emit = emit;
    request.emit = (event: string | symbol, ...args: unknown[]): boolean => {
      if (event === "data") {
        this.count(args[0]);
      }
      return emit(event, ...args);
    };
  }

  private get declaresBody(): boolean {
    const { headers } = this.request;
    return (
      headers["transfer-encoding"] !== undefined ||
      Number(headers["content-length"] ?? 0) > 0
    );
  }

  public limitTo(limitBytes: number): void {
    this.#limitBytes = limitBytes;
    if (Number(this.request.headers["content-length"]) > limitBytes) {
      throw this.tooLarge();
    }
  }

  public leaveUnread(): void {
    if (this.declaresBody && !this.response.headersSent) {
      this.response.setHeader("connection", "close");
    }
  }

  public release(): void {
    this.request.emit = this.#emit;
  }

  private count(chunk: unknown): void {
    this.#receivedBytes += byteLengthOf(chunk);
    if (this.#receivedBytes > this.#limitBytes) {
      throw this.tooLarge();
    }
  }

  private tooLarge(): ORPCError<"PAYLOAD_TOO_LARGE", unknown> {
    this.leaveUnread();
    return new ORPCError("PAYLOAD_TOO_LARGE");
  }
}
