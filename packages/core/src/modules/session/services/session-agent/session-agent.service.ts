import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  AgentProviderService,
  type AgentSessionLaunch,
  type SessionPlace,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import type {
  FolderOfSession,
  TaskLock,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionSkillFileMissingException } from "@repo/core/modules/session/domain/session/session.exceptions";
import type { SessionExit } from "@repo/core/modules/session/domain/session/session.types";
import { SessionLaunchService } from "@repo/core/modules/session/services/session-launch/session-launch.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

export interface SessionSkillFiles {
  fileOf(sessionId: string): Promise<string | null>;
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
  private skillFiles: SessionSkillFiles = NO_SKILL_FILES;

  public constructor(
    private readonly agents: AgentProviderService,
    private readonly launches: SessionLaunchService,
    private readonly sessionStart: SessionStartDomainService,
    private readonly writer: SessionWriteService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
  ) {}

  public skillFilesWith(skillFiles: SessionSkillFiles): void {
    this.skillFiles = skillFiles;
  }

  public labelOf(agent: string): string {
    return this.agents.find(agent)?.description.shortLabel ?? agent;
  }

  public async requireIn(
    session: SessionAggregate,
    place: SessionPlace,
  ): Promise<void> {
    if (!session.awaitsFirstStart()) {
      return;
    }
    const { steps, conversation } = this.agents.sessionsOf(session.agent);
    const [signedOut, refused] = await Promise.all([
      this.signedOutReason(session.agent, place),
      steps.refusalIn(
        place,
        this.sessionStart.conversationOf(
          session,
          conversation?.namedBy ?? "verdikt",
        ),
      ),
    ]);
    const reason = signedOut ?? refused;
    if (reason !== null) {
      throw new AgentCannotPlayStepException(reason);
    }
  }

  private async signedOutReason(
    agent: string,
    { accountEnv }: SessionPlace,
  ): Promise<string | null> {
    const { signIn } = this.agents.get(agent);
    const isAddedAccount = Object.keys(accountEnv).length > 0;
    if (
      signIn === null ||
      isAddedAccount ||
      (await signIn.state()) !== "signed-out"
    ) {
      return null;
    }
    return `${this.labelOf(agent)} is signed out, so this step did not start. Run ${signIn.command} in a terminal, then retry the step.`;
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
    const sessions = this.agents.sessionsOf(session.agent);
    if (session.awaitsFirstStart() && !this.agents.playsSteps(session.agent)) {
      throw new AgentCannotPlayStepException(
        `${this.labelOf(session.agent)} cannot play a step of a flow: give this step another agent.`,
      );
    }
    const skillFile = await this.skillFileOf(session);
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
      label: this.labelOf(session.agent),
      skillFile,
      folder: () => folderOf(session),
    });
  }

  public async ended(
    session: SessionAggregate,
    exit: SessionExit | null,
  ): Promise<void> {
    await this.mailboxGone(session);
    this.events.publish(
      new SessionEndedEvent(session.taskId, session.id, exit),
    );
  }

  public async unstarted(sessionId: string): Promise<void> {
    try {
      await this.mailboxGone(await this.writer.found(sessionId));
    } catch (error) {
      this.logger.error(
        "the session that did not start could not be cleaned up",
        { sessionId, error },
      );
    }
  }

  private async mailboxGone(session: SessionAggregate): Promise<void> {
    const sessions = this.agents.find(session.agent)?.sessions ?? null;
    if (sessions !== null) {
      await this.launches.closeMailbox(session, sessions);
    }
  }

  private async skillFileOf(session: SessionAggregate): Promise<string | null> {
    const { skillsFolder } = this.agents.get(session.agent).description;
    if (
      skillsFolder !== null ||
      session.started ||
      !session.awaitsFirstStart()
    ) {
      return null;
    }
    const skillFile = await this.skillFiles.fileOf(session.id);
    if (skillFile === null && this.sessionStart.callsSkill(session)) {
      throw new SessionSkillFileMissingException(
        "the skill of this step has no SKILL.md to read",
        { metadata: { sessionId: session.id } },
      );
    }
    return skillFile;
  }
}
