import type { AgentStart } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import {
  SessionStartDomainService,
  type StartOptions,
} from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
  WITHOUT_COMMAND_NAME,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import {
  SessionAggregate,
  type SessionChoices,
} from "@repo/core/modules/session/domain/session/session.aggregate";

export type StartingSession = SessionAggregate;

export interface StartingChoices extends SessionChoices {
  prompt: string;
}

export type SessionStartOptions = StartOptions;

export const VERDIKT_INSTRUCTION = AGENT_INSTRUCTION;

export const VERDIKT_COMMANDING_INSTRUCTION = COMMANDING_AGENT_INSTRUCTION;

export const VERDIKT_WITHOUT_COMMAND_NAME = WITHOUT_COMMAND_NAME;

export const STARTING_SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

export const STARTING_CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const starts = new SessionStartDomainService();

export function startingSession(
  at: Date,
  choices: Partial<StartingChoices> = {},
): StartingSession {
  return SessionAggregate.create({
    id: STARTING_SESSION,
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    conversationId: STARTING_CONVERSATION,
    prompt: "Fix the login",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    at,
    ...choices,
  });
}

export function agentStartOf(
  session: StartingSession,
  options: StartOptions,
): AgentStart {
  return starts.agentStartOf(session, options);
}
