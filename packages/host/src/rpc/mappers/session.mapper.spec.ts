import { GetAgentInstructionQuery } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.query";
import type { GetAgentInstructionResponseDto } from "@repo/core/modules/session/queries/get-agent-instruction/get-agent-instruction.response.dto";
import { GetSessionScreenQuery } from "@repo/core/modules/session/queries/get-session-screen/get-session-screen.query";
import type { GetSessionScreenResponseDto } from "@repo/core/modules/session/queries/get-session-screen/get-session-screen.response.dto";
import type {
  SessionEffort as CoreSessionEffort,
  SessionPermissionMode as CoreSessionPermissionMode,
  SessionState as CoreSessionState,
  SessionStatus as CoreSessionStatus,
  SessionStatusChanges as CoreSessionStatusChanges,
} from "@repo/core/modules/session/session.service";
import { GetSessionAdditionsQuery } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.query";
import type { GetSessionAdditionsResponseDto } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.response.dto";
import {
  toAddSessionCommand,
  toAgentInstruction,
  toArchiveSessionCommand,
  toGetAgentInstructionQuery,
  toGetSessionAdditionsQuery,
  toGetSessionScreenQuery,
  toRenameSessionCommand,
  toRestoreSessionCommand,
  toSession,
  toSessionAdditions,
  toSessionDone,
  toSessionScreen,
  toTurnSessionCommand,
  toViewSessionCommand,
} from "@repo/host/rpc/mappers/session.mapper";
import type {
  AgentInstruction,
  ArchiveSessionInput,
  CreateSessionInput,
  Effort,
  PermissionMode,
  RenameSessionInput,
  RestoreSessionInput,
  SessionScreen,
  SessionState,
  SessionStatus,
  SessionStatusChanges,
  TurnSessionInput,
  ViewSessionInput,
} from "@repo/sdk";
import type { SessionAdditions } from "@repo/sdk/session";
import { expect, expectTypeOf, it } from "vitest";

it("names the same efforts, permission modes and session states in the contract and in core", () => {
  expectTypeOf<Effort>().toEqualTypeOf<CoreSessionEffort>();
  expectTypeOf<PermissionMode>().toEqualTypeOf<CoreSessionPermissionMode>();
  expectTypeOf<SessionState>().toEqualTypeOf<CoreSessionState>();
  expectTypeOf<SessionStatus>().toEqualTypeOf<CoreSessionStatus>();
  expectTypeOf<CoreSessionStatusChanges>().toExtend<SessionStatusChanges>();
});

it("copies into the commands only the fields core declares", () => {
  const create: CreateSessionInput = {
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    agent: "codex",
    prompt: "Write the tests",
    inputs: null,
    from: "local",
    withoutTools: ["videos/fetch"],
    askToolsOf: ["improve"],
    stepsAgent: "codex",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  };
  const turn: TurnSessionInput = {
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    state: "off",
  };
  const view: ViewSessionInput = {
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    opened: true,
  };
  const rename: RenameSessionInput = {
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    title: "Login crash",
  };
  const archive: ArchiveSessionInput = {
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  };
  const restore: RestoreSessionInput = {
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  };
  Reflect.set(archive, "smuggled", true);
  Reflect.set(restore, "smuggled", true);
  Reflect.set(rename, "smuggled", true);
  Reflect.set(view, "smuggled", true);
  Reflect.set(create, "smuggled", true);
  Reflect.set(turn, "smuggled", true);

  expect(toAddSessionCommand(create).props).toStrictEqual({
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    agent: "codex",
    prompt: "Write the tests",
    inputs: null,
    from: "local",
    withoutTools: ["videos/fetch"],
    askToolsOf: ["improve"],
    stepsAgent: "codex",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
  });
  expect(toRenameSessionCommand(rename).props).toStrictEqual({
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    title: "Login crash",
  });
  expect(toViewSessionCommand(view).props).toStrictEqual({
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    opened: true,
  });
  expect(
    toViewSessionCommand({ sessionId: null, opened: false }).props,
  ).toStrictEqual({
    sessionId: null,
    opened: false,
  });
  expect(toArchiveSessionCommand(archive).props).toStrictEqual({
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  });
  expect(toRestoreSessionCommand(restore).props).toStrictEqual({
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
  });
  expect(toTurnSessionCommand(turn).props).toStrictEqual({
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    state: "off",
  });
});

it("answers a session with when it was last active, as an ISO date", () => {
  expect(
    toSession({
      id: "0190a3c2-7b1e-7c00-9000-000000000001",
      title: "Write the tests",
      status: "idle",
      markedUnread: true,
      state: "on",
      lastActiveAt: new Date("2026-11-16T10:00:00.000Z"),
      conversationMissing: true,
      agent: "codex",
    }),
  ).toEqual({
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    title: "Write the tests",
    status: "idle",
    markedUnread: true,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: true,
    agent: "codex",
  });
  expect(toSessionDone()).toBeNull();
});

it("asks for the agent instruction with no input, and answers its text whole with its line count", () => {
  expectTypeOf<AgentInstruction>().toEqualTypeOf<GetAgentInstructionResponseDto>();
  expect(toGetAgentInstructionQuery()).toBeInstanceOf(GetAgentInstructionQuery);
  expect(
    toAgentInstruction({ text: "First line.\n\n- A rule.", lines: 3 }),
  ).toEqual({ text: "First line.\n\n- A rule.", lines: 3 });
});

it("asks for the session additions with no input, and answers each kind with its parts in order", () => {
  expectTypeOf<SessionAdditions>().toEqualTypeOf<GetSessionAdditionsResponseDto>();
  expect(toGetSessionAdditionsQuery()).toBeInstanceOf(GetSessionAdditionsQuery);
  const additions: GetSessionAdditionsResponseDto = {
    additions: [
      {
        kind: "flow-step",
        parts: [
          { place: "system-prompt", text: "{only when}\nEnd the step." },
          { place: "first-message", text: "/{skill} {arguments}" },
        ],
      },
    ],
  };
  expect(toSessionAdditions(additions)).toEqual(additions);
});

it("asks for the last screen of a session by its id, and answers it whole or nothing", () => {
  expectTypeOf<SessionScreen>().toEqualTypeOf<GetSessionScreenResponseDto | null>();
  expect(
    toGetSessionScreenQuery({
      sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    }),
  ).toEqual(
    new GetSessionScreenQuery({
      sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    }),
  );
  expect(toSessionScreen({ screen: "Done.\r\n$ " })).toEqual({
    screen: "Done.\r\n$ ",
  });
  expect(toSessionScreen(null)).toBeNull();
});
