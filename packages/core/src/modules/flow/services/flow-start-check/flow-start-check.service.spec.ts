import { EventBus, ofType } from "@nestjs/cqrs";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import {
  FlowCommandsMissingException,
  FlowInputsRefusedException,
  FlowNotFoundException,
  FlowScriptsNotTrustedException,
  FlowSecretsUnavailableException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  type FlowChoices,
  FlowService,
  type FlowStart,
} from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  putOnBranch,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import {
  firstSessionOf,
  NO_CLAUDE,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECOND_ID = "0190a3c2-7b1e-7c00-8000-000000000002";
const MEMBER_TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000004";
const THIRD_ID = "0190a3c2-7b1e-7c00-8000-000000000003";
const CHECK = "#!/bin/sh\nexit 0\n";
const CHECK_BEFORE = "#!/bin/sh\nexit 1\n";

const CHECKED_FIRST = `requires: [jq]
steps:
  - run: ./scripts/check.sh
  - skill: implement
`;

const ASKING = `inputs:
  issue: { type: [url, text], required: true }
steps:
  - skill: implement
    args: \${{ inputs.issue }}
`;

const SECRETED = `steps:
  - run: ./scripts/check.sh
    secrets: [SLACK_BOT_TOKEN, NPM_TOKEN]
  - skill: implement
`;

const TOKEN = "xoxb-planted-test-token-5521";

const CHOICES: FlowChoices = {
  model: "opus",
  effort: "high",
  permissionMode: "accept-edits",
  fastMode: false,
};

describe("FlowStartCheckService, through FlowService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let shell: FakeShellEnvironmentAdapter;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    const port = bed.module.get<symbol, unknown>(SHELL_ENVIRONMENT_PORT);
    if (!(port instanceof FakeShellEnvironmentAdapter)) {
      throw new TypeError("the bed does not run the fake shell environment");
    }
    shell = port;
    for (const place of [FLOW_BED_ROOT, FAKE_HOME]) {
      bed.skillDisk.put(`${place}/.claude/skills`, [
        { folder: "implement", text: "" },
      ]);
    }
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "checked", text: CHECKED_FIRST },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/check.sh": CHECK });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function startAsking(id: string, prompt = "/asking NW-482") {
    await createFlowTask(bed, {
      startRef: null,
      orgId: null,
      id,
      prompt,
      inputs: null,
      from: "base",
      session: firstSessionOf(id),
    });
  }

  function prepared(prompt: string) {
    return flows.prepare({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt,
      choices: CHOICES,
    });
  }

  it("asks again when a trusted script would receive a secret, and names it", async () => {
    const secrets = bed.module.get(FlowSecretService);
    await secrets.set({
      flows: null,
      tools: [],
      name: "NPM_TOKEN",
      value: TOKEN,
    });
    const write = (named: string) => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        {
          name: "checked",
          text: `steps:\n  - run: ./scripts/check.sh\n${named}  - skill: implement\n`,
        },
      ]);
    };
    const start = {
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt: "/checked",
      choices: CHOICES,
    } as const;
    write("");
    const first = await prepared("/checked");
    await flows.trust({ ...start, questions: first.questions });
    expect((await prepared("/checked")).questions).toEqual([]);

    write("    secrets: [NPM_TOKEN]\n");
    const again = await prepared("/checked");

    expect(again.questions).toMatchObject([
      {
        script: "scripts/check.sh",
        reason: "changed",
        content: `Receives these flow secrets: NPM_TOKEN\n\n${CHECK}`,
      },
    ]);
    await flows.trust({ ...start, questions: again.questions });
    expect((await prepared("/checked")).questions).toEqual([]);
  });

  it("says the permission a flow declares, and none for a plain prompt", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "wide",
        text: "permissions: full-access\nsteps:\n  - skill: implement\n",
      },
    ]);
    await expect(prepared("/wide")).resolves.toMatchObject({
      flow: "wide",
      permissionMode: "full-access",
    });
    await expect(prepared("fix the logout")).resolves.toMatchObject({
      flow: null,
      permissionMode: null,
    });
  });

  async function runsAndTasks() {
    const db = bed.module.get<symbol, FlowDb>(FLOW_DB);
    return {
      runs: await db.selectFrom("flow_run").select("id").execute(),
      tasks: await taskTitles(bed),
    };
  }

  it.each(["/tdd the logout", "fix the logout"])(
    "asks nothing about a prompt that starts no flow (%s)",
    async (prompt) => {
      await expect(prepared(prompt)).resolves.toEqual({
        flow: null,
        refused: null,
        refusedOutside: false,
        missing: [],
        missingAgents: [],
        questions: [],
        secrets: [],
        signIns: [],
        permissionMode: null,
        tools: null,
        flowTrusts: [],
      });
    },
  );

  it("looks for the agent of a prompt that starts no flow, and for no other", async () => {
    const { missingAgents } = await flows.prepare({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt: "fix the logout",
      agent: "codex",
      choices: CHOICES,
    });

    expect(missingAgents.map(({ id }) => id)).toEqual(["codex"]);
  });

  it("asks once about a project script never approved, with its content, and about no command it finds", async () => {
    shell.runnables.add("/fake/bin/jq");

    await expect(prepared("/checked add a button")).resolves.toEqual({
      flow: "checked",
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions: [
        {
          role: "flow",
          level: "project",
          root: FLOW_BED_ROOT,
          script: "scripts/check.sh",
          reason: "new",
          fingerprint: bed.module.get(TrustService).fingerprintOf(CHECK),
          content: CHECK,
          diff: null,
        },
      ],
      secrets: [],
      signIns: [],
      permissionMode: "accept-edits",
      tools: null,
      flowTrusts: [],
    });
  });

  it("asks about the refresh: script of an output beside the scripts of the steps, once each", async () => {
    const STATUS = '#!/bin/sh\necho \'{"label":"open"}\'\n';
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "shipped",
        text: [
          "steps:",
          "  - skill: implement",
          "    outputs:",
          "      pr_url: { type: url, refresh: ./scripts/pr-status.sh }",
          "      pr_again: { type: url, refresh: ./scripts/pr-status.sh }",
          "",
        ].join("\n"),
      },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/check.sh": CHECK,
      "scripts/pr-status.sh": STATUS,
    });

    const check = await prepared("/shipped add a button");

    expect(check.questions).toEqual([
      expect.objectContaining({
        level: "project",
        script: "scripts/pr-status.sh",
        reason: "new",
        content: STATUS,
      }),
    ]);
  });

  it("asks about the .js a workflow: step runs, from the flows folder", async () => {
    const WORKFLOW = 'export const meta = { name: "ship-deep" };\n';
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: "steps:\n  - workflow: ship-deep\n" },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      ".verdikt/flows/ship-deep.js": WORKFLOW,
    });

    const check = await prepared("/shipped add a button");

    expect(check.questions).toEqual([
      expect.objectContaining({
        level: "project",
        script: ".verdikt/flows/ship-deep.js",
        reason: "new",
        content: WORKFLOW,
      }),
    ]);
  });

  it("names each command a script requires that is on no folder of the agent's PATH", async () => {
    const { missing } = await prepared("/checked");

    expect(missing).toEqual(["jq"]);
  });

  it("names the agents its steps run that are not installed, apart from the commands it requires", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "checked", text: CHECKED_FIRST },
      {
        name: "codexed",
        text: `requires: [jq]
steps:
  - skill: implement
    agent: codex
  - skill: implement
    agent: claude
  - skill: implement
    agent: codex
`,
      },
    ]);

    expect(await prepared("/codexed")).toMatchObject({
      missing: ["jq"],
      missingAgents: [
        {
          id: "codex",
          label: "Codex",
          installCommand: "npm install -g @openai/codex",
        },
      ],
    });
    shell.runnables.add("/fake/bin/codex");
    expect(await prepared("/codexed")).toMatchObject({
      missing: ["jq"],
      missingAgents: [],
    });
  });

  it("checks the steps of a sub-flow a flow: step runs before the start: its scripts, its requires, its agents and its secrets", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "checked", text: CHECKED_FIRST },
      {
        name: "final",
        text: `requires: [gh]
steps:
  - run: ./scripts/check.sh
    secrets: [NPM_TOKEN]
  - skill: implement
    agent: codex
`,
      },
      {
        name: "release",
        text: "steps:\n  - skill: implement\n  - flow: /final\n",
      },
    ]);

    const check = await prepared("/release");

    expect(check).toMatchObject({
      flow: "release",
      missing: ["gh"],
      missingAgents: [expect.objectContaining({ id: "codex" })],
      questions: [expect.objectContaining({ script: "scripts/check.sh" })],
      secrets: [{ name: "NPM_TOKEN", found: "missing", ready: false }],
    });
  });

  it("asks nothing about a personal script, which runs as the user without approval", async () => {
    shell.runnables.add("/fake/bin/jq");
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "mine", text: CHECKED_FIRST },
    ]);
    bed.flowDisk.putScripts(`${FAKE_HOME}/.verdikt`, {
      "scripts/check.sh": CHECK,
    });

    await expect(prepared("/mine")).resolves.toEqual({
      flow: "mine",
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions: [],
      secrets: [],
      signIns: [],
      permissionMode: "accept-edits",
      tools: null,
      flowTrusts: [],
    });
  });

  it("asks about a new version of a script, with what changed since the one approved", async () => {
    shell.runnables.add("/fake/bin/jq");
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/check.sh",
      content: CHECK_BEFORE,
      fingerprint: trust.fingerprintOf(CHECK_BEFORE),
    });

    const { questions } = await prepared("/checked");

    expect(questions).toEqual([
      expect.objectContaining({
        level: "project",
        root: FLOW_BED_ROOT,
        script: "scripts/check.sh",
        reason: "changed",
        diff: trust.diffBetween(CHECK_BEFORE, CHECK),
      }),
    ]);
  });

  it("approves the versions it asked about, so the Start asks nothing more", async () => {
    shell.runnables.add("/fake/bin/jq");
    const { questions } = await prepared("/checked");

    await expect(
      flows.trust({
        startRef: null,
        inputs: null,
        from: "base",
        taskId: null,
        repoId: bed.repoId,
        prompt: "/checked",
        choices: CHOICES,
        questions,
      }),
    ).resolves.toBe(1);
    await expect(prepared("/checked")).resolves.toEqual({
      flow: "checked",
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions: [],
      secrets: [],
      signIns: [],
      permissionMode: "accept-edits",
      tools: null,
      flowTrusts: [],
    });
  });

  it("approves nothing when the script changed since the question was asked", async () => {
    shell.runnables.add("/fake/bin/jq");
    const { questions } = await prepared("/checked");
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/check.sh": CHECK_BEFORE,
    });

    await expect(
      flows.trust({
        startRef: null,
        inputs: null,
        from: "base",
        taskId: null,
        repoId: bed.repoId,
        prompt: "/checked",
        choices: CHOICES,
        questions,
      }),
    ).resolves.toBe(0);
  });

  it("creates a task on a flow that starts with a script, with no session and on its first step", async () => {
    shell.runnables.add("/fake/bin/jq");
    const { questions } = await prepared("/checked");
    await flows.trust({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt: "/checked",
      choices: CHOICES,
      questions,
    });

    const created = await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/checked",
      session: firstSessionOf(TASK_ID),
    });

    expect(created.sessions).toEqual([]);
    expect(created.flowStep).toMatchObject({ kind: "step", seq: 0 });
    expect(created.worktree.status).toBe("ready");
    const { runs, tasks } = await runsAndTasks();
    expect([runs.length, tasks.length]).toEqual([1, 1]);
  });

  it("adds a flow that starts with a script to a task, with no session and on its first step", async () => {
    shell.runnables.add("/fake/bin/jq");
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "plain",
      session: firstSessionOf(TASK_ID),
    });
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/check.sh": CHECK },
    });
    const { questions } = await prepared("/checked");
    await flows.trust({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt: "/checked",
      choices: CHOICES,
      questions,
    });

    const added = await addFlowSession(bed, {
      id: "0190a3c2-7b1e-7c00-8000-0000000000f2",
      taskId: TASK_ID,
      prompt: "/checked",
      agent: null,
      ...CHOICES,
    });

    expect(added.session).toBeNull();
    expect(added.flowStep).toMatchObject({ kind: "step", seq: 0 });
  });

  it("creates neither run nor session while a script of the flow is not approved", async () => {
    shell.runnables.add("/fake/bin/jq");

    await expect(
      createFlowTask(bed, {
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/checked",
        session: firstSessionOf(TASK_ID),
      }),
    ).rejects.toThrow(FlowScriptsNotTrustedException);
    await expect(runsAndTasks()).resolves.toEqual({ runs: [], tasks: [] });
  });

  it("creates neither run nor session while a command the flow requires is missing", async () => {
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/check.sh",
      content: CHECK,
      fingerprint: trust.fingerprintOf(CHECK),
    });

    await expect(
      createFlowTask(bed, {
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/checked",
        session: firstSessionOf(TASK_ID),
      }),
    ).rejects.toThrow(FlowCommandsMissingException);
    await expect(runsAndTasks()).resolves.toEqual({ runs: [], tasks: [] });
  });

  it("refuses the start of a flow whose required input has no value, naming it, and creates nothing", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "asking", text: ASKING },
    ]);

    await expect(prepared("/asking")).resolves.toEqual({
      flow: "asking",
      refused: "/asking needs its issue: type it after /asking.",
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions: [],
      secrets: [],
      signIns: [],
      permissionMode: "accept-edits",
      tools: null,
      flowTrusts: [],
    });
    await expect(prepared("/asking NW-482")).resolves.toMatchObject({
      refused: null,
    });
    await expect(
      createFlowTask(bed, {
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/asking",
        session: firstSessionOf(TASK_ID),
      }),
    ).rejects.toThrow(FlowInputsRefusedException);
    await expect(runsAndTasks()).resolves.toEqual({ runs: [], tasks: [] });
  });

  it("creates a task on a flow from the values its form filled by name, titled by its first input", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "asking", text: ASKING },
    ]);

    await expect(
      flows.prepare({
        startRef: null,
        taskId: null,
        repoId: bed.repoId,
        prompt: "/asking",
        inputs: { issue: "" },
        from: "base",
        choices: CHOICES,
      }),
    ).resolves.toMatchObject({ refused: "/asking needs its issue." });
    await createFlowTask(bed, {
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt: "/asking",
      inputs: { issue: "NW-482" },
      from: "base",
      session: firstSessionOf(TASK_ID),
    });

    await expect(taskTitles(bed)).resolves.toEqual(["/asking NW-482"]);
  });

  it("titles the task by the title: of the flow with the inputs it reads, numbers it when a task already has that title, and leaves out an input with no value", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "asking",
        text: ASKING.replace(
          "steps:",
          'title: "Fix ${{ inputs.issue }} for ${{ inputs.team }}"\nsteps:',
        ).replace("inputs:", "inputs:\n  team: { type: text }"),
      },
    ]);
    const start = async (id: string, inputs: Record<string, string>) => {
      await createFlowTask(bed, {
        startRef: null,
        orgId: null,
        id,
        prompt: "/asking",
        inputs,
        from: "base",
        session: firstSessionOf(id),
      });
    };

    await start(TASK_ID, { issue: "NW-482", team: "core" });
    await start(SECOND_ID, { issue: "NW-482", team: "core" });
    await start(THIRD_ID, { issue: "NW-483" });

    await expect(taskTitles(bed)).resolves.toEqual([
      "Fix NW-483 for",
      "Fix NW-482 for core (2)",
      "Fix NW-482 for core",
    ]);
  });

  describe("a flow with a title:", () => {
    beforeEach(() => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        { name: "asking", text: `title: Fix \${{ inputs.issue }}\n${ASKING}` },
        {
          name: "plain",
          text: `title: /plain \${{ inputs.issue }}\n${ASKING}`,
        },
      ]);
    });

    it("asks for no short title, which would replace a title: that reads like the default one", async () => {
      bed.claudeCode.answerPrints(
        Promise.resolve({ kind: "answered", text: "Rate limits" }),
      );
      await startAsking(TASK_ID, "/plain NW-482");
      await startAsking(SECOND_ID);

      expect(bed.claudeCode.asked).toEqual([]);
      await expect(taskTitles(bed)).resolves.toEqual([
        "Fix NW-482",
        "/plain NW-482",
      ]);
    });

    it("numbers the titles of two tasks started at once", async () => {
      await Promise.all([startAsking(TASK_ID), startAsking(SECOND_ID)]);

      expect((await taskTitles(bed)).toSorted()).toEqual([
        "Fix NW-482",
        "Fix NW-482 (2)",
      ]);
    });

    it("starts the next task after one that could not start", async () => {
      await startAsking(TASK_ID);

      await expect(startAsking(TASK_ID)).rejects.toThrow(
        "a task already has this id",
      );
      await startAsking(SECOND_ID);

      await expect(taskTitles(bed)).resolves.toEqual([
        "Fix NW-482 (2)",
        "Fix NW-482",
      ]);
    });

    it("counts the title of a picked-up task the list shows, and not the one of an archived task", async () => {
      const tasks = bed.module.get(TaskService);
      await startAsking(TASK_ID);
      await tasks.archive(TASK_ID, { documents: 0 });
      await startAsking(SECOND_ID);
      await expect(taskTitles(bed)).resolves.toEqual(["Fix NW-482"]);

      await tasks.pickUp({
        taskId: MEMBER_TASK_ID,
        repoId: bed.repoId,
        orgId: "0190a3c2-7b1e-7c00-8000-0000000000bb",
        memberId: "0190a3c2-7b1e-7c00-8000-0000000000cc",
        memberName: "Grace",
        title: "Fix NW-483",
        taskFolder: null,
        memberTaskState: "on",
        lockedCopies: () => Promise.resolve(null),
      });
      await startAsking(THIRD_ID, "/asking NW-483");

      await expect(taskTitles(bed)).resolves.toContain("Fix NW-483 (2)");
    });
  });

  it("refuses inputs filled by name for a flow the repository cannot launch, instead of starting a plain session", async () => {
    await expect(
      createFlowTask(bed, {
        startRef: null,
        orgId: null,
        id: TASK_ID,
        prompt: "/gone",
        inputs: { issue: "NW-482" },
        from: "base",
        session: firstSessionOf(TASK_ID),
      }),
    ).rejects.toThrow(FlowNotFoundException);
    await expect(runsAndTasks()).resolves.toEqual({ runs: [], tasks: [] });
  });

  describe("with a step that names its secrets", () => {
    const RECEIVED = {
      content: CHECK,
      secrets: ["SLACK_BOT_TOKEN", "NPM_TOKEN"],
    };

    beforeEach(async () => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        { name: "secreted", text: SECRETED },
      ]);
      const trust = bed.module.get(TrustService);
      await trust.approve({
        root: FLOW_BED_ROOT,
        script: "scripts/check.sh",
        ...RECEIVED,
        fingerprint: trust.approvalFingerprintOf(RECEIVED),
      });
    });

    it("says where it found each secret a step names, and that one is nowhere", async () => {
      await bed.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      });

      const { secrets } = await prepared("/secreted");

      expect(secrets).toEqual([
        { name: "SLACK_BOT_TOKEN", found: "device", ready: true },
        { name: "NPM_TOKEN", found: "missing", ready: false },
      ]);
    });

    it("finds a secret of the shell environment, and one kept only for other flows is not found", async () => {
      shell.launchEnv = { ...shell.launchEnv, NPM_TOKEN: "npm_shell-token-77" };
      await bed.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: ["deploy"],
        tools: [],
      });

      const { secrets } = await prepared("/secreted");

      expect(secrets).toEqual([
        { name: "SLACK_BOT_TOKEN", found: "limited", ready: false },
        { name: "NPM_TOKEN", found: "shell", ready: true },
      ]);
    });

    it("creates neither run nor session while a secret a step names is missing, naming it without any value", async () => {
      await bed.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      });

      const refused = await createFlowTask(bed, {
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/secreted",
        session: firstSessionOf(TASK_ID),
      }).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(FlowSecretsUnavailableException);
      expect(refused).toMatchObject({ metadata: { secrets: ["NPM_TOKEN"] } });
      expect(JSON.stringify(refused)).not.toContain(TOKEN);
      await expect(runsAndTasks()).resolves.toEqual({ runs: [], tasks: [] });
    });

    it("starts once every secret a step names is found", async () => {
      shell.launchEnv = { ...shell.launchEnv, NPM_TOKEN: "npm_shell-token-77" };
      await bed.module.get(FlowSecretService).set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: ["secreted"],
        tools: [],
      });

      const created = await createFlowTask(bed, {
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt: "/secreted",
        session: firstSessionOf(TASK_ID),
      });

      expect(created.flowStep).toMatchObject({ kind: "step", seq: 0 });
    });
  });

  async function startedOnScript(): Promise<FlowStart> {
    shell.runnables.add("/fake/bin/jq");
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "plain",
      session: firstSessionOf(TASK_ID),
    });
    const { questions } = await prepared("/checked");
    await flows.trust({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt: "/checked",
      choices: CHOICES,
      questions,
    });
    const launch = await flows.expand({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt: "/checked",
      choices: { ...CHOICES, fastMode: true },
    });
    if (launch === null) throw new Error("the flow did not expand");
    return flows.createSession(
      {
        ...firstSessionOf(TASK_ID),
        id: "0190a3c2-7b1e-7c00-8000-0000000000f1",
        taskId: TASK_ID,
        prompt: "/checked",
      },
      { launch, withoutTools: [], askToolsOf: [] },
    );
  }

  it("starts a flow whose first step is a script with no session, on that step", async () => {
    const steps: FlowScriptStepStartedEvent[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => steps.push(event));

    const started = await startedOnScript();

    const runId = steps[0]?.props.runId;
    expect(started).toEqual({
      session: null,
      flowStep: { kind: "step", runId, seq: 0 },
    });
    expect(steps.map(({ props }) => [props.seq, props.taskId])).toEqual([
      [0, TASK_ID],
    ]);
    await expect(
      flows.runStep({ runId: runId ?? "", seq: 0 }),
    ).resolves.toMatchObject({ seq: 0, taskId: TASK_ID });
  });

  it("opens the skill after a first script in a new session, with the choices of the launch", async () => {
    const started = await startedOnScript();
    const runId =
      started.flowStep?.kind === "step" ? started.flowStep.runId : "";

    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });

    const step = await flows.runStep({ runId, seq: 0 });
    const next = step?.run.next;
    if (next?.kind !== "session") throw new Error("no session step opened");
    const { args } = await bed.module
      .get(SessionService)
      .startOf(next.sessionId);
    expect(args.join(" ")).toContain("acceptEdits");
    expect(args.slice(-2)).toEqual(["--", "/verdikt-flow:implement"]);
  });
});

