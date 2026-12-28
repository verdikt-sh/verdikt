import { RestoreSessionCommand } from "@repo/core/modules/archive/commands/restore-session/restore-session.command";
import { ArchiveSessionCommand } from "@repo/core/modules/session/commands/archive-session/archive-session.command";
import type { CreateSessionResponseDto } from "@repo/core/modules/session/commands/create-session/create-session.response.dto";
import { MarkSessionUnreadCommand } from "@repo/core/modules/session/commands/mark-session-unread/mark-session-unread.command";
import { RenameSessionCommand } from "@repo/core/modules/session/commands/rename-session/rename-session.command";
import { TurnSessionCommand } from "@repo/core/modules/session/commands/turn-session/turn-session.command";
import { ViewSessionCommand } from "@repo/core/modules/session/commands/view-session/view-session.command";
import { GetAgentInstructionQuery } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.query";
import type { GetAgentInstructionResponseDto } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.response.dto";
import { GetSessionScreenQuery } from "@repo/core/modules/session/queries/get-session-screen/get-session-screen.query";
import type { GetSessionScreenResponseDto } from "@repo/core/modules/session/queries/get-session-screen/get-session-screen.response.dto";
import { AddSessionCommand } from "@repo/core/modules/task/commands/add-session/add-session.command";
import type { AddSessionResponseDto } from "@repo/core/modules/task/commands/add-session/add-session.response.dto";
import { GetSessionAdditionsQuery } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.query";
import type { GetSessionAdditionsResponseDto } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.response.dto";
import {
  toSessionTarget,
  toStepRunTarget,
} from "@repo/host/rpc/mappers/flow.mapper";
import type {
  ArchiveSessionInput,
  AgentInstruction,
  CreateSessionInput,
  MarkSessionUnreadInput,
  RenameSessionInput,
  RestoreSessionInput,
  Session,
  SessionCreated,
  SessionDone,
  SessionScreen,
  SessionScreenInput,
  TurnSessionInput,
  ViewSessionInput,
} from "@repo/sdk";
import type { SessionAdditions } from "@repo/sdk/session";

export function toAddSessionCommand(
  input: CreateSessionInput,
): AddSessionCommand {
  return new AddSessionCommand({
    id: input.id,
    taskId: input.taskId,
    prompt: input.prompt,
    from: input.from,
    withoutTools: input.withoutTools,
    askToolsOf: input.askToolsOf,
    agent: input.agent ?? null,
    model: input.model,
    effort: input.effort,
    permissionMode: input.permissionMode,
    fastMode: input.fastMode,
  });
}

export function toSession(session: CreateSessionResponseDto): Session {
  return {
    id: session.id,
    title: session.title,
    status: session.status,
    markedUnread: session.markedUnread,
    state: session.state,
    lastActiveAt: session.lastActiveAt.toISOString(),
    conversationMissing: session.conversationMissing,
    agent: session.agent,
  };
}

export function toSessionCreated(
  created: AddSessionResponseDto,
): SessionCreated {
  return {
    session: created.session === null ? null : toSession(created.session),
    flowStep:
      created.flowStep === null
        ? null
        : created.flowStep.kind === "session"
          ? toSessionTarget(created.flowStep)
          : toStepRunTarget(created.flowStep),
  };
}

export function toTurnSessionCommand(
  input: TurnSessionInput,
): TurnSessionCommand {
  return new TurnSessionCommand({
    sessionId: input.sessionId,
    state: input.state,
  });
}

export function toRenameSessionCommand(
  input: RenameSessionInput,
): RenameSessionCommand {
  return new RenameSessionCommand({
    sessionId: input.sessionId,
    title: input.title,
  });
}

export function toViewSessionCommand(
  input: ViewSessionInput,
): ViewSessionCommand {
  return new ViewSessionCommand({
    sessionId: input.sessionId,
    opened: input.opened,
  });
}

export function toMarkSessionUnreadCommand(
  input: MarkSessionUnreadInput,
): MarkSessionUnreadCommand {
  return new MarkSessionUnreadCommand({
    sessionId: input.sessionId,
  });
}

export function toArchiveSessionCommand(
  input: ArchiveSessionInput,
): ArchiveSessionCommand {
  return new ArchiveSessionCommand({
    sessionId: input.sessionId,
  });
}

export function toRestoreSessionCommand(
  input: RestoreSessionInput,
): RestoreSessionCommand {
  return new RestoreSessionCommand({
    taskId: input.taskId,
    sessionId: input.sessionId,
  });
}

export function toSessionDone(_done: void): SessionDone {
  return null;
}

export function toGetAgentInstructionQuery(): GetAgentInstructionQuery {
  return new GetAgentInstructionQuery();
}

export function toAgentInstruction(
  instruction: GetAgentInstructionResponseDto,
): AgentInstruction {
  return { text: instruction.text, lines: instruction.lines };
}

export function toGetSessionAdditionsQuery(): GetSessionAdditionsQuery {
  return new GetSessionAdditionsQuery();
}

export function toSessionAdditions(
  read: GetSessionAdditionsResponseDto,
): SessionAdditions {
  return {
    additions: read.additions.map(({ kind, parts }) => ({
      kind,
      parts: parts.map(({ place, text }) => ({ place, text })),
    })),
  };
}

export function toGetSessionScreenQuery(
  input: SessionScreenInput,
): GetSessionScreenQuery {
  return new GetSessionScreenQuery({ sessionId: input.sessionId });
}

export function toSessionScreen(
  kept: GetSessionScreenResponseDto | null,
): SessionScreen {
  if (kept === null) {
    return null;
  }
  return { screen: kept.screen };
}
