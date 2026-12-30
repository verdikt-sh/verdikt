import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  IN_MEMORY_COPIES,
  IN_MEMORY_SCRATCH,
} from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import { TestStepCommand } from "@repo/core/modules/script/commands/test-step/test-step.command";
import { GetStepTestQuery } from "@repo/core/modules/script/queries/get-step-test/get-step-test.query";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { ScriptService } from "@repo/core/modules/script/script.service";
import type {
  StepTestInput,
  StepTestView,
} from "@repo/core/modules/script/services/step-test/step-test.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  prepareStepTest,
  trustStepTest,
} from "@repo/core/test-utils/flow-testing";
import {
  fakeScriptsOf,
  type FakeScripts,
} from "@repo/core/test-utils/script-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOTIFY = "#!/bin/sh\ncurl -s https://slack.com/api/chat.postMessage\n";
const SHIP = [
  "inputs:",
  '  channel: { type: text, default: "#eng-ship" }',
  "  text: { type: text }",
  "  kind: { type: choice, options: [minor, patch] }",
  "  token: { type: text, secret: true }",
  "steps:",
  "  - skill: implement",
  "  - run: ./scripts/notify.sh",
  "    secrets: [SLACK_BOT_TOKEN]",
  "",
].join("\n");
const FLOW_ID = `project:${FLOW_BED_ROOT}:ship`;
const TARGET = { flowId: FLOW_ID, stepId: "notify" };
const PERSONAL_TARGET = { ...TARGET, orgId: null };
const NORTH = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SOUTH = "0190a3c2-7b1e-7c00-8000-00000000a002";
const SCRATCH = `${IN_MEMORY_SCRATCH}1`;
const WORKTREE = `${SCRATCH}/worktree`;
const COPY = `${IN_MEMORY_COPIES}1/notify.sh`;
const TOKEN = "xoxb-planted-test-secret-5521";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("StepTestService", () => {
  let bed: FlowBed;
  let fakes: FakeScripts;

  beforeEach(async () => {
    bed = await bootFlows({ imports: [CoreScriptModule] });
    fakes = fakeScriptsOf(bed.module);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/notify.sh": NOTIFY });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function trusted(content = NOTIFY): Promise<void> {
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/notify.sh",
      content,
      secrets: ["SLACK_BOT_TOKEN"],
      fingerprint: trust.approvalFingerprintOf({
        content,
        secrets: ["SLACK_BOT_TOKEN"],
      }),
    });
  }

  async function kept(space: string | null = null): Promise<void> {
    await expect(
      bed.module.get(FlowSecretService).set({
        space,
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set" });
  }

  function test(inputs: StepTestInput["inputs"] = null): Promise<StepTestView> {
    return bed.commands.execute(
      new TestStepCommand({ ...TARGET, inputs, orgId: null }),
    );
  }

  function shown(): Promise<StepTestView | null> {
    return bed.queries.execute(new GetStepTestQuery(TARGET));
  }

  async function ended(): Promise<StepTestView> {
    return vi.waitFor(async () => {
      const view = await shown();
      expect(view?.status).not.toBe("running");
      if (view === null) {
        throw new Error("no step test");
      }
      return view;
    });
  }

  async function spawned(count = 1): Promise<number> {
    await vi.waitFor(() => {
      expect(
        fakes.processes.spawned.filter(({ cwd }) =>
          cwd.startsWith(IN_MEMORY_SCRATCH),
        ),
      ).toHaveLength(count);
    });
    return 5000 + fakes.processes.spawned.length - 1;
  }

  it("runs the script of the local flow alone in a throwaway worktree, with an example input on stdin and the real secrets", async () => {
    await trusted();
    await kept();

    await expect(test()).resolves.toMatchObject({
      status: "running",
      script: "scripts/notify.sh",
      from: { kind: "example" },
    });
    const pid = await spawned();

    expect(fakes.processes.spawned.at(-1)).toMatchObject({
      command: "/bin/sh",
      args: [COPY],
      cwd: WORKTREE,
      env: {
        SLACK_BOT_TOKEN: TOKEN,
        VERDIKT_INPUT_ARGUMENTS: "",
        VERDIKT_FLOW_DIR: WORKTREE,
      },
    });
    expect(JSON.parse(fakes.processes.written(pid).join(""))).toEqual({
      inputs: {
        arguments: "",
        channel: { value: "#eng-ship", type: "text" },
        text: { value: "", type: "text" },
        kind: { value: "minor", type: "choice" },
        token: { value: "", type: "text" },
      },
      steps: {},
      task: { id: null, branch: null, worktree: WORKTREE, repo: null },
    });
    expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toContainEqual(
      expect.objectContaining({ path: WORKTREE, branch: null }),
    );

    fakes.processes.write(pid, {
      stream: "out",
      text: `posted with ${TOKEN}\n`,
    });
    fakes.processes.exit(pid, { code: 0, signal: null, error: null });

    const view = await ended();
    expect(view).toMatchObject({
      status: "passed",
      failure: null,
      exitCode: 0,
      durationMs: expect.any(Number),
    });
    expect(view.log.lines.map(({ text }) => text)).toEqual([
      "posted with •••• SLACK_BOT_TOKEN",
    ]);
    await vi.waitFor(() => {
      expect(
        bed.git
          .worktreesOf(FLOW_BED_ROOT)
          .some(({ path }) => path === WORKTREE),
      ).toBe(false);
    });
    expect(fakes.scripts.scratchFolders()).toEqual([]);
  });

  it("runs again with the fields the person changed, and fails on a non-zero exit", async () => {
    await trusted();
    await kept();

    await test({ text: "Release 4.2 is out", channel: "#eng-release" });
    const pid = await spawned();
    expect(JSON.parse(fakes.processes.written(pid).join(""))).toMatchObject({
      inputs: {
        channel: { value: "#eng-release" },
        text: { value: "Release 4.2 is out" },
      },
    });
    fakes.processes.write(pid, { stream: "err", text: "channel_not_found" });
    fakes.processes.exit(pid, { code: 1, signal: null, error: null });

    await expect(ended()).resolves.toMatchObject({
      status: "failed",
      failure: null,
      exitCode: 1,
      log: { lines: [{ stream: "err", text: "channel_not_found" }] },
    });
  });

  it("refuses an unapproved script and runs nothing", async () => {
    await kept();

    await test();

    await expect(ended()).resolves.toMatchObject({
      status: "failed",
      failure: { kind: "untrusted" },
      exitCode: null,
    });
    expect(fakes.processes.spawned).toEqual([]);
    expect(
      bed.git.worktreesOf(FLOW_BED_ROOT).some(({ path }) => path === WORKTREE),
    ).toBe(false);
  });

  it("tells the input and the question of a test before it runs, and runs once that question is answered", async () => {
    const before = await prepareStepTest(bed, PERSONAL_TARGET);

    expect(before).toMatchObject({
      script: "scripts/notify.sh",
      from: { kind: "example" },
      inputs: [
        { name: "channel", value: "#eng-ship", secret: false },
        { name: "text", value: "", secret: false },
        { name: "kind", value: "minor", secret: false },
        { name: "token", value: "", secret: true },
      ],
      check: {
        flow: "ship",
        refused: null,
        questions: [{ script: "scripts/notify.sh", reason: "new" }],
        secrets: [{ name: "SLACK_BOT_TOKEN", found: "missing", ready: false }],
      },
    });
    expect(fakes.processes.spawned).toEqual([]);

    await expect(
      trustStepTest(bed, {
        ...TARGET,
        questions: before?.check.questions ?? [],
      }),
    ).resolves.toBe(1);
    const after = await prepareStepTest(bed, PERSONAL_TARGET);
    expect(after?.check.questions).toEqual([]);
  });

  it("prepares nothing for a step that is not a script", async () => {
    await expect(
      prepareStepTest(bed, {
        flowId: FLOW_ID,
        stepId: "implement",
        orgId: null,
      }),
    ).resolves.toBeNull();
  });

  it("fails on a missing secret with the way to add it, and runs nothing", async () => {
    await trusted();

    await test();

    const view = await ended();
    expect(view).toMatchObject({
      status: "failed",
      failure: { kind: "secrets", missing: ["SLACK_BOT_TOKEN"] },
    });
    expect(view.log.lines.map(({ text }) => text)).toEqual([
      "Verdikt could not find the secret SLACK_BOT_TOKEN: add it in Settings › Secrets, then run the test again.",
    ]);
    expect(fakes.processes.spawned).toEqual([]);
  });

  it("shows what the script sent, masked, and keeps only the last test of the step", async () => {
    await trusted();
    await kept();

    await test();
    const first = await spawned();
    await test();
    const second = await spawned(2);
    expect(second).not.toBe(first);
    const token = fakes.processes.spawned.at(-1)?.env.VERDIKT_HOOK_TOKEN ?? "";
    bed.receiver.deliverOutput({ token, text: `sent=#eng-ship ${TOKEN}` });
    fakes.processes.exit(second, { code: 0, signal: null, error: null });

    await expect(ended()).resolves.toMatchObject({
      status: "passed",
      outputs: [{ key: "sent", value: "#eng-ship •••• SLACK_BOT_TOKEN" }],
    });
  });

  it("streams the test as it runs", async () => {
    await trusted();
    await kept();
    const watching = new AbortController();
    const seen: StepTestView["status"][] = [];
    const watched = (async () => {
      for await (const view of bed.module
        .get(ScriptService)
        .watchStepTest(TARGET, { signal: watching.signal })) {
        seen.push(view.status);
        if (view.status !== "running") {
          watching.abort();
        }
      }
    })();

    await test();
    fakes.processes.exit(await spawned(), {
      code: 0,
      signal: null,
      error: null,
    });

    await watched;
    expect(seen.at(0)).toBe("running");
    expect(seen.at(-1)).toBe("passed");
  });

  it("takes the input of the flow's last run, its secret input included, and never shows that one", async () => {
    await trusted();
    await kept();
    await createFlowTask(bed, {
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt: "/ship",
      inputs: {
        channel: "#eng-release",
        text: "Shipped",
        kind: "patch",
        token: "planted-input-secret",
      },
      from: "base",
      session: firstSessionOf(TASK_ID),
    });

    await expect(test()).resolves.toMatchObject({
      from: { kind: "run", at: expect.any(String) },
      inputs: [
        { name: "channel", value: "#eng-release" },
        { name: "text", value: "Shipped" },
        { name: "kind", value: "patch", secret: false },
        { name: "token", value: "", secret: true },
      ],
    });
    const pid = await spawned();
    expect(JSON.parse(fakes.processes.written(pid).join(""))).toMatchObject({
      inputs: { token: { value: "planted-input-secret" } },
    });
    fakes.processes.exit(pid, { code: 0, signal: null, error: null });
    await ended();

    await test({ text: "Shipped again", token: "" });
    const again = await spawned(2);
    expect(JSON.parse(fakes.processes.written(again).join(""))).toMatchObject({
      inputs: {
        text: { value: "Shipped again" },
        token: { value: "planted-input-secret" },
      },
    });
  });

  it("prefills a test only from a run of a task in the shown organisation, on a repo two organisations share", async () => {
    await trusted();
    await kept();
    const preferences = bed.module.get(PreferenceService);
    await preferences.attachOrganisation({
      orgId: NORTH,
      owner: "0190a3c2-7b1e-7c00-8000-00000000b001",
    });
    await preferences.attachOrganisation({
      orgId: SOUTH,
      owner: "0190a3c2-7b1e-7c00-8000-00000000b002",
    });
    await kept(NORTH);
    await kept(SOUTH);
    const runs = [
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000002",
        orgId: NORTH,
        channel: "#north-release",
      },
      {
        id: "0190a3c2-7b1e-7c00-8000-000000000003",
        orgId: SOUTH,
        channel: "#south-release",
      },
    ];
    for (const { id, orgId, channel } of runs) {
      await createFlowTask(bed, {
        startRef: null,
        orgId,
        id,
        prompt: "/ship",
        inputs: { channel, text: "Shipped", kind: "patch", token: "" },
        from: "base",
        session: firstSessionOf(id),
      });
    }

    const prepared = (orgId: string | null) =>
      prepareStepTest(bed, { ...TARGET, orgId });

    await expect(prepared(NORTH)).resolves.toMatchObject({
      from: { kind: "run" },
      inputs: expect.arrayContaining([
        { name: "channel", value: "#north-release", secret: false },
      ]),
    });
    await expect(prepared(SOUTH)).resolves.toMatchObject({
      from: { kind: "run" },
      inputs: expect.arrayContaining([
        { name: "channel", value: "#south-release", secret: false },
      ]),
    });
    await expect(prepared(null)).resolves.toMatchObject({
      from: { kind: "example" },
      inputs: expect.arrayContaining([
        { name: "channel", value: "#eng-ship", secret: false },
      ]),
    });
  });
});
