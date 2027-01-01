import { SessionService } from "@repo/core/modules/session/session.service";
import { KeepSessionScreenCommand } from "@repo/core/modules/terminal/commands/keep-session-screen/keep-session-screen.command";
import { StartSessionCommand } from "@repo/core/modules/terminal/commands/start-session/start-session.command";
import { AwaitSessionStartQuery } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query";
import {
  createFlowTask,
  FLOW_BED_ROOT,
} from "@repo/core/test-utils/flow-testing";
import {
  bootStepTerminals,
  type StepTerminalBed,
} from "@repo/core/test-utils/step-terminal-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const LONGER_THAN_A_KEPT_SCREEN = "x".repeat(256 * 1024 + 1);

describe("KeepSessionScreenCommandHandler", () => {
  let bed: StepTerminalBed;
  let sessions: SessionService;

  beforeEach(async () => {
    bed = await bootStepTerminals({ graceMs: 1000, idleMs: 100 });
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, []);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "Write the tests",
      session: firstSessionOf(TASK_ID),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function start(): Promise<void> {
    await bed.commands.execute(
      new StartSessionCommand({ sessionId: SESSION_ID }),
    );
    await bed.queries.execute(
      new AwaitSessionStartQuery({ sessionId: SESSION_ID }),
    );
  }

  function keep(): Promise<boolean> {
    return bed.commands.execute(
      new KeepSessionScreenCommand({ sessionId: SESSION_ID }),
    );
  }

  it("has stored the screen of the running agent when it answers", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    claude.emit("Fixed in login.ts.");

    await expect(keep()).resolves.toBe(true);

    await expect(sessions.lastScreen(SESSION_ID)).resolves.toBe(
      "Fixed in login.ts.",
    );
  });

  it("leaves the screen kept before when the new one is too long to keep", async () => {
    await start();
    const claude = await bed.claudeAt(0);
    claude.emit("Fixed in login.ts.");
    await keep();
    claude.emit(LONGER_THAN_A_KEPT_SCREEN);

    await expect(keep()).resolves.toBe(true);

    await expect(sessions.lastScreen(SESSION_ID)).resolves.toBe(
      "Fixed in login.ts.",
    );
  });

  it("says no for a session that has no agent running", async () => {
    await expect(keep()).resolves.toBe(false);
  });
});