describe("FlowStartCheckService, on a device with Codex and no Claude Code", () => {
  const CLAUDE_CODE = expect.objectContaining({
    id: "claude",
    label: "Claude Code",
  });
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ overrides: [NO_CLAUDE] });
    const shell = bed.module.get<symbol, FakeShellEnvironmentAdapter>(
      SHELL_ENVIRONMENT_PORT,
    );
    shell.runnables.add("/fake/bin/codex");
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "all-codex",
        text: "steps:\n  - skill: implement\n    agent: codex\n",
      },
      {
        name: "mixed",
        text: "steps:\n  - skill: implement\n    agent: codex\n  - skill: implement\n",
      },
      {
        name: "codex-items",
        text: "steps:\n  - skill: implement\n    foreach:\n      - { label: one, agent: codex }\n      - { label: two, agent: codex }\n",
      },
      {
        name: "claude-item",
        text: "steps:\n  - skill: implement\n    agent: codex\n    foreach:\n      - { label: one }\n      - { label: two, agent: claude }\n",
      },
      {
        name: "asked-items",
        text: 'inputs:\n  lanes:\n    type: text\n    default: \'[{ "label": "one", "agent": "claude" }]\'\nsteps:\n  - skill: implement\n    agent: codex\n    foreach: ${{ inputs.lanes }}\n',
      },
      {
        name: "later-items",
        text: "steps:\n  - id: plan\n    skill: implement\n    agent: codex\n    outputs: { lanes: { type: text } }\n  - skill: implement\n    agent: codex\n    foreach: ${{ steps.plan.outputs.lanes }}\n",
      },
      {
        name: "merged",
        text: "steps:\n  - id: lanes\n    skill: implement\n    agent: codex\n    workspace: own\n    foreach: [one, two]\n  - merge: all\n",
      },
      {
        name: "merged-by-codex",
        text: "steps:\n  - id: lanes\n    skill: implement\n    agent: codex\n    workspace: own\n    foreach: [one, two]\n  - merge: all\n    resolve: { agent: codex }\n",
      },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it.each([
    ["/all-codex", []],
    ["/mixed", []],
    ["/codex-items", []],
    ["/claude-item", [CLAUDE_CODE]],
    ["/asked-items", [CLAUDE_CODE]],
    ["/later-items", []],
    ["/merged", []],
    ["/merged-by-codex", []],
  ])("names the agents %s misses", async (prompt, missingAgents) => {
    const check = await bed.module.get(FlowService).prepare({
      startRef: null,
      inputs: null,
      from: "base",
      taskId: null,
      repoId: bed.repoId,
      prompt,
      choices: CHOICES,
    });

    expect(check?.flow).toBe(prompt.slice(1));
    expect(check?.missingAgents).toEqual(missingAgents);
  });
});
