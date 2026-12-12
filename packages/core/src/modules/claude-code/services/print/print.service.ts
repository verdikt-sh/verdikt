import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  CLAUDE_CODE_PORT,
  type ClaudeCodePort,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  ClaudeCodeInstallation,
  PrintRequest,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

function keyOf(
  { path, version }: ClaudeCodeInstallation,
  { isolated }: PrintRequest,
): string {
  return [path, version ?? "", isolated ? "isolated" : ""].join("\n");
}

@Injectable()
export class PrintService {
  private readonly queue = new KeyedQueue();
  private readonly unsupported = new Set<string>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CLAUDE_CODE_PORT) private readonly port: ClaudeCodePort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "claude-print" });
  }

  public run(
    installation: ClaudeCodeInstallation,
    request: PrintRequest,
  ): Promise<string | null> {
    return this.queue.run(request.queue, () =>
      this.printed(installation, request),
    );
  }

  private async printed(
    installation: ClaudeCodeInstallation,
    request: PrintRequest,
  ): Promise<string | null> {
    const key = keyOf(installation, request);
    if (request.signal?.aborted === true || this.unsupported.has(key)) {
      return null;
    }
    const answer = await this.port.printed(installation.path, request);
    if (answer === null) {
      return null;
    }
    if (answer.kind === "unsupported") {
      this.unsupported.add(key);
      this.logger.warn("this claude refuses a flag of the print", {
        path: installation.path,
        version: installation.version,
      });
      return null;
    }
    return answer.text;
  }
}
