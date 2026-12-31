import { Injectable } from "@nestjs/common";
import type {
  AgentSessionLaunch,
  AgentSessions,
  AgentStart,
  ReadyAgent,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotLockException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import type { TaskLock } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionRunsOnceException } from "@repo/core/modules/session/domain/session/session.exceptions";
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
  type SessionPlugins,
  SessionPluginsService,
} from "@repo/core/modules/session/services/session-plugins/session-plugins.service";
import { SessionSkillsService } from "@repo/core/modules/session/services/session-skills/session-skills.service";

export interface UnattendedCommand {
  env: Record<string, string>;
  hooks: AgentStart["hooks"];
}

export interface SessionLaunchInput {
  agent: AgentSessions;
  ready: ReadyAgent;
  accountEnv: Readonly<Record<string, string>>;
  lock: TaskLock;
  folder: () => Promise<string | null>;
}

interface OpenedStart {
  hooks: SessionHooks | null;
  plugins: SessionPlugins;
  tools: SessionLaunchTools | null;
  mailbox: SessionMailbox | null;
}

const NO_FOLDER = (): Promise<null> => Promise.resolve(null);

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

  public async commandOf(
    session: SessionAggregate,
    {
      agentVersion,
      agent,
    }: { agentVersion: string | null; agent: AgentSessions | null },
  ): Promise<UnattendedCommand> {
    const [hooks, command] = await Promise.all([
      this.hooks.open(session.id, {
        taskId: session.taskId,
        stepIndex: session.stepIndex,
        playsStepPrompt: false,
        model: session.model,
        effort: session.effort,
        agentId: session.agent,
        agentVersion,
        agent,
        attended: false,
        goesOn: session.resumedConversationId !== null,
        folder: NO_FOLDER,
      }),
      this.plugins.commandEnv(),
    ]);
    return {
      env: { ...command, ...hooks?.env },
      hooks: agentHooksOf(hooks, command),
    };
  }

  public forget(sessionId: string): void {
    this.hooks.close(sessionId);
    this.environments.forget(sessionId);
  }

  public async launchOf(
    session: SessionAggregate,
    { agent, ready, accountEnv, lock, folder }: SessionLaunchInput,
  ): Promise<AgentSessionLaunch> {
    const sessionId = session.id;
    const lockedFolder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    if (lockedFolder !== null && !agent.locksFolder) {
      throw new AgentCannotLockException(
        "this agent cannot be kept out of a locked task folder",
        { metadata: { agent: session.agent } },
      );
    }
    if (session.started && !agent.resumes) {
      throw new SessionRunsOnceException(
        "this agent cannot go on with a conversation it started",
        { metadata: { sessionId } },
      );
    }
    const opened = await this.openedFor(session, {
      agent,
      ready,
      folder,
    });
    const { hooks, plugins, tools, mailbox } = opened;
    try {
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
                env: { ...plugins.env, ...mailbox.env },
              },
        pluginFolders: plugins.folders,
        mcpConfig: tools?.config ?? null,
        workflowScript: tools?.workflowScript ?? null,
        skills: tools?.skills ?? null,
        hasCommand: hasCommand(opened, agent),
        conversationNamedBy: agent.conversation?.namedBy ?? "verdikt",
      });
      const launch = await ready.launch({
        ...start,
        prompt: await this.skills.promptFor(start.prompt, {
          skills: agent.skills,
          folder,
        }),
      });
      return {
        ...launch,
        env: this.environments.give(sessionId, {
          ...accountEnv,
          ...plugins.env,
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

  private async openedFor(
    session: SessionAggregate,
    {
      agent,
      ready,
      folder,
    }: Pick<SessionLaunchInput, "agent" | "folder" | "ready">,
  ): Promise<OpenedStart> {
    const { id: sessionId } = session;
    const [hooksOpened, pluginsRead, toolsOpened, mailboxOpened] =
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
          attended: true,
          goesOn: session.resumedConversationId !== null,
          folder,
        }),
        this.plugins.plugins(),
        this.environments.toolsOf(sessionId),
        this.mailboxOf(session, agent),
      ]);
    if (
      hooksOpened.status === "rejected" ||
      pluginsRead.status === "rejected" ||
      toolsOpened.status === "rejected" ||
      mailboxOpened.status === "rejected"
    ) {
      await this.givenUp(session, agent);
      throw firstFailureOf([
        hooksOpened,
        pluginsRead,
        toolsOpened,
        mailboxOpened,
      ]);
    }
    return {
      hooks: hooksOpened.value,
      plugins: pluginsRead.value,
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
