import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type {
  AgentInstallation,
  AgentLaunch,
  AgentProviderPort,
  AgentUnattendedRun,
  ClosingMessageReading,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  CODEX_PORT,
  CodexMissingException,
  type CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { CODEX_AGENT } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";
import { CodexStartDomainService } from "@repo/core/modules/codex/domain/services/codex-start/codex-start.domain-service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const COMMAND = CODEX_AGENT.command;

const VERSION_TIMEOUT_MS = 2000;

const VERSION = /\d+\.\d+\.\d+\S*/u;

interface ReadVersion {
  stamp: string;
  version: string;
}

@Injectable()
export class CodexService implements OnApplicationBootstrap {
  private readonly versions = new Map<string, ReadVersion>();

  public constructor(
    @Inject(CODEX_PORT) private readonly port: CodexPort,
    private readonly starts: CodexStartDomainService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logger: LoggingService,
  ) {}

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.port.discardLeftovers();
    } catch (error) {
      this.logger.warn("the files Codex sessions left could not be removed", {
        error,
      });
    }
  }

  public agent(): AgentProviderPort {
    return {
      description: CODEX_AGENT,
      find: () => this.find(),
      models: null,
      sessions: null,
      unattended: {
        start: (run) => this.start(run),
        closingMessage: (runId) => this.closingMessage(runId),
        discard: (runId) => this.discard(runId),
      },
      signIn: null,
      print: null,
    };
  }

  private async find(): Promise<AgentInstallation | null> {
    const path = await this.shellEnvironment.locate(COMMAND);
    if (path === null) {
      return null;
    }
    const version = await this.versionOf(path);
    return { path, version, answers: version !== null };
  }

  private async versionOf(path: string): Promise<string | null> {
    const stamp = await this.port.stamp(path);
    const read = this.versions.get(path) ?? null;
    if (read?.stamp === stamp) {
      return read.version;
    }
    const printed = await this.port.printedVersion(path, {
      timeoutMs: VERSION_TIMEOUT_MS,
    });
    const version = printed?.match(VERSION)?.[0] ?? null;
    if (version !== null && stamp !== null) {
      this.versions.set(path, { stamp, version });
    }
    return version;
  }

  private async start(run: AgentUnattendedRun): Promise<AgentLaunch> {
    const command = await this.shellEnvironment.locate(COMMAND);
    if (command === null) {
      throw new CodexMissingException("no codex on the PATH", {
        metadata: { agent: CODEX_AGENT.label },
      });
    }
    const files = await this.port.writeSchema(
      run.runId,
      JSON.stringify(this.starts.schemaOf(run.outputs)),
    );
    return { command, args: this.starts.argumentsOf(run, files), env: {} };
  }

  private async closingMessage(runId: string): Promise<ClosingMessageReading> {
    return this.starts.closingMessageOf(await this.written(runId));
  }

  private async written(runId: string): Promise<string | null> {
    try {
      return await this.port.closingMessage(runId);
    } catch (error) {
      this.logger.warn(
        "the closing message of a Codex session could not be read",
        { sessionId: runId, error },
      );
      return null;
    } finally {
      await this.discard(runId);
    }
  }

  private async discard(runId: string): Promise<void> {
    try {
      await this.port.discard(runId);
    } catch (error) {
      this.logger.warn("the files of a Codex session could not be removed", {
        sessionId: runId,
        error,
      });
    }
  }
}
