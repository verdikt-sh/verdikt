import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type ClosingMessage,
  CodexStartDomainService,
} from "@repo/core/modules/session/domain/services/codex-start/codex-start.domain-service";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import type { TaskLock } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { StepOutputDomainService } from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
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
import { SessionEnvironmentService } from "@repo/core/modules/session/services/session-environment/session-environment.service";
import type { StepOutputSink } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionLaunchService } from "@repo/core/modules/session/services/session-launch/session-launch.service";
import { SessionMailboxService } from "@repo/core/modules/session/services/session-mailbox/session-mailbox.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

export interface SessionSkillFiles {
  fileOf(sessionId: string): Promise<string | null>;
}

export interface AgentLaunch {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface AgentConfines {
  readonly permissionMode: SessionPermissionMode;
}

interface AgentStartInput {
  lock: TaskLock;
  accountEnv: Readonly<Record<string, string>>;
}

interface AgentLauncher {
  readonly label: string;
  confinesOf(mode: SessionPermissionMode): AgentConfines | null;
  startOf(
    session: SessionAggregate,
    input: AgentStartInput,
  ): Promise<AgentLaunch>;
  ended(session: SessionAggregate, exit: SessionExit | null): Promise<void>;
  unstarted(session: SessionAggregate): Promise<void>;
}

const NO_SKILL_FILES: SessionSkillFiles = {
  fileOf: () => Promise.resolve(null),
};

@Injectable()
export class SessionAgentService {
  private sink: StepOutputSink | null = null;
  private skillFiles: SessionSkillFiles = NO_SKILL_FILES;
  private readonly launchers: Readonly<Record<AgentName, AgentLauncher>>;

  public constructor(
    private readonly claudeCode: ClaudeCodeService,
    private readonly codex: CodexService,
    private readonly launches: SessionLaunchService,
    private readonly sessionStart: SessionStartDomainService,
    private readonly codexStart: CodexStartDomainService,
    private readonly outputs: StepOutputDomainService,
    private readonly environments: SessionEnvironmentService,
    private readonly mailboxes: SessionMailboxService,
    private readonly writer: SessionWriteService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
  ) {
    this.launchers = {
      claude: {
        label: claudeCode.label,
        confinesOf: () => null,
        startOf: (session, input) => this.claudeStartOf(session, input),
        ended: (session, exit) => {
          this.endTold(session, exit);
          return Promise.resolve();
        },
        unstarted: () => Promise.resolve(),
      },
      codex: {
        label: codex.label,
        confinesOf: (mode) =>
          mode === "full-access" ? null : { permissionMode: "auto" },
        startOf: (session, { lock }) => this.codexStartOf(session, lock),
        ended: (session, exit) => this.codexEnded(session, exit),
        unstarted: (session) => this.codexGone(session),
      },
    };
  }

  public outputsWith(sink: StepOutputSink): void {
    this.sink = sink;
  }

  public skillFilesWith(skillFiles: SessionSkillFiles): void {
    this.skillFiles = skillFiles;
  }

  public labelOf(agent: AgentName): string {
    return this.launchers[agent].label;
  }

  public confinesOf(
    agent: AgentName,
    mode: SessionPermissionMode,
  ): AgentConfines | null {
    return this.launchers[agent].confinesOf(mode);
  }

  public startOf(
    session: SessionAggregate,
    input: AgentStartInput,
  ): Promise<AgentLaunch> {
    return this.launchers[session.agent].startOf(session, input);
  }

  public ended(
    session: SessionAggregate,
    exit: SessionExit | null,
  ): Promise<void> {
    return this.launchers[session.agent].ended(session, exit);
  }

  public async unstarted(sessionId: string): Promise<void> {
    try {
      const session = await this.writer.found(sessionId);
      await this.launchers[session.agent].unstarted(session);
    } catch (error) {
      this.logger.error(
        "the session that did not start could not be cleaned up",
        { sessionId, error },
      );
    }
  }

  private async claudeStartOf(
    session: SessionAggregate,
    { lock, accountEnv }: AgentStartInput,
  ): Promise<AgentLaunch> {
    const accepted = await this.claudeCode.accepted({
      model: session.model,
      effort: session.effort,
      fastMode: session.fastMode,
    });
    return {
      command: accepted.command,
      ...(await this.launches.launchOf(session, {
        accepted,
        accountEnv,
        lock,
      })),
    };
  }

  private async codexStartOf(
    session: SessionAggregate,
    lock: TaskLock,
  ): Promise<AgentLaunch> {
    const sessionId = session.id;
    if (session.started) {
      throw new SessionRunsOnceException(
        "A Codex step runs once; retry the step to run it again.",
        { metadata: { sessionId } },
      );
    }
    const lockedFolder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    const skillFile = await this.skillFiles.fileOf(sessionId);
    if (skillFile === null) {
      throw new SessionSkillFileMissingException(
        "the skill of this Codex step has no SKILL.md to read",
        { metadata: { sessionId } },
      );
    }
    const keys = (await this.sink?.keysOf(sessionId)) ?? null;
    const run = await this.codex.prepare(
      sessionId,
      this.codexStart.schemaOf(keys?.declared ?? null),
    );
    const mailbox =
      lockedFolder === null
        ? await this.mailboxes.open({ taskId: session.taskId, sessionId })
        : null;
    try {
      return {
        command: run.command,
        args: this.codexStart.argumentsOf(session, {
          messageFile: run.messageFile,
          schemaFile: run.schemaFile,
          skillFile,
          lockedFolder,
          requestsFolder: mailbox?.requestsFolder ?? null,
        }),
        env: this.environments.give(sessionId, {
          ...(await this.launches.commandEnvOf(session)),
          ...mailbox?.env,
          ...session.stepEnvironment,
        }),
      };
    } catch (error) {
      await this.codexGone(session);
      throw error;
    }
  }

  private async codexGone({ id, taskId }: SessionAggregate): Promise<void> {
    await this.mailboxes.close({ taskId, sessionId: id });
    await this.codex.discard(id);
  }

  private async codexEnded(
    session: SessionAggregate,
    exit: SessionExit | null,
  ): Promise<void> {
    const sessionId = session.id;
    await this.mailboxes.close({ taskId: session.taskId, sessionId });
    if (exit === null || !this.isClean(exit)) {
      await this.codex.discard(sessionId);
      this.logger.info("a Codex session ended without a closing message", {
        sessionId,
        exit,
      });
      this.endTold(session, exit);
      return;
    }
    const message = await this.closingMessageOf(sessionId);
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
    sessionId: string,
  ): Promise<ClosingMessage | null> {
    const read = this.codexStart.closingMessageOf(
      await this.codex.closingMessage(sessionId),
    );
    if (read.problem !== null) {
      this.logger.warn("the closing message of a Codex session was left out", {
        sessionId,
        problem: read.problem,
      });
    }
    return read.message;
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
      this.logger.warn("the outputs of a Codex session could not be recorded", {
        sessionId,
        sink: sink !== null,
        keys: keys !== null,
      });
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
        this.logger.warn("an output of a Codex session was refused", {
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
