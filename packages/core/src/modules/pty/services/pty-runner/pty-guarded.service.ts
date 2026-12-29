import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  Pty,
  PtySize,
} from "@repo/core/modules/pty/adapters/pty/pty.port";

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class GuardedPty {
  public constructor(
    private readonly pty: Pick<Pty, "write" | "resize">,
    private readonly served: {
      terminalId: string;
      logger: Pick<LoggerPort, "warn">;
    },
  ) {}

  public write(text: string): void {
    this.taken("page frame", () => {
      this.pty.write(text);
    });
  }

  public resize(size: PtySize): boolean {
    return this.taken("resize", () => {
      this.pty.resize(size);
    });
  }

  private taken(request: string, ask: () => void): boolean {
    try {
      ask();
      return true;
    } catch (error) {
      const { terminalId, logger } = this.served;
      logger.warn("serving a terminal failed", {
        terminalId,
        request,
        error: describeError(error),
      });
      return false;
    }
  }
}
