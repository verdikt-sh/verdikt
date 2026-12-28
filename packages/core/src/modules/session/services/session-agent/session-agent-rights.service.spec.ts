import { ofType } from "@nestjs/cqrs";
import type { AgentPermissionMode } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AGENT_DESCRIPTIONS } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { FrictionReportedEvent } from "@repo/core/modules/session/domain/session/friction-reported.event";
import { SessionAgentService } from "@repo/core/modules/session/services/session-agent/session-agent.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { startingSession } from "@repo/core/test-utils/agent-start-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

describe("SessionAgentService, who an agent is", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    sessions = bed.module.get(SessionService);
    await bed.commands.execute(
      new CreateSessionCommand({
        id: SESSION,
        taskId: TASK,
        prompt: "Write the tests",
        agent: null,
        model: "opus",
        effort: "high",
        permissionMode: "accept-edits",
        fastMode: false,
      }),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it.each(AGENT_DESCRIPTIONS)(
    "takes the label of $id from its description",
    ({ id, shortLabel }) => {
      expect(bed.module.get(SessionAgentService).labelOf(id)).toBe(shortLabel);
    },
  );

  it.each<{
    agent: string;
    permissionMode: AgentPermissionMode;
    confined: AgentPermissionMode | null;
  }>([
    { agent: "codex", permissionMode: "own", confined: "auto" },
    { agent: "codex", permissionMode: "full-access", confined: null },
    { agent: "claude", permissionMode: "ask", confined: null },
  ])(
    "confines a $agent step in the mode $permissionMode to $confined",
    ({ agent, permissionMode, confined }) => {
      const step = startingSession(new Date(), { permissionMode });
      step.prepareStep(
        {
          seq: 1,
          title: null,
          prompt: "/review",
          model: "default",
          effort: "high",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
          agent,
        },
        new Date(),
      );

      expect(bed.module.get(SessionAgentService).confinesOf(step)).toEqual(
        confined === null ? null : { permissionMode: confined },
      );
    },
  );

  it("holds the narrower of the mode it started with and the one it reports", async () => {
    await sessions.startOf(SESSION);
    const receiver = bed.module.get<symbol, FakeHookReceiverAdapter>(
      HOOK_RECEIVER_PORT,
      { strict: false },
    );
    const [token = ""] = receiver.admitted();
    const modesAfter = async (body: unknown) => {
      receiver.deliver({ token, event: "PreToolUse", body });
      const rights = await sessions.rightsOf(SESSION);
      return [rights?.permissionMode, rights?.widestMode];
    };

    await expect(
      modesAfter({ permission_mode: "bypassPermissions" }),
    ).resolves.toEqual(["accept-edits", "full-access"]);
    const narrowed = ["ask", "accept-edits"];
    await expect(modesAfter({ permission_mode: "plan" })).resolves.toEqual(
      narrowed,
    );
    await expect(
      modesAfter({ permission_mode: "acceptEdits", agent_id: "a1" }),
    ).resolves.toEqual(narrowed);
    await expect(modesAfter({ permission_mode: "later" })).resolves.toEqual(
      narrowed,
    );
  });

  it("does for a session what its command asks, with no hook of Claude Code", async () => {
    sessions.answerHooksWith({
      diagnostics: () => Promise.resolve("## Versions"),
      flowCheck: (_sessionId, name) =>
        Promise.resolve({
          checked: true,
          passed: true,
          text: `${name} passes`,
        }),
    });
    const heard: unknown[] = [];
    bed.events.pipe(ofType(FrictionReportedEvent)).subscribe(({ friction }) => {
      heard.push(friction);
    });
    const gestures = sessions.gesturesOf(SESSION);

    await expect(gestures.friction(" slow ")).resolves.toMatchObject({
      accepted: true,
    });
    await expect(gestures.friction(" ")).resolves.toMatchObject({
      accepted: false,
      reason: "invalid",
    });
    await expect(gestures.diagnostics()).resolves.toBe("## Versions");
    await expect(gestures.flowCheck("ship")).resolves.toMatchObject({
      text: "ship passes",
    });
    await expect(gestures.output("a=b")).resolves.toMatchObject({
      accepted: false,
    });
    expect(heard).toEqual([
      expect.objectContaining({
        taskId: TASK,
        sessionId: SESSION,
        sentence: "slow",
        model: "opus",
        agent: "claude",
        agentVersion: null,
      }),
    ]);
  });

  it("tells the rights of a session, sandboxed once its task is picked up", async () => {
    await expect(sessions.rightsOf(SESSION)).resolves.toEqual({
      taskId: TASK,
      agentLabel: "Claude",
      permissionMode: "accept-edits",
      widestMode: "accept-edits",
      sandboxed: false,
      awaitsPerson: false,
      awaited: [],
      isOn: true,
    });

    sessions.lockWith({
      lockOf: () => Promise.resolve({ kind: "folder", folder: "/lock" }),
    });
    await expect(sessions.rightsOf(SESSION)).resolves.toMatchObject({
      sandboxed: true,
    });
    await expect(sessions.rightsOf(TASK)).resolves.toBeNull();
  });
});
