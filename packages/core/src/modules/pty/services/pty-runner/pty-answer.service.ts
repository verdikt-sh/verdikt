import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  PtyHandOverRequest,
  PtyProcessToHost,
  PtyTypingRequest,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-process.schema";
import type { SpawnedPty } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import type { PageOutput } from "@repo/core/modules/pty/services/pty-runner/pty-runner.types";
import { typingAnswered } from "@repo/core/modules/pty/services/pty-runner/pty-typing.service";

interface AnsweringPty {
  spawned: SpawnedPty | null;
  logger: Pick<LoggerPort, "warn">;
}

export async function screenHandedOver(
  { last, snapshot }: Pick<PageOutput, "last" | "snapshot">,
  isPaused: () => boolean,
): Promise<boolean> {
  await last?.handOverOnceQuiet(() => snapshot.running || isPaused());
  return last !== null;
}

async function handOverAnswered(
  { requestId, terminalId }: PtyHandOverRequest,
  { spawned, logger }: AnsweringPty,
): Promise<Extract<PtyProcessToHost, { type: "handed-over" }>> {
  let handed = false;
  try {
    handed = (await spawned?.handOverScreen()) ?? false;
  } catch (error) {
    logger.warn("the last screen of a pty could not be handed over", {
      terminalId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return { type: "handed-over", requestId, handed };
}

export function ptyAnswered(
  request: PtyTypingRequest | PtyHandOverRequest,
  pty: AnsweringPty,
): Promise<PtyProcessToHost> {
  return request.type === "type"
    ? typingAnswered(request, pty)
    : handOverAnswered(request, pty);
}
