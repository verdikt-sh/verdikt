import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function guarded(
  asked: { terminalId: string; type: string },
  {
    logger,
    serve,
  }: { logger: Pick<LoggerPort, "warn">; serve: () => Promise<void> | void },
): Promise<void> {
  try {
    await serve();
  } catch (error) {
    logger.warn("serving a terminal failed", {
      terminalId: asked.terminalId,
      request: asked.type,
      error: describeError(error),
    });
  }
}
