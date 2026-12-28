import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import {
  CODEX_PORT,
  type CodexFiles,
  CodexMissingException,
  type CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export { CodexMissingException } from "@repo/core/modules/codex/adapters/codex/codex.port";

export interface CodexRun extends CodexFiles {
  command: string;
}

const COMMAND = "codex";

@Injectable()
export class CodexService implements OnApplicationBootstrap {
  public constructor(
    @Inject(CODEX_PORT) private readonly port: CodexPort,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logger: LoggingService,
  ) {}

  public get label(): string {
    return this.port.label;
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.port.discardLeftovers();
    } catch (error) {
      this.logger.warn("the files Codex sessions left could not be removed", {
        error,
      });
    }
  }

  public async prepare(sessionId: string, schema: unknown): Promise<CodexRun> {
    const command = await this.shellEnvironment.locate(COMMAND);
    if (command === null) {
      throw new CodexMissingException("no codex on the PATH");
    }
    const files = await this.port.writeSchema(
      sessionId,
      JSON.stringify(schema),
    );
    return { command, ...files };
  }

  public async closingMessage(sessionId: string): Promise<string | null> {
    try {
      return await this.port.closingMessage(sessionId);
    } catch (error) {
      this.logger.warn(
        "the closing message of a Codex session could not be read",
        { sessionId, error },
      );
      return null;
    } finally {
      await this.discard(sessionId);
    }
  }

  public async discard(sessionId: string): Promise<void> {
    try {
      await this.port.discard(sessionId);
    } catch (error) {
      this.logger.warn("the files of a Codex session could not be removed", {
        sessionId,
        error,
      });
    }
  }
}
