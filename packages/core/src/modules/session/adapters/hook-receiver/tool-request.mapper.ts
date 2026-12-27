import type { IncomingMessage, ServerResponse } from "node:http";

import type {
  ToolArrival,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  jsonOf,
  textOf,
} from "@repo/core/modules/session/adapters/hook-receiver/request-body.mapper";
import { z } from "zod";

export type OnToolRoute = (arrival: ToolArrival) => Promise<ToolReply | null>;

export interface ToolRoute {
  onTool: OnToolRoute | number | null;
  stillThereMs: number;
}

export const TOOL_PATH = "/tool";

export const TOOL_BODY_LIMIT_BYTES = 1024 * 1024;

export const TOOLS_CLOSED_HERE = "Tools cannot be run from this script.";

export const STILL_THERE_MS = 60_000;

const REPLY_TYPE = { "content-type": "application/json" };

const BLANK = " ";

const wordsSchema = z.array(z.string());

function ended(response: ServerResponse, status: number): void {
  response.writeHead(status, { "content-length": "0" }).end();
}

function refusedLate(response: ServerResponse, status: number): void {
  if (response.headersSent) {
    response.destroy();
  } else {
    ended(response, status);
  }
}

export async function receiveTool(
  { request, response }: { request: IncomingMessage; response: ServerResponse },
  { onTool, stillThereMs }: ToolRoute,
): Promise<void> {
  if (typeof onTool === "number") {
    request.resume();
    ended(response, onTool);
    return;
  }
  if (onTool === null) {
    request.resume();
    response
      .writeHead(403, { "content-type": "text/plain; charset=utf-8" })
      .end(TOOLS_CLOSED_HERE);
    return;
  }
  const left = new AbortController();
  response.once("close", () => {
    left.abort();
  });
  try {
    const text = await textOf(request, TOOL_BODY_LIMIT_BYTES);
    const words = wordsSchema.safeParse(text === null ? null : jsonOf(text));
    if (!words.success) {
      ended(response, text === null ? 413 : 400);
      return;
    }
    const beat = setInterval(() => {
      if (!response.headersSent) {
        response.writeHead(200, REPLY_TYPE);
      }
      response.write(BLANK);
    }, stillThereMs);
    const reply = await onTool({
      words: words.data,
      left: left.signal,
    }).finally(() => {
      clearInterval(beat);
    });
    if (reply === null) {
      refusedLate(response, 403);
      return;
    }
    if (!response.headersSent) {
      response.writeHead(200, REPLY_TYPE);
    }
    response.end(JSON.stringify(reply));
  } catch {
    refusedLate(response, 500);
  }
}
