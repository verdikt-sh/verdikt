import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import {
  FlowAskOpenedEvent,
  type NotifyAskInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-ask-opened.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import {
  FlowService,
  type FrozenScript,
} from "@repo/core/modules/flow/flow.service";
import { IN_MEMORY_COPIES } from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import {
  ANSWERED_ASK,
  INVALID_ANSWER,
  NOTIFY_GRACE_MS,
} from "@repo/core/modules/script/services/notify-script/notify-script.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootScripts,
  SCRIPT_TEST_WORKTREES,
  type ScriptBed,
  scriptTaskId,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

const NOTIFY = '#!/bin/sh\ncurl -s "$SLACK_WEBHOOK" --data @-\n';
const ROOT = "/code/platform";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const RUN_ID = "0190a3c2-7b1e-7c00-8000-00000000f10e";
const ASK_ID = `${RUN_ID}/3`;
const OTHER_ASK_ID = "0190a3c2-7b1e-7c00-8000-00000000f10f/0";
const FIRST_PID = 5000;
const INPUT: NotifyAskInput = {
  ask: "choose",
  question: "Which one goes on?",
  flow: "ship-compare",
  run: RUN_ID,
  step: "pick",
  with: { channel: "#ship" },
  variants: [
    {
      label: "claude",
      rank: 1,
      score: 0.82,
      why: ["smaller diff"],
      kind: null,
      minutes: null,
      artifacts: [],
    },
  ],
};

describe("NotifyScriptService", () => {
  let bed: ScriptBed;
  let script: FrozenScript;
  let relayed: MockInstance<FlowService["relayAnswer"]>;
  let failed: MockInstance<FlowService["notifyFailed"]>;

  beforeEach(async () => {
    bed = await bootScripts();
    await bed.createTask({ index: 1, title: "Fix the login" });
    await settledScript(bed.module, {
      taskId: scriptTaskId(1),
      script: "launch",
      statuses: ["absent"],
    });
    script = {
      level: "project",
      root: ROOT,
      path: "scripts/notify.sh",
      fingerprint: bed.module.get(TrustService).fingerprintOf(NOTIFY),
      content: NOTIFY,
    };
    bed.scripts.write(`${WORKTREE}/scripts/notify.sh`, NOTIFY);
    const flows = bed.module.get(FlowService);
    relayed = vi.spyOn(flows, "relayAnswer").mockResolvedValue("answered");
    failed = vi.spyOn(flows, "notifyFailed").mockResolvedValue(true);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function trusted(secrets: string[] = []): Promise<void> {
    const trust = bed.module.get(TrustService);
    const { root, path, content } = script;
    await trust.approve({
      root,
      script: path,
      content,
      secrets,
      fingerprint: trust.approvalFingerprintOf({ content, secrets }),
    });
  }

  function open(secrets: string[] = [], taskId = scriptTaskId(1)): void {
    bed.events.publish(
      new FlowAskOpenedEvent({
        runId: RUN_ID,
        taskId,
        seq: 3,
        askId: ASK_ID,
        flow: "ship-compare",
        script,
        secrets,
        input: INPUT,
      }),
    );
  }

  async function spawned(): Promise<Record<string, string>> {
    await vi.waitFor(() => {
      expect(bed.processes.spawned).toHaveLength(1);
    });
    return bed.processes.spawned[0]?.env ?? {};
  }

  function answer(token: string, body: Record<string, unknown>) {
    return bed.receiver.deliverAnswer({ token, text: JSON.stringify(body) });
  }

  it("runs a trusted notify: script in the worktree with the ask on stdin and its id in VERDIKT_ASK_ID", async () => {
    await trusted();

    open();
    const env = await spawned();

    expect(bed.processes.spawned[0]).toMatchObject({
      args: [`${IN_MEMORY_COPIES}1/notify.sh`],
      cwd: WORKTREE,
    });
    expect(env).toMatchObject({
      VERDIKT_ASK_ID: ASK_ID,
      VERDIKT_HOOK_TOKEN: expect.any(String),
    });
    expect(JSON.parse(bed.processes.written(FIRST_PID)[0] ?? "")).toEqual(
      INPUT,
    );
  });

  it("relays the answer the script sends, with who answered and through what", async () => {
    await trusted();
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";

    const verdict = await answer(token, {
      ask: ASK_ID,
      choice: "claude",
      by: "@ana",
      via: "Slack #ship",
      note: "looks right",
    });

    expect(verdict).toEqual({ accepted: true, refusal: null });
    expect(relayed).toHaveBeenCalledWith({
      runId: RUN_ID,
      seq: 3,
      choice: "claude",
      answerer: {
        kind: "script",
        by: "@ana",
        via: "Slack #ship",
        note: "looks right",
        script: "scripts/notify.sh",
      },
    });
  });

  it("says a question it does not know does not exist, and lists every question open in its task", async () => {
    await trusted();
    const asks = vi.spyOn(bed.module.get(FlowService), "openAsks");
    asks.mockResolvedValue([
      { askId: ASK_ID, question: "Which one goes on?\nPick with care." },
      { askId: OTHER_ASK_ID, question: "Which reviewer?" },
    ]);
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";
    const unknown = {
      ask: "other",
      choice: "claude",
      by: null,
      via: null,
      note: null,
    };

    await expect(answer(token, unknown)).resolves.toEqual({
      accepted: false,
      refusal: `This question does not exist. Open questions:\n  ${ASK_ID}  Which one goes on?\n  ${OTHER_ASK_ID}  Which reviewer?`,
      reason: "invalid",
    });
    expect(asks).toHaveBeenCalledWith(scriptTaskId(1));

    asks.mockResolvedValue([]);
    await expect(answer(token, unknown)).resolves.toEqual({
      accepted: false,
      refusal: "This question does not exist. No question is open.",
      reason: "invalid",
    });
    expect(relayed).not.toHaveBeenCalled();
  });

  it("refuses to answer another open question, and names the one it was started for", async () => {
    await trusted();
    vi.spyOn(bed.module.get(FlowService), "openAsks").mockResolvedValue([
      { askId: ASK_ID, question: "Which one goes on?" },
      { askId: OTHER_ASK_ID, question: "Which reviewer?" },
    ]);
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";

    await expect(
      answer(token, {
        ask: OTHER_ASK_ID,
        choice: "ana",
        by: null,
        via: null,
        note: null,
      }),
    ).resolves.toEqual({
      accepted: false,
      refusal: `This script can only answer the question it was started for: ${ASK_ID}`,
      reason: "invalid",
    });
    expect(relayed).not.toHaveBeenCalled();
  });

  it("refuses an answer it cannot read, or for an ask already answered", async () => {
    await trusted();
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";
    relayed.mockResolvedValue("closed");
    const base = { choice: "claude", by: null, via: null, note: null };

    await expect(answer(token, { ...base, choice: "" })).resolves.toEqual({
      accepted: false,
      refusal: INVALID_ANSWER,
      reason: "invalid",
    });
    await expect(answer(token, { ...base, ask: ASK_ID })).resolves.toEqual({
      accepted: false,
      refusal: ANSWERED_ASK,
      reason: "closed",
    });
  });

  it("marks the notify failed when the script exits non-zero, and leaves the ask open", async () => {
    await trusted();
    open();
    await spawned();

    bed.processes.exit(FIRST_PID, { code: 1, signal: null, error: null });

    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith({ runId: RUN_ID, seq: 3 });
    });
    expect(relayed).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(bed.scripts.scratchFolders()).toEqual([]);
    });
  });

  it("never runs a notify: script nobody trusted, and marks the notify failed", async () => {
    open();

    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith({ runId: RUN_ID, seq: 3 });
    });
    expect(bed.processes.spawned).toEqual([]);
  });

  it("marks the notify failed when a secret it names is missing", async () => {
    await trusted(["SLACK_WEBHOOK"]);

    open(["SLACK_WEBHOOK"]);

    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith({ runId: RUN_ID, seq: 3 });
    });
    expect(bed.processes.spawned).toEqual([]);
  });

  it("stops the script once the ask is answered elsewhere", async () => {
    await trusted();
    open();
    await spawned();

    bed.events.publish(
      new FlowAskClosedEvent({ runId: RUN_ID, seq: 3, askId: ASK_ID }),
    );

    await vi.waitFor(() => {
      expect(bed.processes.signals).toContainEqual(
        expect.objectContaining({ signal: "SIGTERM" }),
      );
    });
    bed.processes.exit(FIRST_PID, {
      code: null,
      signal: "SIGTERM",
      error: null,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(failed).not.toHaveBeenCalled();
  });

  it("stops the script when its run stops", async () => {
    await trusted();
    open();
    await spawned();

    bed.events.publish(
      new FlowRunStoppedEvent({ runId: RUN_ID, taskId: scriptTaskId(1) }),
    );

    await vi.waitFor(() => {
      expect(bed.processes.signals).toContainEqual(
        expect.objectContaining({ signal: "SIGTERM" }),
      );
    });
  });

  it("leaves the script that answered to exit on its own", async () => {
    await trusted();
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";
    await answer(token, {
      ask: ASK_ID,
      choice: "claude",
      by: null,
      via: null,
      note: null,
    });

    bed.events.publish(
      new FlowAskClosedEvent({ runId: RUN_ID, seq: 3, askId: ASK_ID }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(bed.processes.signals).toEqual([]);
  });

  it("stops the script that answered once it outlives the grace after its answer", async () => {
    await trusted();
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";
    await answer(token, {
      ask: ASK_ID,
      choice: "claude",
      by: null,
      via: null,
      note: null,
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      bed.events.publish(
        new FlowAskClosedEvent({ runId: RUN_ID, seq: 3, askId: ASK_ID }),
      );
      await vi.advanceTimersByTimeAsync(NOTIFY_GRACE_MS - 1);
      expect(bed.processes.signals).toEqual([]);

      await vi.advanceTimersByTimeAsync(1);

      expect(bed.processes.signals).toContainEqual(
        expect.objectContaining({ signal: "SIGTERM" }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops the script when its task is turned off", async () => {
    await trusted();
    open();
    await spawned();

    bed.events.publish(new TaskStateChangedEvent(scriptTaskId(1), "off"));

    await vi.waitFor(() => {
      expect(bed.processes.signals).toContainEqual(
        expect.objectContaining({ signal: "SIGTERM" }),
      );
    });
  });

  it("starts one script for an ask opened again while its script still runs", async () => {
    await trusted();
    open();
    await spawned();

    open();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(bed.processes.spawned).toHaveLength(1);
  });

  it("has the asks of a task opened again once the task is turned on", async () => {
    const again = vi.spyOn(bed.module.get(FlowService), "openAsksAgain");

    bed.events.publish(new TaskStateChangedEvent(scriptTaskId(1), "on"));

    await vi.waitFor(() => {
      expect(again).toHaveBeenCalledWith(scriptTaskId(1));
    });
  });

  it("starts no script for the ask of a task that is off, and marks no notify failed", async () => {
    await trusted();
    await bed.turnTask({ index: 1, state: "off" });

    open();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(bed.processes.spawned).toEqual([]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("never starts the script of an ask closed while it was being opened", async () => {
    await trusted();

    open();
    bed.events.publish(
      new FlowAskClosedEvent({ runId: RUN_ID, seq: 3, askId: ASK_ID }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(bed.processes.spawned).toEqual([]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("waits for the worktree of its task before it starts the script", async () => {
    await trusted();
    bed.scripts.write(
      `${SCRIPT_TEST_WORKTREES}/fix-the-signup/scripts/notify.sh`,
      NOTIFY,
    );

    open([], scriptTaskId(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(bed.processes.spawned).toEqual([]);
    await bed.createTask({ index: 2, title: "Fix the signup" });

    await vi.waitFor(() => {
      expect(bed.processes.spawned).toContainEqual(
        expect.objectContaining({
          cwd: `${SCRIPT_TEST_WORKTREES}/fix-the-signup`,
        }),
      );
    });
    expect(failed).not.toHaveBeenCalled();
  });

  it("marks the notify failed when the worktree it waits for fails", async () => {
    await trusted();
    open([], scriptTaskId(2));
    await new Promise((resolve) => setTimeout(resolve, 20));

    bed.git.removeRepository(ROOT);
    await bed.createTask({ index: 2, title: "Fix the signup" });

    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith({ runId: RUN_ID, seq: 3 });
    });
    expect(bed.processes.spawned).toEqual([]);
  });

  it("starts nothing for a task turned off while its notify waits for the worktree", async () => {
    await trusted();
    bed.scripts.write(
      `${SCRIPT_TEST_WORKTREES}/fix-the-signup/scripts/notify.sh`,
      NOTIFY,
    );
    open([], scriptTaskId(2));
    await new Promise((resolve) => setTimeout(resolve, 20));

    bed.events.publish(new TaskStateChangedEvent(scriptTaskId(2), "off"));
    await bed.createTask({ index: 2, title: "Fix the signup" });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(bed.processes.spawned).toEqual([]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("stops the script whose answer lost to an answer given elsewhere", async () => {
    await trusted();
    open();
    const token = (await spawned()).VERDIKT_HOOK_TOKEN ?? "";
    relayed.mockImplementation(() => {
      bed.events.publish(
        new FlowAskClosedEvent({ runId: RUN_ID, seq: 3, askId: ASK_ID }),
      );
      return Promise.resolve("closed");
    });

    await answer(token, {
      ask: ASK_ID,
      choice: "claude",
      by: null,
      via: null,
      note: null,
    });

    await vi.waitFor(() => {
      expect(bed.processes.signals).toContainEqual(
        expect.objectContaining({ signal: "SIGTERM" }),
      );
    });
  });
});
