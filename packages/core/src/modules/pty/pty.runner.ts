import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { XtermPtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/xterm-pty-screen.adapter";
import { NodePtyAdapter } from "@repo/core/modules/pty/adapters/pty/node-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";

export function createPtyRunner(
  logger: Pick<LoggerPort, "warn">,
): PtyRunnerService {
  return new PtyRunnerService(
    new NodePtyAdapter(logger),
    new XtermPtyScreenAdapter(),
    logger,
  );
}
