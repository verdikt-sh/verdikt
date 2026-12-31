import { Injectable } from "@nestjs/common";
import type {
  AgentSessionLaunch,
  AgentSessions,
  AgentStart,
  ReadyAgent,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  AgentCannotLockException,
  AgentCannotPlayStepException,
} from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import type { TaskLock } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionCannotResumeException } from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  AGENT_COMMAND_VARIABLE,
  HOOK_TOKEN_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  SessionEnvironmentService,
  type SessionLaunchTools,
} from "@repo/core/modules/session/services/session-environment/session-environment.service";
import {
  type SessionHooks,
  SessionHooksService,
} from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import {
  type SessionMailbox,
  SessionMailboxService,
} from "@repo/core/modules/session/services/session-mailbox/session-mailbox.service";
import {
  type SessionCommandPath,
  type SessionPlugins,
  SessionPluginsService,
} from "@repo/core/modules/session/services/session-plugins/session-plugins.service";
import { SessionSkillsService } from "@repo/core/modules/session/services/session-skills/session-skills.service";

export interface SessionLaunchInput {
  agent: AgentSessions;
  ready: ReadyAgent;
  accountEnv: Readonly<Record<string, string>>;
  lock: TaskLock;
  label: string;
  skillFile: string | null;
  folder: () => Promise<string | null>;
}

interface OpenedStart {
  hooks: SessionHooks | null;
  plugins: SessionPlugins;
  path: SessionCommandPath | null;
  tools: SessionLaunchTools | null;
  mailbox: SessionMailbox | null;
}

function firstFailureOf(settled: PromiseSettledResult<unknown>[]): unknown {
  for (const result of settled) {
    if (result.status === "rejected") {
      const reason: unknown = result.reason;
      return reason;
    }
  }
  return null;
}

function agentHooksOf(
  hooks: SessionHooks | null,
  env: SessionPlugins["env"],
): AgentStart["hooks"] {
  return hooks === null
    ? null
    : {
        url: hooks.url,
        tokenVariable: HOOK_TOKEN_VARIABLE,
        commandVariable:
          AGENT_COMMAND_VARIABLE in env ? AGENT_COMMAND_VARIABLE : null,
      };
}

function hasCommand(
  { hooks, plugins, mailbox }: OpenedStart,
  { commandDoor }: AgentSessions,
): boolean {
  return (
    hooks !== null &&
    plugins.hasCommand &&
    (commandDoor === "loopback" || mailbox !== null)
  );
}

@Injectable()
export class SessionLaunchService {
  public constructor(
    private readonly sessionStart: SessionStartDomainService,
    private readonly hooks: SessionHooksService,
    private readonly plugins: SessionPluginsService,
    private readonly environments: SessionEnvironmentService,
    private readonly mailboxes: SessionMailboxService,
    private readonly skills: SessionSkillsService,
  ) {}

  public forget(sessionId: string): void {
    this.hooks.close(sessionId);
    this.environments.forget(sessionId);
  }

  public async launchOf(
    session: SessionAggregate,
    {
      agent,
      ready,
      accountEnv,
      lock,
      label,
      skillFile,
      folder,
    }: SessionLaunchInput,
  ): Promise<AgentSessionLaunch> {
    const sessionId = session.id;
    const lockedFolder = this.lockedFolderOf(session, { agent, lock });
    const conversationNamedBy = agent.conversation?.namedBy ?? "verdikt";
    this.requireConversation(session, {
      resumes: agent.resumes,
      namedBy: conversationNamedBy,
      label,
    });
    const opened = await this.openedFor(session, {
      agent,
      ready,
      folder,
    });
    const { hooks, plugins, path, tools, mailbox } = opened;
    try {
      this.requireMailbox(session, { agent, mailbox, label });
      const start = this.sessionStart.agentStartOf(session, {
        accountEnv,
        hooks: agentHooksOf(hooks, plugins.env),
        lockedFolder,
        requestsFolder: mailbox?.requestsFolder ?? null,
        mailboxCommand:
          mailbox === null
            ? null
            : {
                folder: mailbox.commandFolder,
                env: { ...plugins.env, ...path?.env, ...mailbox.env },
              },
        pluginFolders: plugins.folders,
        mcpConfig: tools?.config ?? null,
        workflowScript: tools?.workflowScript ?? null,
        skills: tools?.skills ?? null,
        skillFile,
        hasCommand: hasCommand(opened, agent),
        conversationNamedBy,
      });
      const launch = await ready.launch({
        ...start,
        prompt: await this.skills.promptFor(start.prompt, {
          skills: agent.skills,
          folder,
        }),
      });
      if (start.playsStepPrompt && !launch.tellsStatus) {
        throw new AgentCannotPlayStepException(
          `Verdikt could not set up the hooks that tell when ${label} is done, so this step did not start: retry it.`,
        );
      }
      return {
        ...launch,
        env: this.environments.give(sessionId, {
          ...accountEnv,
          ...plugins.env,
          ...path?.env,
          ...hooks?.env,
          ...mailbox?.env,
          ...tools?.env,
          ...session.stepEnvironment,
          ...launch.env,
        }),
      };
    } catch (error) {
      await this.givenUp(session, agent);
      throw error;
    }
  }

