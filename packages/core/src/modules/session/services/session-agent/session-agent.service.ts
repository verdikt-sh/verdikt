import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type {
  AgentProviderPort,
  AgentStartConversation,
  ClosingMessage,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  AgentProviderService,
  type AgentSessionLaunch,
  type AgentUnattendedRuns,
  type UnattendedPlace,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import type {
  FolderOfSession,
  TaskLock,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { StepOutputDomainService } from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionRunsOnceException,
  SessionSkillFileMissingException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import type {
  SessionExit,
  SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import {
  SessionEnvironmentService,
  type SessionLaunchTools,
} from "@repo/core/modules/session/services/session-environment/session-environment.service";
import type { StepOutputSink } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import {
  SessionLaunchService,
  type UnattendedCommand,
} from "@repo/core/modules/session/services/session-launch/session-launch.service";
import { SessionMailboxService } from "@repo/core/modules/session/services/session-mailbox/session-mailbox.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

export interface SessionSkillFiles {
  fileOf(sessionId: string): Promise<string | null>;
}

export interface AgentConfines {
  readonly permissionMode: SessionPermissionMode;
}

interface AgentStartInput {
  lock: TaskLock;
  accountEnv: Readonly<Record<string, string>>;
  folderOf: FolderOfSession;
}

const NO_SKILL_FILES: SessionSkillFiles = {
  fileOf: () => Promise.resolve(null),
};

@Injectable()
export class SessionAgentService {
  private sink: StepOutputSink | null = null;
  private skillFiles: SessionSkillFiles = NO_SKILL_FILES;

  public constructor(
    private readonly agents: AgentProviderService,
    private readonly launches: SessionLaunchService,
    private readonly sessionStart: SessionStartDomainService,
    private readonly outputs: StepOutputDomainService,
    private readonly environments: SessionEnvironmentService,
    private readonly mailboxes: SessionMailboxService,
    private readonly writer: SessionWriteService,
    private readonly homes: ConversationHomeService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
  ) {}

  public outputsWith(sink: StepOutputSink): void {
    this.sink = sink;
  }

  public skillFilesWith(skillFiles: SessionSkillFiles): void {
    this.skillFiles = skillFiles;
  }

  public labelOf(agent: string): string {
    return this.agents.find(agent)?.description.shortLabel ?? agent;
  }

  public confinesOf(session: SessionAggregate): AgentConfines | null {
    const permissionMode =
      this.unattendedOf(session)?.confinesOf(session.permissionMode) ?? null;
    return permissionMode === null ? null : { permissionMode };
  }

  public async noticeIn(
    session: SessionAggregate,
    place: UnattendedPlace,
  ): Promise<string | null> {
    const runs = this.unattendedOf(session);
    return runs === null ? null : runs.noticeIn(place);
  }

  public async requireIn(
    session: SessionAggregate,
    place: UnattendedPlace,
  ): Promise<void> {
    const agent = this.agents.get(session.agent);
    const reason =
      (await this.unattendedOf(session)?.refusalIn(
        place,
        this.conversationOf(session, agent),
      )) ?? null;
    if (reason !== null) {
      throw new AgentCannotPlayStepException(reason);
    }
  }

  public defaultAgent(): Promise<string> {
    return this.agents.defaultAgent();
  }

  public requireSessionsOf(agent: string): void {
    this.agents.requireSessions(agent);
  }

  public hasAccounts(session: SessionAggregate): boolean {
    return this.agents.find(session.agent)?.description.accounts ?? false;
  }

  public async startOf(
    session: SessionAggregate,
    { lock, accountEnv, folderOf }: AgentStartInput,
  ): Promise<AgentSessionLaunch> {
    const agent = this.agents.get(session.agent);
    const { sessions } = agent;
    if (
      sessions === null ||
      this.agents.runsUnattended(agent, session.stepIndex)
    ) {
      return this.unattendedStartOf(session, { agent, lock, accountEnv });
    }
    const ready = await sessions.prepare({
      model: session.model,
      effort: session.effort,
      fastMode: session.fastMode,
    });
    return this.launches.launchOf(session, {
      agent: sessions,
      ready,
      accountEnv,
      lock,
      folder: () => folderOf(session),
    });
  }

  public async ended(
    session: SessionAggregate,
    exit: SessionExit | null,
  ): Promise<void> {
    const runs = this.unattendedOf(session);
    if (runs === null) {
      await this.mailboxGone(session);
      this.endTold(session, exit);
      return;
    }
    await this.unattendedEnded(session, { runs, exit });
  }

  public async unstarted(sessionId: string): Promise<void> {
    try {
      const session = await this.writer.found(sessionId);
      const runs = this.unattendedOf(session);
      await (runs === null
        ? this.mailboxGone(session)
        : this.unattendedGone(session, runs));
    } catch (error) {
      this.logger.error(
        "the session that did not start could not be cleaned up",
        { sessionId, error },
      );
    }
  }

  private unattendedOf(session: SessionAggregate): AgentUnattendedRuns | null {
    const agent = this.agents.find(session.agent);
    return agent !== null &&
      this.agents.runsUnattended(agent, session.stepIndex)
      ? agent.unattended
      : null;
  }

  private async unattendedStartOf(
    session: SessionAggregate,
    {
      agent,
      lock,
      accountEnv,
    }: Pick<AgentStartInput, "accountEnv" | "lock"> & {
      agent: AgentProviderPort;
    },
  ): Promise<AgentSessionLaunch> {
    const sessionId = session.id;
    const runs = agent.unattended;
    const goesOn = session.started && session.pendingPrompt !== null;
    const conversation = this.conversationOf(session, agent);
    if (
      runs === null ||
      this.isLost(conversation) ||
      (session.started && !goesOn)
    ) {
      throw new SessionRunsOnceException(
        "This step runs once; retry the step to run it again.",
        { metadata: { sessionId } },
      );
    }
    const lockedFolder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    const skillFile = goesOn ? null : await this.skillFileOf(session);
    const keys = (await this.sink?.keysOf(sessionId)) ?? null;
    const mailbox =
      lockedFolder === null && runs.runsCommand
        ? await this.mailboxes.open({ taskId: session.taskId, sessionId })
        : null;
    try {
      const { tools, command } = await this.openedFor(session, agent);
      const launch = await runs.start(
        this.sessionStart.unattendedRunOf(session, {
          accountEnv,
          lockedFolder,
          requestsFolder: mailbox?.requestsFolder ?? null,
          hooks: command.hooks,
          mcpConfig: tools?.config ?? null,
          conversationNamedBy: this.namedBy(agent),
          skillFile,
          outputs: keys?.declared ?? [],
        }),
      );
      return {
        ...launch,
        env: this.environments.give(sessionId, {
          ...accountEnv,
          ...command.env,
          ...mailbox?.env,
          ...tools?.env,
          ...session.stepEnvironment,
          ...launch.env,
        }),
        tellsStatus: true,
      };
    } catch (error) {
      this.launches.forget(sessionId);
      await this.unattendedGone(session, runs);
      throw error;
    }
  }

  private async mailboxGone(session: SessionAggregate): Promise<void> {
    const sessions = this.agents.find(session.agent)?.sessions ?? null;
    if (sessions !== null) {
      await this.launches.closeMailbox(session, sessions);
    }
  }

  private async skillFileOf(session: SessionAggregate): Promise<string | null> {
    const skillFile = await this.skillFiles.fileOf(session.id);
    if (skillFile === null && this.sessionStart.callsSkill(session)) {
      throw new SessionSkillFileMissingException(
        "the skill of this step has no SKILL.md to read",
        { metadata: { sessionId: session.id } },
      );
    }
    return skillFile;
  }

  private async openedFor(
    session: SessionAggregate,
    agent: AgentProviderPort,
  ): Promise<{ tools: SessionLaunchTools | null; command: UnattendedCommand }> {
    return {
      tools: await this.environments.toolsOf(session.id),
      command: await this.launches.commandOf(session, {
        agentVersion: (await agent.find())?.version ?? null,
        agent: agent.sessions,
      }),
    };
  }

  private namedBy({ sessions }: AgentProviderPort): "verdikt" | "agent" {
    return sessions?.conversation?.namedBy ?? "verdikt";
  }

  private conversationOf(
    session: SessionAggregate,
    agent: AgentProviderPort,
  ): AgentStartConversation {
    return this.sessionStart.conversationOf(session, this.namedBy(agent));
  }

  private isLost({ kind, id }: AgentStartConversation): boolean {
    return kind === "resume" && id === null;
  }

  private async unattendedGone(
    { id, taskId }: SessionAggregate,
    runs: AgentUnattendedRuns,
  ): Promise<void> {
    await this.mailboxes.close({ taskId, sessionId: id });
    await runs.discard(id);
  }

  private async unattendedEnded(
    session: SessionAggregate,
    { runs, exit }: { runs: AgentUnattendedRuns; exit: SessionExit | null },
  ): Promise<void> {
    const sessionId = session.id;
    await this.mailboxes.close({ taskId: session.taskId, sessionId });
    if (exit === null || !this.isClean(exit)) {
      await runs.discard(sessionId);
      this.logger.info("an unattended run ended without a closing message", {
        sessionId,
        agent: session.agent,
        exit,
      });
      this.endTold(session, exit);
      return;
    }
    const message = await this.closingMessageOf(session, runs);
    if (message !== null) {
      await this.recorded(sessionId, message);
    }
    this.events.publish(
      new SessionReplyEndedEvent(
        session.taskId,
        sessionId,
        session.conversationId,
        null,
        message?.reply ?? null,
        session.stepIndex,
      ),
    );
  }

  private endTold(session: SessionAggregate, exit: SessionExit | null): void {
    this.events.publish(
      new SessionEndedEvent(session.taskId, session.id, exit),
    );
  }

  private async closingMessageOf(
    { id: sessionId, agent, conversationId }: SessionAggregate,
    runs: AgentUnattendedRuns,
  ): Promise<ClosingMessage | null> {
    const read = await runs.closingMessage({
      runId: sessionId,
      conversationId,
      conversationsFolder: this.conversationsFolderOf(sessionId, agent),
    });
    if (read.problem !== null) {
      this.logger.warn(
        "the closing message of an unattended run was left out",
        {
          sessionId,
          agent,
          problem: read.problem,
        },
      );
    }
    return read.message;
  }

  private conversationsFolderOf(
    sessionId: string,
    agent: string,
  ): string | null {
    const conversation =
      this.agents.find(agent)?.sessions?.conversation ?? null;
    return conversation === null
      ? null
      : this.homes.of(sessionId, conversation).folder;
  }

  private isClean(exit: SessionExit): boolean {
    return exit.code === 0 && exit.signal === null && exit.error === null;
  }

  private async recorded(
    sessionId: string,
    message: ClosingMessage,
  ): Promise<void> {
    const sink = this.sink;
    const keys = sink === null ? null : await sink.keysOf(sessionId);
    if (sink === null || keys === null) {
      this.logger.warn(
        "the outputs of an unattended run could not be recorded",
        {
          sessionId,
          sink: sink !== null,
          keys: keys !== null,
        },
      );
      return;
    }
    const recorded = new Set(keys.recorded);
    for (const [key, value] of Object.entries(message.outputs)) {
      if (value === null) {
        continue;
      }
      const read = this.outputs.readOutput({
        output: { key, value },
        keys: recorded,
        declared: keys.declared,
      });
      if (read.output === null) {
        this.logger.warn("an output of an unattended run was refused", {
          sessionId,
          key,
          reason: read.reason,
        });
        continue;
      }
      await sink.record(sessionId, read.output);
      recorded.add(key);
    }
  }
}
