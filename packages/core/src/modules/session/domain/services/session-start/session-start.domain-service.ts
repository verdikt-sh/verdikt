import { Injectable } from "@nestjs/common";
import type {
  AgentHooks,
  AgentMailboxCommand,
  AgentStart,
  AgentStartConversation,
  AgentUnattendedRun,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import type { TaskLock } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionLockNotReadyException,
  SessionMemberTaskGoneException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  frozenSkillCallOf,
  type FrozenSkillsPlugin,
} from "@repo/core/modules/skill/domain/skill/frozen-skill.catalog";

export interface StartOptions {
  accountEnv: Readonly<Record<string, string>>;
  hooks: AgentHooks | null;
  lockedFolder: string | null;
  requestsFolder: string | null;
  mailboxCommand: AgentMailboxCommand | null;
  pluginFolders: readonly string[];
  mcpConfig: string | null;
  workflowScript: string | null;
  skills: FrozenSkillsPlugin | null;
  conversationNamedBy: "verdikt" | "agent";
  hasCommand: boolean;
}

export interface UnattendedOptions extends Pick<
  StartOptions,
  "accountEnv" | "hooks" | "lockedFolder" | "mcpConfig" | "conversationNamedBy"
> {
  requestsFolder: string | null;
  skillFile: string | null;
  outputs: readonly string[];
}

const SKILL_CALL = /^\/(?<skill>\S+)/u;

@Injectable()
export class SessionStartDomainService {
  public lockedFolderOf(taskId: string, lock: TaskLock): string | null {
    this.refuseIfRefused(taskId, lock);
    if (lock.kind !== "folder") {
      return null;
    }
    if (lock.folder === null) {
      throw new SessionLockNotReadyException(
        "the task folder of a picked-up task is not known yet",
        { metadata: { taskId } },
      );
    }
    return lock.folder;
  }

  public refuseIfRefused(taskId: string, lock: TaskLock): void {
    if (lock.kind !== "refused") {
      return;
    }
    if (lock.reason === "put-down") {
      throw new SessionTaskPutDownException("the task is put down", {
        metadata: { taskId },
      });
    }
    throw new SessionMemberTaskGoneException(
      `its member's task is ${lock.reason}`,
      { metadata: { taskId } },
    );
  }

  public callsSkill({
    pendingPrompt,
    prompt,
  }: Pick<SessionAggregate, "pendingPrompt" | "prompt">): boolean {
    return SKILL_CALL.test(pendingPrompt ?? prompt);
  }

  public agentStartOf(
    session: SessionAggregate,
    { skills, conversationNamedBy, ...options }: StartOptions,
  ): AgentStart {
    const prompt =
      session.pendingPrompt ?? (session.started ? null : session.prompt);
    return {
      ...options,
      conversation: this.conversationOf(session, conversationNamedBy),
      prompt: prompt === null ? null : this.calling(prompt, skills),
      model: session.model,
      permissionMode: session.permissionMode,
      instruction: this.instructionOf(session, options.hasCommand),
      isStep: this.isStep(session),
      skillsFolder: skills?.folder ?? null,
    };
  }

  public unattendedRunOf(
    session: SessionAggregate,
    { conversationNamedBy, ...options }: UnattendedOptions,
  ): AgentUnattendedRun {
    return {
      ...options,
      runId: session.id,
      conversation: this.conversationOf(session, conversationNamedBy),
      prompt: session.pendingPrompt ?? session.prompt,
      model: session.model,
      effort: session.effort,
      permissionMode: session.permissionMode,
      instruction: this.instructionOf(session, options.requestsFolder !== null),
    };
  }

  private instructionOf(
    { stepInstruction }: SessionAggregate,
    hasCommand: boolean,
  ): string {
    const instruction = hasCommand
      ? COMMANDING_AGENT_INSTRUCTION
      : AGENT_INSTRUCTION;
    return stepInstruction === null
      ? instruction
      : `${instruction}\n\n${stepInstruction}`;
  }

  private calling(prompt: string, plugin: FrozenSkillsPlugin | null): string {
    const called = SKILL_CALL.exec(prompt)?.groups?.skill ?? null;
    return called !== null && plugin?.skills.includes(called) === true
      ? `/${frozenSkillCallOf(called)}${prompt.slice(called.length + 1)}`
      : prompt;
  }

  public conversationOf(
    session: SessionAggregate,
    namedBy: StartOptions["conversationNamedBy"],
  ): AgentStartConversation {
    const id = session.conversationId;
    const resumed = session.resumedConversationId;
    const neverTold = namedBy === "agent" && session.conversationFile === null;
    if (session.started && neverTold) {
      return { kind: "resume", id: null };
    }
    if (session.started || resumed === id) {
      return { kind: "resume", id };
    }
    return resumed === null
      ? { kind: "new", id }
      : { kind: "fork", from: resumed, id };
  }

  private isStep(session: SessionAggregate): boolean {
    return session.pendingPrompt !== null || session.stepInstruction !== null;
  }
}
