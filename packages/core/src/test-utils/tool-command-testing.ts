import type { INestApplicationContext } from "@nestjs/common";
import type { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import {
  HOOK_RECEIVER_PORT,
  type ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";

export interface AskToolInput {
  token: string;
  words: readonly string[];
  left?: AbortSignal;
}

export async function openedHookToken(
  app: INestApplicationContext,
  session: { sessionId: string; taskId: string },
): Promise<string> {
  const hooks = await app
    .get(SessionHooksService, { strict: false })
    .open(session.sessionId, {
      taskId: session.taskId,
      stepIndex: null,
      playsStepPrompt: false,
      model: null,
      effort: null,
      agentId: "claude",
      agentVersion: null,
      agent: null,
      attended: true,
      goesOn: false,
      folder: () => Promise.resolve(null),
    });
  if (hooks === null) {
    throw new Error("the hook receiver does not listen");
  }
  return hooks.env.VERDIKT_HOOK_TOKEN ?? "";
}

export function askTool(
  app: INestApplicationContext,
  { token, words, left = new AbortController().signal }: AskToolInput,
): Promise<ToolReply | null> {
  return app
    .get<symbol, FakeHookReceiverAdapter>(HOOK_RECEIVER_PORT, { strict: false })
    .askTool(token, { words, left });
}
