import type { IncomingMessage, ServerResponse } from "node:http";
import { finished } from "node:stream";

import type { RunCommand } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { textOf } from "@repo/core/modules/session/adapters/hook-receiver/request-body.mapper";

const LINES_TYPE = "application/x-ndjson; charset=utf-8";

export const COMMAND_BODY_LIMIT_BYTES = 1024 * 1024;

export interface CommandExchange {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly run: RunCommand | number;
}

export function answerCommand({
  request,
  response,
  run,
}: CommandExchange): void {
  if (typeof run === "number") {
    request.resume();
    response.writeHead(run, { "content-length": "0" }).end();
    return;
  }
  const left = new AbortController();
  finished(response, () => {
    left.abort();
  });
  void textOf(request, COMMAND_BODY_LIMIT_BYTES).then((text) => {
    if (text === null) {
      response.writeHead(413, { "content-length": "0" }).end();
      return;
    }
    response.writeHead(200, { "content-type": LINES_TYPE });
    response.flushHeaders();
    const write = (line: string): void => {
      if (!response.writableEnded && !response.destroyed) {
        response.write(`${line}\n`);
      }
    };
    void run({ text, write, signal: left.signal }).then(
      () => {
        response.end();
      },
      () => {
        response.destroy();
      },
    );
  });
}
