import { Inject, Injectable } from "@nestjs/common";
import {
  type AgentProviderPort,
  AGENT_DESCRIPTIONS,
  AgentProviderService,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  DIAGNOSTIC_FILE_PORT,
  type DiagnosticFilePort,
} from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";
import type {
  AgentVersion,
  DiagnosticsFields,
  DiagnosticsVersions,
  ReportedFailure,
} from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.types";
import { DiagnosticsVO } from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.vo";
import {
  codeOf,
  isVariable,
  momentOf,
  procedureOf,
  requestIdOf,
  screenOf,
  sessionEventOf,
  versionOf,
} from "@repo/core/modules/problem-report/mappers/diagnostic-names.mapper";
import { CleanerService } from "@repo/core/modules/problem-report/services/cleaner/cleaner.service";
import {
  type LogDigest,
  LogDigestService,
} from "@repo/core/modules/problem-report/services/log-digest/log-digest.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import type { HiddenValue } from "@repo/logging/scrub";

const BYTES_PER_GB = 1024 ** 3;
const AGENT_PREFIXES = [
  ...AGENT_DESCRIPTIONS.map(({ environmentPrefix }) => environmentPrefix),
  "ORCA",
  "VERDIKT",
].map((prefix) => `${prefix}_`);
const NOT_AVAILABLE = "not available";

export interface DiagnosticsRequest {
  sessionId: string | null;
  failure: ReportedFailure | null;
  screen: string;
}

export interface Diagnostics {
  text: string;
  hidden: readonly HiddenValue[];
}

@Injectable()
export class DiagnosticsService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(DIAGNOSTIC_FILE_PORT) private readonly files: DiagnosticFilePort,
    private readonly cleaners: CleanerService,
    private readonly digests: LogDigestService,
    private readonly config: CoreConfigService,
    private readonly system: SystemService,
    private readonly agents: AgentProviderService,
    private readonly server: ServerService,
    private readonly sessions: SessionService,
    private readonly worktrees: WorktreeService,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly preferences: PreferenceService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "diagnostics" });
  }

  public async gather(request: DiagnosticsRequest): Promise<Diagnostics> {
    const cleaner = await this.cleaners.open();
    const attachesActions = await this.preferences.get("reportAttachesActions");
    const [versions, session, environment, digest] = await Promise.all([
      this.section("versions", this.versions()),
      this.section("session", this.eventsOf(request.sessionId)),
      this.section("environment", this.environmentOf(request.sessionId)),
      this.section("logs", this.digestOf(request.failure)),
    ]);
    const diagnostics = new DiagnosticsVO({
      versions,
      screen: screenOf(request.screen),
      failure: request.failure === null ? null : failureOf(request.failure),
      session,
      environment,
      actions: attachesActions ? (digest?.actions ?? null) : "left-out",
      logs: digest?.entries ?? null,
    });
    return {
      text: cleaner.cleanGenerated(diagnostics.text),
      hidden: cleaner.hidden,
    };
  }

  private async section<Told>(
    name: string,
    told: Promise<Told>,
  ): Promise<Told | null> {
    try {
      return await told;
    } catch (error) {
      this.logger.warn("a section of the diagnostics could not be gathered", {
        section: name,
        err: error,
      });
      return null;
    }
  }

  private async versions(): Promise<DiagnosticsVersions> {
    const [owner, agents, server] = await Promise.all([
      this.system.owner(),
      Promise.all(this.agents.all().map((agent) => this.agentVersion(agent))),
      this.section("server", this.serverRelease()),
    ]);
    const { chip, cores, memoryBytes } = this.system.machine();
    const memory = Math.round(memoryBytes / BYTES_PER_GB);
    return {
      app: this.config.getAppVersion(),
      channel: this.config.getReleaseChannel(),
      os: owner.osName,
      machine: `${chip}, ${cores} cores, ${memory} GB`,
      agents,
      server: server ?? NOT_AVAILABLE,
    };
  }

  private async agentVersion(agent: AgentProviderPort): Promise<AgentVersion> {
    const { label } = agent.description;
    const version = await this.section(label, this.installedVersion(agent));
    return { label, version: version ?? NOT_AVAILABLE };
  }

  private async installedVersion(agent: AgentProviderPort): Promise<string> {
    const installation = await agent.find();
    if (installation === null) {
      return "not found";
    }
    return installation.version === null
      ? NOT_AVAILABLE
      : versionOf(installation.version);
  }

  private async serverRelease(): Promise<string> {
    const connections = await this.server.connections();
    const releases = connections.map(({ orgId, link }) => {
      const release = this.server.releaseOf(orgId);
      return release === null ? `unknown, ${link}` : versionOf(release);
    });
    return releases.length === 0
      ? "not connected"
      : [...new Set(releases)].join(", ");
  }

  private async eventsOf(
    sessionId: string | null,
  ): Promise<DiagnosticsFields["session"]> {
    if (sessionId === null) {
      return "not-on-screen";
    }
    const sessions = await this.sessions.wordings();
    if (!sessions.some(({ id }) => id === sessionId)) {
      throw new Error("the session on screen is not on this device");
    }
    const events = await this.sessions.eventsOf(sessionId);
    return events.map(({ at, event, status }) => ({
      at: at.toISOString(),
      event: sessionEventOf(event),
      status,
    }));
  }

  private async environmentOf(sessionId: string | null): Promise<string[]> {
    const names =
      sessionId === null
        ? Object.keys(this.shellEnvironment.agentEnvironment({}))
        : this.sessions.environmentNamesOf(sessionId);
    const ofAgents = names.filter((name) =>
      AGENT_PREFIXES.some((prefix) => name.startsWith(prefix)),
    );
    const ofProject =
      sessionId === null ? [] : await this.projectEnvironmentOf(sessionId);
    return [...new Set([...ofAgents, ...ofProject])]
      .filter(isVariable)
      .toSorted();
  }

  private async projectEnvironmentOf(
    sessionId: string,
  ): Promise<readonly string[]> {
    const sessions = await this.sessions.wordings();
    const taskId = sessions.find(({ id }) => id === sessionId)?.taskId ?? null;
    const place = taskId === null ? null : await this.worktrees.placeOf(taskId);
    return place === null ? [] : this.files.projectEnvironmentNames(place.path);
  }

  private async digestOf(
    failure: ReportedFailure | null,
  ): Promise<LogDigest | null> {
    if (this.config.getLogsDir() === null) {
      return null;
    }
    const [main, host] = await Promise.all([
      this.files.tail("main"),
      this.files.tail("host"),
    ]);
    return this.digests.digest({
      lines: [...main, ...host],
      requestId: failure?.requestId ?? null,
    });
  }
}

function failureOf(failure: ReportedFailure): ReportedFailure {
  return {
    code: codeOf(failure.code),
    requestId: requestIdOf(failure.requestId),
    procedure: procedureOf(failure.procedure),
    at: momentOf(failure.at),
  };
}
