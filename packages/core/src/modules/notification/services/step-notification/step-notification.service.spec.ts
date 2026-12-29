import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import {
  FlowRunInterruptedEvent,
  type InterruptionCause,
} from "@repo/core/modules/flow/domain/flow-run/flow-run-interrupted.event";
import { FlowStepContinuedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-continued.event";
import { FlowStepHeldEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-held.event";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { StepClearanceService } from "@repo/core/modules/notification/services/step-clearance/step-clearance.service";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootNotifications,
  type NotificationBed,
  tellFlowRunEnded,
} from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000e5";
const TARGET = { kind: "step", taskId: TASK, runId: RUN, seq: 3 };

describe("StepNotificationService", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
    bed = await bootNotifications(directory);
    await bed.createTask({ index: 1, title: "Ship the sync" });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function held(missing: string[]): Promise<void> {
    return bed.module.get(StepNotificationService).handle(
      new FlowStepHeldEvent({
        runId: RUN,
        taskId: TASK,
        seq: 3,
        flow: "ship",
        step: "implement",
        missing,
      }),
    );
  }

  function interrupted(cause: InterruptionCause): Promise<void> {
    return bed.module.get(StepNotificationService).handle(
      new FlowRunInterruptedEvent({
        runId: RUN,
        taskId: TASK,
        seq: 3,
        flow: "ship",
        step: "implement",
        cause,
      }),
    );
  }

  function finished(): Promise<void> {
    return tellFlowRunEnded(
      bed.module,
      new FlowRunEndedEvent({
        runId: RUN,
        taskId: TASK,
        seq: 3,
        flow: "ship",
        status: "success",
        at: new Date("2026-12-01T10:09:00.000Z"),
      }),
    );
  }

  it("says which outputs a step lacks, as a run that needs the user", async () => {
    await held(["pr_url"]);
    await held(["pr_url", "branch"]);

    expect(bed.notifier.notified).toEqual([
      {
        id: `step-held:${RUN}:3`,
        kind: "needs-you",
        title: "/ship",
        subtitle: "Needs you · implement · in Ship the sync",
        body: "It ended without pr_url. Enter the value to go on.",
        target: TARGET,
        sound: true,
      },
      expect.objectContaining({
        body: "It ended without pr_url and branch. Enter the values to go on.",
      }),
    ]);
  });

  it("says a run was cut because Verdikt quit", async () => {
    await interrupted("quit");

    expect(bed.notifier.notified).toEqual([
      {
        id: `run-interrupted:${RUN}`,
        kind: "step-failed",
        title: "/ship",
        subtitle: "Stopped · implement · in Ship the sync",
        body: "Verdikt quit while this step worked. Open it to go on.",
        target: TARGET,
        sound: true,
      },
    ]);
  });

  it("says a run was cut because its task was turned off, though its task is off", async () => {
    await bed.turnTask({ index: 1, state: "off" });

    await interrupted("turned-off");

    expect(bed.notifier.notified.map(({ body }) => body)).toEqual([
      "Its task was turned off while this step worked. Open it to go on.",
    ]);
  });

  it("clears a run that was cut once its step goes on", async () => {
    await bed.module
      .get(StepClearanceService)
      .handle(new FlowStepContinuedEvent({ runId: RUN, taskId: TASK, seq: 3 }));

    expect(bed.notifier.cleared).toContainEqual({
      kind: "failed-steps",
      runId: RUN,
    });
  });

  it("tells the end of a quiet task's run as an automation that finished, not as a flow", async () => {
    const notifications = bed.module.get(NotificationService);
    notifications.answerQuietTasksWith({
      isQuiet: () => Promise.resolve(true),
    });
    await notifications.choose({
      tool: null,
      event: "automation-finished",
      isOn: false,
    });
    await finished();
    expect(bed.notifier.notified).toEqual([]);

    await notifications.choose({
      tool: null,
      event: "automation-finished",
      isOn: true,
    });
    await notifications.choose({
      tool: null,
      event: "flow-finished",
      isOn: false,
    });
    await finished();

    expect(bed.notifier.notified).toMatchObject([
      { kind: "reply-finished", title: "/ship", body: "The run finished." },
    ]);
  });
});
