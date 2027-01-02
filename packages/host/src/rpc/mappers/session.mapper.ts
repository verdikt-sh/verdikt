import { RestoreSessionCommand } from "@repo/core/modules/archive/commands/restore-session/restore-session.command";
import { ArchiveSessionCommand } from "@repo/core/modules/session/commands/archive-session/archive-session.command";
import type { CreateSessionResponseDto } from "@repo/core/modules/session/commands/create-session/create-session.response.dto";
import { MarkSessionReadCommand } from "@repo/core/modules/session/commands/mark-session-read/mark-session-read.command";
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
import { KeepSessionScreenCommand } from "@repo/core/modules/terminal/commands/keep-session-screen/keep-session-screen.command";
import { PressInSessionCommand } from "@repo/core/modules/terminal/commands/press-in-session/press-in-session.command";
import { SendToSessionCommand } from "@repo/core/modules/terminal/commands/send-to-session/send-to-session.command";
import { StartSessionCommand } from "@repo/core/modules/terminal/commands/start-session/start-session.command";
import { AwaitSessionStartQuery } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query";
import type { AwaitSessionStartResponseDto } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.response.dto";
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
  SessionScreenKept,
  TurnSessionInput,
  ViewSessionInput,
} from "@repo/sdk";
import type {
  InterruptSessionInput,
  MarkSessionReadInput,
  PressInSessionInput,
  SendToSessionInput,
  SessionAdditions,
  SessionStartOutcome,
  StartSessionInput,
} from "@repo/sdk/session";

export function toAddSessionCommand(
  input: CreateSessionInput,
): AddSessionCommand {
  return new AddSessionCommand({
    id: input.id,
    taskId: input.taskId,
    prompt: input.prompt,
    inputs: input.inputs,
    from: input.from,
    withoutTools: input.withoutTools,
    askToolsOf: input.askToolsOf,
    stepsAgent: input.stepsAgent ?? null,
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

export function toMarkSessionReadCommand(
  input: MarkSessionReadInput,
): MarkSessionReadCommand {
  return new MarkSessionReadCommand({ sessionId: input.sessionId });
}

export function toSendToSessionCommand(
  input: SendToSessionInput,
): SendToSessionCommand {
  return new SendToSessionCommand({
    sessionId: input.sessionId,
    text: input.text,
  });
}

export function toPressInSessionCommand(
  input: PressInSessionInput,
): PressInSessionCommand {
  return new PressInSessionCommand({
    sessionId: input.sessionId,
    keys: input.keys,
  });
}

export function toInterruptSessionCommand(
  input: InterruptSessionInput,
): PressInSessionCommand {
  return new PressInSessionCommand({
    sessionId: input.sessionId,
    keys: ["Escape"],
  });
}

export function toStartSessionCommand(
  input: StartSessionInput,
): StartSessionCommand {
  return new StartSessionCommand({ sessionId: input.sessionId });
}

export function toAwaitSessionStartQuery(
  input: StartSessionInput,
): AwaitSessionStartQuery {
  return new AwaitSessionStartQuery({ sessionId: input.sessionId });
}

export function toSessionStartOutcome(
  outcome: AwaitSessionStartResponseDto | null,
): SessionStartOutcome {
  if (outcome === null) return null;
  return { kind: outcome.kind, code: outcome.code };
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

export function toKeepSessionScreenCommand(
  input: SessionScreenInput,
): KeepSessionScreenCommand {
  return new KeepSessionScreenCommand({ sessionId: input.sessionId });
}

export function toSessionScreenKept(kept: boolean): SessionScreenKept {
  return { kept };
}
