import type { IncomingMessage, ServerResponse } from "node:http";

import type { LabelVerdict } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { textOf } from "@repo/core/modules/session/adapters/hook-receiver/request-body.mapper";

export interface VerdictRoute {
  token: string | number;
  limitBytes: number;
  onText: (arrival: {
    token: string;
    text: string;
  }) => Promise<LabelVerdict | null>;
}

function ended(response: ServerResponse, status: number): void {
  response.writeHead(status, { "content-length": "0" }).end();
}

export async function receiveForVerdict(
  { request, response }: { request: IncomingMessage; response: ServerResponse },
  { token, limitBytes, onText }: VerdictRoute,
): Promise<void> {
  if (typeof token === "number") {
    request.resume();
    ended(response, token);
    return;
  }
  try {
    const text = await textOf(request, limitBytes);
    if (text === null) {
      ended(response, 413);
      return;
    }
    const verdict = await onText({ token, text });
    if (verdict === null) {
      ended(response, 403);
      return;
    }
    response
      .writeHead(verdict.passed ? 200 : 422, {
        "content-type": "text/plain; charset=utf-8",
      })
      .end(verdict.text);
  } catch {
    ended(response, 500);
  }
}