  public async closeMailbox(
    { taskId, id: sessionId }: SessionAggregate,
    { commandDoor }: AgentSessions,
  ): Promise<void> {
    if (commandDoor === "mailbox") {
      await this.mailboxes.close({ taskId, sessionId });
    }
  }

  private lockedFolderOf(
    session: SessionAggregate,
    { agent, lock }: Pick<SessionLaunchInput, "agent" | "lock">,
  ): string | null {
    const folder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    if (folder !== null && !this.locks(session, agent)) {
      throw new AgentCannotLockException(
        "this agent cannot be kept out of a locked task folder",
        { metadata: { agent: session.agent } },
      );
    }
    return folder;
  }

  private requireConversation(
    session: SessionAggregate,
    {
      resumes,
      namedBy,
      label,
    }: { resumes: boolean; namedBy: "verdikt" | "agent"; label: string },
  ): void {
    if (session.started && !resumes) {
      throw new SessionCannotResumeException(
        "this agent cannot go on with a conversation it started",
        { metadata: { sessionId: session.id } },
      );
    }
    if (session.awaitsFirstStart() && this.isLost(session, namedBy)) {
      throw new AgentCannotPlayStepException(
        `${label} did not tell Verdikt which conversation this step had, so it cannot go on from it: retry the step.`,
      );
    }
  }

  private requireMailbox(
    session: SessionAggregate,
    {
      agent,
      mailbox,
      label,
    }: Pick<SessionLaunchInput, "agent" | "label"> &
      Pick<OpenedStart, "mailbox">,
  ): void {
    if (
      session.awaitsFirstStart() &&
      agent.commandDoor === "mailbox" &&
      mailbox === null
    ) {
      throw new AgentCannotPlayStepException(
        `Verdikt could not open the mailbox ${label} records its outputs through, so this step did not start: retry it.`,
      );
    }
  }

  private locks(
    { stepIndex }: SessionAggregate,
    { locksFolder, steps }: AgentSessions,
  ): boolean {
    return stepIndex === null ? locksFolder : steps.locksFolder;
  }

  private isLost(
    session: SessionAggregate,
    namedBy: "verdikt" | "agent",
  ): boolean {
    const { kind, id } = this.sessionStart.conversationOf(session, namedBy);
    return kind === "resume" && id === null;
  }

  private async openedFor(
    session: SessionAggregate,
    {
      agent,
      ready,
      folder,
    }: Pick<SessionLaunchInput, "agent" | "folder" | "ready">,
  ): Promise<OpenedStart> {
    const { id: sessionId } = session;
    const [hooksOpened, pluginsRead, pathRead, toolsOpened, mailboxOpened] =
      await Promise.allSettled([
        this.hooks.open(sessionId, {
          taskId: session.taskId,
          stepIndex: session.stepIndex,
          playsStepPrompt: session.pendingPrompt !== null,
          model: session.model,
          effort: ready.effort,
          agentId: session.agent,
          agentVersion: ready.version,
          agent,
          goesOn: session.resumedConversationId !== null,
          folder,
        }),
        this.plugins.plugins(),
        this.plugins.commandPath(),
        this.environments.toolsOf(sessionId),
        this.mailboxOf(session, agent),
      ]);
    if (
      hooksOpened.status === "rejected" ||
      pluginsRead.status === "rejected" ||
      pathRead.status === "rejected" ||
      toolsOpened.status === "rejected" ||
      mailboxOpened.status === "rejected"
    ) {
      await this.givenUp(session, agent);
      throw firstFailureOf([
        hooksOpened,
        pluginsRead,
        pathRead,
        toolsOpened,
        mailboxOpened,
      ]);
    }
    return {
      hooks: hooksOpened.value,
      plugins: pluginsRead.value,
      path: pathRead.value,
      tools: toolsOpened.value,
      mailbox: mailboxOpened.value,
    };
  }

  private async mailboxOf(
    { taskId, id: sessionId }: SessionAggregate,
    { commandDoor }: AgentSessions,
  ): Promise<SessionMailbox | null> {
    return commandDoor === "mailbox"
      ? this.mailboxes.open({ taskId, sessionId })
      : null;
  }

  private async givenUp(
    session: SessionAggregate,
    agent: AgentSessions,
  ): Promise<void> {
    this.forget(session.id);
    await this.closeMailbox(session, agent);
  }
}
