import type { ShownScript } from "@repo/core/modules/automation/automation.service";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  ShownFlowTrust,
  ShownTool,
} from "@repo/core/modules/flow/flow.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  endFetch,
  REPORT,
  runAutomation,
  TOOL_START,
  runOnceLaunched,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { disconnectBedRepo } from "@repo/core/test-utils/flow-testing";
import { PROJECT_TOOLS } from "@repo/core/test-utils/tool-testing";
import { PROMPT_MAX_LENGTH } from "@repo/sdk/task-title";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s3cret-value";
const TEXT = "the tickets of last week";
const DIGEST = "steps:\n  - skill: digest\n";
const DIGEST_FORM = {
  name: "Digest",
  flow: { level: "project", name: "digest" },
  inputs: {},
  agent: null,
  starts: { kind: "schedule", cron: "0 8 * * *" },
} as const;
const REPORT_WITH_A_TOOL = `
inputs:
  client: { type: text, required: true }
steps:
  - id: collect
    tool: collect
  - id: review
    ask: Send the report?
`;
const CHANGED = "#!/bin/sh\necho changed\n";

describe("AutomationService", () => {
  let bed: AutomationBed;

  beforeEach(async () => {
    bed = await bootAutomations();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function automationOf(
    id: string,
  ): Promise<AutomationDetailResponseDto> {
    const automation = await bed.automations.get(id);
    if (automation === null) {
      throw new Error("the automation is gone");
    }
    return automation;
  }

  async function historyOf(automationId: string) {
    const { occurrences } = await bed.automations.listOccurrences({
      automationId,
      after: null,
      limit: 50,
    });
    return occurrences.map(({ id, status, skipReason }) => ({
      id,
      status,
      skipReason,
    }));
  }

  async function heldRun(automationId: string) {
    const { id } = await runAutomation(bed, automationId);
    const held = await bed.automations.getOccurrence(id);
    if (held === null) {
      throw new Error("the run is gone");
    }
    return held;
  }

  async function approvedRun(
    id: string,
    shown:
      | readonly ShownScript[]
      | { tools: readonly ShownTool[]; flowTrusts?: readonly ShownFlowTrust[] },
  ) {
    await bed.automations.approve({
      id,
      shown: "tools" in shown ? [] : shown,
      shownTools: "tools" in shown ? shown.tools : [],
      shownFlowTrusts: "tools" in shown ? (shown.flowTrusts ?? []) : [],
    });
    return runOnceLaunched(bed, id);
  }

  async function withToken(): Promise<string> {
    await trustScripts(bed);
    const { id } = await createAutomation(bed, {
      inputs: { client: "acme", token: SECRET },
    });
    return id;
  }

  function stored(id: string) {
    return bed.module
      .get<symbol, AutomationDb>(AUTOMATION_DB)
      .selectFrom("automation")
      .select(["cron", "trigger"])
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
  }

  function renamed(id: string) {
    return bed.automations.update({
      id,
      name: "Renamed",
      flow: { level: "project", name: "report" },
      repoId: bed.repoId,
      launchText: null,
      inputs: { client: "acme" },
      agent: null,
      starts: { kind: "schedule", cron: "0 8 * * *" },
    });
  }

  function retold(id: string, launchText: string | null) {
    return bed.automations.update({
      id,
      ...DIGEST_FORM,
      repoId: bed.repoId,
      launchText,
    });
  }

  describe("creating and changing", () => {
    it("says a flow asks at the step of a tool that waits for a yes", async () => {
      bed.putFlow(
        "report",
        REPORT_WITH_A_TOOL.replace(
          "tool: collect",
          "tool: collect\n    confirm: true",
        ),
      );
      bed.toolDisk.put(`${PROJECT_TOOLS}/collect.sh`, "echo collect\n");

      expect(
        await bed.automations.flowAsks({
          repoId: bed.repoId,
          level: "project",
          name: "report",
        }),
      ).toBe(1);
    });

    it("keeps an automation, on, with its next run", async () => {
      const created = await createAutomation(bed);

      expect(created).toMatchObject({
        name: "Client report",
        flow: { id: "project:/code/platform:report", name: "report" },
        repo: { id: bed.repoId, name: "platform" },
        launchText: null,
        inputs: { client: "acme" },
        agent: null,
        starts: { kind: "schedule", cron: "0 8 * * *" },
        enabled: true,
        pause: null,
        lastRun: null,
        runs: [],
      });
      expect(created.nextRunAt).toBeInstanceOf(Date);
      expect(await bed.automations.list(null)).toHaveLength(1);
      expect(await bed.automations.list("another-org")).toEqual([]);
    });

    it("keeps the tool that starts one, asks for no input an event fills, and has no next run", async () => {
      const created = await createAutomation(bed, {
        inputs: {},
        starts: TOOL_START,
      });

      expect(await bed.automations.get(created.id)).toMatchObject({
        starts: TOOL_START,
        enabled: true,
        pause: null,
        nextRunAt: null,
      });
      expect(await stored(created.id)).toMatchObject({ cron: "0 0 30 2 *" });
    });

    it("is started by a personal tool alone, for now", async () => {
      await expect(
        bed.automations.create({
          ...DIGEST_FORM,
          flow: { level: "project", name: "report" },
          inputs: { client: "acme" },
          orgId: null,
          repoId: bed.repoId,
          launchText: null,
          starts: {
            ...TOOL_START,
            tool: { level: "project", name: "ready-tickets" },
          },
        }),
      ).resolves.toMatchObject({
        automation: null,
        errors: { tool: "not-personal", flow: null, inputs: [] },
      });
    });

    it("writes a schedule as it always did, and drops the tool once a schedule takes its place", async () => {
      const { id } = await createAutomation(bed, { starts: TOOL_START });

      const { automation } = await renamed(id);

      expect(automation?.nextRunAt).toBeInstanceOf(Date);
      expect(await stored(id)).toMatchObject({
        cron: "0 8 * * *",
        trigger: null,
      });
    });

    it("lets an event fill no secret, no skill, and nothing the flow does not ask", async () => {
      bed.putFlow(
        "report",
        `inputs:
  token: { type: text, secret: true, label: Token }
  which: { type: skill }
  note: { type: text }
steps:
  - id: review
    ask: Send the report?
`,
      );
      const { automation, errors } = await bed.automations.create({
        ...DIGEST_FORM,
        flow: { level: "project", name: "report" },
        orgId: null,
        repoId: bed.repoId,
        launchText: null,
        starts: {
          ...TOOL_START,
          fills: {
            inputs: {
              token: "title",
              which: "title",
              note: "title",
              gone: "title",
            },
            launchText: null,
          },
        },
      });

      expect(automation).toBeNull();
      expect(errors?.inputs).toEqual([
        { name: "token", label: "Token", kind: "not-for-events" },
        { name: "which", label: null, kind: "not-for-events" },
        { name: "gone", label: null, kind: "unknown" },
      ]);
    });

    it("stays unpaused once checked again while an event fills what is missing, and is paused for any other input", async () => {
      const { id } = await createAutomation(bed, {
        inputs: {},
        starts: TOOL_START,
      });
      const rechecks = bed.module.get(AutomationRecheckService);

      await rechecks.recheckOne(id);
      expect(await bed.automations.get(id)).toMatchObject({ pause: null });

      bed.putFlow(
        "report",
        REPORT.replace(
          "  token:",
          "  week: { type: text, required: true }\n  token:",
        ),
      );
      await rechecks.recheckOne(id);
      expect(await bed.automations.get(id)).toMatchObject({
        pause: { reason: "input-missing", inputs: [{ name: "week" }] },
      });

      bed.putFlow("report", REPORT);
      await rechecks.recheckOne(id);
      expect(await bed.automations.get(id)).toMatchObject({ pause: null });
    });

    it("says what is wrong with each field, and writes nothing", async () => {
      const { automation, errors } = await bed.automations.create({
        orgId: null,
        name: "  ",
        flow: { level: "project", name: "report" },
        repoId: bed.repoId,
        launchText: null,
        inputs: { extra: "1" },
        agent: null,
        starts: { kind: "schedule", cron: "0 0 30 2 *" },
      });

      expect(automation).toBeNull();
      expect(errors).toEqual({
        name: "blank",
        repo: null,
        flow: null,
        flowProblem: null,
        inputs: [
          { name: "extra", label: null, kind: "unknown" },
          { name: "client", label: "Client", kind: "missing" },
        ],
        launchText: null,
        secrets: null,
        tool: null,
        cron: { reason: "never", part: null, value: "0 0 30 2 *" },
      });
      expect(await bed.automations.list(null)).toEqual([]);
    });

    it("refuses a flow that works in the user's checkout, one that is gone and a project that is gone", async () => {
      bed.putFlow("here", "task: false\nsteps:\n  - ask: Fine?\n");
      const refusal = async (name: string, repoId = bed.repoId) =>
        (
          await bed.automations.create({
            orgId: null,
            name: "Report",
            flow: { level: "project", name },
            repoId,
            launchText: null,
            inputs: {},
            agent: null,
            starts: { kind: "schedule", cron: "0 8 * * *" },
          })
        ).errors;

      expect(await refusal("here")).toMatchObject({ flow: "on-checkout" });
      expect(await refusal("gone")).toMatchObject({ flow: "missing" });
      expect(await refusal("report", "no-repo")).toMatchObject({
        repo: "missing",
        flow: null,
      });
    });

    it("keeps a secret answer out of the database and out of what it returns", async () => {
      const { id, ...created } = await createAutomation(bed, {
        inputs: { client: "acme", token: SECRET },
      });

      expect(created.inputs).toEqual({ client: "acme" });
      expect(created.secretInputs).toEqual([{ name: "token", kept: true }]);
      await trustScripts(bed);
      const run = await runAutomation(bed, id);
      expect(JSON.stringify([created, run])).not.toContain(SECRET);
      expect(JSON.stringify(bed.logger)).not.toContain(SECRET);
    });

    it("keeps a secret answer a change does not name, and forgets it when it is blank", async () => {
      const { id } = await createAutomation(bed, {
        inputs: { client: "acme", token: SECRET },
      });
      const change = (inputs: Record<string, string>) =>
        bed.automations.update({
          id,
          name: "Weekly",
          flow: { level: "project", name: "report" },
          repoId: bed.repoId,
          launchText: null,
          inputs,
          agent: null,
          starts: { kind: "schedule", cron: "0 8 * * 1" },
        });

      expect((await change({ client: "globex" })).automation).toMatchObject({
        name: "Weekly",
        starts: { kind: "schedule", cron: "0 8 * * 1" },
        inputs: { client: "globex" },
        secretInputs: [{ name: "token", kept: true }],
      });
      expect(
        (await change({ client: "globex", token: "" })).automation,
      ).toMatchObject({ secretInputs: [] });
    });

    it("has no next run once turned off", async () => {
      const { id } = await createAutomation(bed);

      expect(await bed.automations.turn({ id, enabled: false })).toMatchObject({
        enabled: false,
        nextRunAt: null,
      });
    });

    it("previews three runs, or says what is wrong", () => {
      expect(bed.automations.preview("0 8 * * *").next).toHaveLength(3);
      expect(bed.automations.preview("@daily")).toEqual({
        problem: { reason: "nickname", part: null, value: "@daily" },
        next: [],
      });
    });

    it("says at which step the flow first asks", async () => {
      expect(
        await bed.automations.flowAsks({
          repoId: bed.repoId,
          level: "project",
          name: "report",
        }),
      ).toBe(2);
    });
  });

  describe("running now", () => {
    it("starts a task named after the automation and the time, even when it is off", async () => {
      const { id } = await createAutomation(bed);
      await bed.automations.turn({ id, enabled: false });
      await trustScripts(bed);

      const run = await runAutomation(bed, id);

      expect(run).toMatchObject({
        status: "working",
        trigger: "manual",
        scheduledFor: null,
        step: 1,
        steps: 2,
        task: { place: "live" },
      });
      expect(
        await bed.module.get(TaskService).titleOf(run.task?.id ?? ""),
      ).toMatch(/^Client report · \d{4}-\d{2}-\d{2} \d{2}h\d{2}m$/u);
      expect(await automationOf(id)).toMatchObject({
        enabled: false,
        lastRun: { id: run.id },
        runs: [{ id: run.id }],
      });
    });

    it("starts one task when asked twice at once, and says the second was skipped", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);

      const asked = await Promise.all([
        bed.automations.runNow(id),
        bed.automations.runNow(id),
      ]);
      await Promise.all(
        asked.map((one) => runOnceLaunched(bed, one?.id ?? "")),
      );

      const history = await historyOf(id);
      expect(history).toHaveLength(2);
      expect(history).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ status: "working" }),
          expect.objectContaining({
            status: "skipped",
            skipReason: "still-working",
          }),
        ]),
      );
      expect(await bed.module.get(TaskService).liveIds()).toHaveLength(1);
    });

    it("starts beside a run that waits for an answer, and gives its question", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      const first = await runAutomation(bed, id);
      await endFetch(bed, { taskId: first.task?.id ?? "", status: "success" });

      expect(await bed.automations.getOccurrence(first.id)).toMatchObject({
        status: "waiting",
        step: 2,
        question: "Send the report?",
      });
      expect(await runAutomation(bed, id)).toMatchObject({ status: "working" });
    });

    it("does not let one automation's launch wait on another's", async () => {
      const slow = await createAutomation(bed, { name: "Slow" });
      const quick = await createAutomation(bed, { name: "Quick" });
      await trustScripts(bed);
      const tasks = bed.module.get(TaskService);
      const create = tasks.create.bind(tasks);
      const release = Promise.withResolvers<void>();
      vi.spyOn(tasks, "create").mockImplementation(async (props, options) => {
        if (options.title?.startsWith("Slow") === true) {
          await release.promise;
        }
        return create(props, options);
      });

      const waiting = await bed.automations.runNow(slow.id);
      expect(await runAutomation(bed, quick.id)).toMatchObject({
        status: "working",
      });
      expect(
        await bed.automations.getOccurrence(waiting?.id ?? ""),
      ).toMatchObject({ status: "starting" });

      release.resolve();
      expect(await runOnceLaunched(bed, waiting?.id ?? "")).toMatchObject({
        status: "working",
      });
    });
  });

  describe("a held run", () => {
    it("waits for a script nobody approved, then starts once it is", async () => {
      const { id } = await createAutomation(bed);
      const held = await heldRun(id);

      expect(held).toMatchObject({
        status: "held",
        task: null,
        hold: {
          reason: "scripts",
          scripts: [{ script: "scripts/fetch.sh", reason: "new" }],
        },
        questions: [{ script: "scripts/fetch.sh", reason: "new" }],
      });
      expect(await bed.module.get(TaskService).liveIds()).toEqual([]);

      expect(await approvedRun(held.id, held.questions)).toMatchObject({
        status: "working",
        skipReason: null,
      });
    });

    it("waits for a tool nobody approved, then starts once it is", async () => {
      bed.putFlow("report", REPORT_WITH_A_TOOL);
      bed.toolDisk.put(`${PROJECT_TOOLS}/collect.sh`, "echo collect\n");
      const { id } = await createAutomation(bed);
      const held = await heldRun(id);

      expect(held).toMatchObject({
        status: "held",
        task: null,
        hold: {
          reason: "scripts",
          scripts: [{ script: "collect.sh", reason: "new" }],
        },
        questions: [],
        tools: [{ name: "collect", reason: "new" }],
      });
      expect(await bed.module.get(TaskService).liveIds()).toEqual([]);

      expect(
        await approvedRun(held.id, {
          tools: held.tools.map(({ name }) => ({
            name,
            fingerprint: "another one",
          })),
        }),
      ).toMatchObject({ status: "held" });
      await approvedRun(held.id, { tools: held.tools });
      expect(await bed.module.get(TaskService).liveIds()).toHaveLength(1);
    });

    it("waits for the trust-tools line of its flow, then starts once it is approved", async () => {
      bed.putFlow("report", `trust-tools: true${REPORT_WITH_A_TOOL}`);
      bed.toolDisk.put(`${PROJECT_TOOLS}/collect.sh`, "echo collect\n");
      const { id } = await createAutomation(bed);
      const held = await heldRun(id);

      expect(held).toMatchObject({
        status: "held",
        hold: { reason: "scripts", scripts: [{ reason: "new" }] },
        questions: [],
        tools: [],
        flowTrusts: [{ flow: "report", tools: ["collect"] }],
      });

      expect(await approvedRun(held.id, { tools: [] })).toMatchObject({
        status: "held",
      });
      await approvedRun(held.id, held);
      expect(await bed.module.get(TaskService).liveIds()).toHaveLength(1);
    });

    it("waits for a key a tool lacks", async () => {
      bed.putFlow("report", REPORT_WITH_A_TOOL);
      bed.toolDisk.put(
        `${PROJECT_TOOLS}/collect.sh`,
        "# Collect.\n# secrets: [CRM_KEY]\necho collect\n",
      );
      const { id } = await createAutomation(bed);
      const held = await heldRun(id);

      expect(await approvedRun(held.id, { tools: held.tools })).toMatchObject({
        status: "held",
        hold: { reason: "secret", secrets: ["CRM_KEY"] },
      });
    });

    it("stays held when the script changed again since it was shown", async () => {
      const { id } = await createAutomation(bed);
      const held = await heldRun(id);
      bed.putScript(CHANGED);

      expect(await approvedRun(held.id, held.questions)).toMatchObject({
        status: "held",
        hold: { reason: "scripts" },
      });
      const [question] =
        (await bed.automations.getOccurrence(held.id))?.questions ?? [];
      expect(question?.content).toBe(CHANGED);
    });

    it("gives its place to a newer one", async () => {
      const { id } = await createAutomation(bed);
      const first = await heldRun(id);
      const second = await heldRun(id);

      expect(await historyOf(id)).toEqual(
        expect.arrayContaining([
          { id: first.id, status: "skipped", skipReason: "replaced" },
          { id: second.id, status: "held", skipReason: null },
        ]),
      );
    });

    it("is skipped by the user, and still says what held it", async () => {
      const { id } = await createAutomation(bed);
      const held = await heldRun(id);

      expect(await bed.automations.skip(held.id)).toMatchObject({
        status: "skipped",
        skipReason: "by-you",
        hold: { reason: "scripts" },
      });
      expect(await approvedRun(held.id, held.questions)).toMatchObject({
        status: "skipped",
      });
    });

    it("says why a launch broke, and starts when tried again", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      const tasks = bed.module.get(TaskService);
      vi.spyOn(tasks, "create").mockRejectedValueOnce(new Error("disk full"));

      const held = await runAutomation(bed, id);

      expect(held).toMatchObject({
        status: "held",
        hold: { reason: "error", problem: "disk full" },
      });
      expect(await approvedRun(held.id, [])).toMatchObject({
        status: "working",
      });
    });
  });

  describe("the secret answers", () => {
    it("are left out once the flow no longer asks them, and hold back no change", async () => {
      const id = await withToken();
      bed.putFlow(
        "report",
        REPORT.replace("  token: { type: text, secret: true }\n", ""),
      );
      await runAutomation(bed, id);
      expect((await automationOf(id)).pause?.reason).toBe("input-missing");

      expect(await renamed(id)).toMatchObject({
        errors: null,
        automation: { pause: null, secretInputs: [] },
      });
    });

    it("are not dropped by a change made while they cannot be read", async () => {
      const id = await withToken();
      const read = vi
        .spyOn(bed.module.get(FlowSecretService), "keptInputs")
        .mockResolvedValueOnce({ state: "unreadable" });

      expect(await renamed(id)).toMatchObject({
        automation: null,
        errors: { secrets: "not-kept" },
      });
      read.mockRestore();
      expect(await automationOf(id)).toMatchObject({
        name: "Client report",
        secretInputs: [{ name: "token", kept: true }],
      });
    });
  });

  describe("a pause", () => {
    it("says which input the flow now asks, and ends once it is filled", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      bed.putFlow(
        "report",
        REPORT.replace(
          "inputs:\n",
          "inputs:\n  week: { type: text, required: true, label: Week }\n",
        ),
      );

      expect(await runAutomation(bed, id)).toMatchObject({
        status: "skipped",
        skipReason: "paused",
      });
      expect(await automationOf(id)).toMatchObject({
        nextRunAt: null,
        pause: {
          reason: "input-missing",
          inputs: [{ name: "week", label: "Week", kind: "missing" }],
        },
      });

      const { automation } = await bed.automations.update({
        id,
        name: "Client report",
        flow: { level: "project", name: "report" },
        repoId: bed.repoId,
        launchText: null,
        inputs: { client: "acme", week: "51" },
        agent: null,
        starts: { kind: "schedule", cron: "0 8 * * *" },
      });
      expect(automation).toMatchObject({ pause: null });
    });

    it("comes when the project leaves, and ends when it is back", async () => {
      const { id } = await createAutomation(bed);

      await disconnectBedRepo(bed);
      await vi.waitFor(async () => {
        expect((await automationOf(id)).pause?.reason).toBe("repo-missing");
      });

      await bed.addRepo({ root: "/code/platform" });
      await vi.waitFor(async () => {
        expect((await automationOf(id)).pause).toBeNull();
      });
    });

    it("says the flow is gone, or what is broken in it", async () => {
      const { id } = await createAutomation(bed);
      bed.putFlow("report", "steps: nothing\n");
      await runAutomation(bed, id);
      expect((await automationOf(id)).pause).toMatchObject({
        reason: "flow-broken",
        problem: expect.stringMatching(/./u),
      });

      bed.flowDisk.put("/code/platform/.verdikt/flows", []);
      await runAutomation(bed, id);
      expect((await automationOf(id)).pause).toMatchObject({
        reason: "flow-missing",
      });
    });
  });

  describe("the launch text", () => {
    beforeEach(() => {
      bed.skillDisk.put("/code/platform/.claude/skills", [
        { folder: "digest", text: "---\nname: digest\n---\nSum it up." },
      ]);
      bed.putFlow("digest", DIGEST);
    });

    it("asks for the launch text of a flow unless an event fills it", async () => {
      const fills = { inputs: {}, launchText: "title" };
      const digest = { ...DIGEST_FORM, orgId: null, repoId: bed.repoId };

      await expect(
        bed.automations.create({
          ...digest,
          launchText: null,
          starts: { ...TOOL_START, fills: { ...fills, launchText: null } },
        }),
      ).resolves.toMatchObject({ errors: { launchText: "missing" } });
      await expect(
        bed.automations.create({
          ...digest,
          launchText: null,
          starts: { ...TOOL_START, fills },
        }),
      ).resolves.toMatchObject({ errors: null });
    });

    it("is kept, tidied, and given to the flow after its name", async () => {
      const { id, launchText } = await createAutomation(bed, {
        ...DIGEST_FORM,
        launchText: `  ${TEXT}\n`,
      });
      expect(launchText).toBe(TEXT);
      const create = vi.spyOn(bed.module.get(TaskService), "create");

      expect(await runAutomation(bed, id)).toMatchObject({ status: "working" });

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ prompt: `/digest ${TEXT}`, inputs: null }),
        expect.anything(),
      );
      expect(JSON.stringify(bed.logger)).not.toContain(TEXT);
    });

    it("is refused when it is blank or longer than New task takes", async () => {
      const refusal = async (launchText: string | null) =>
        (
          await bed.automations.create({
            orgId: null,
            ...DIGEST_FORM,
            repoId: bed.repoId,
            launchText,
          })
        ).errors?.launchText;
      const room = PROMPT_MAX_LENGTH - "/digest ".length;

      expect(await refusal(null)).toBe("missing");
      expect(await refusal("  ")).toBe("missing");
      expect(await refusal("a".repeat(room + 1))).toBe("too-long");
      expect(await refusal("a".repeat(room))).toBeUndefined();

      const { id } = await createAutomation(bed, {
        ...DIGEST_FORM,
        launchText: TEXT,
      });
      expect((await retold(id, null)).errors?.launchText).toBe("missing");
      expect((await automationOf(id)).launchText).toBe(TEXT);
    });

    it("pauses the automation when the flow starts to take one, until it is filled in", async () => {
      bed.putFlow("digest", "steps:\n  - ask: Fine?\n");
      const { id } = await createAutomation(bed, DIGEST_FORM);
      bed.putFlow("digest", DIGEST);

      expect(await runAutomation(bed, id)).toMatchObject({
        status: "skipped",
        skipReason: "paused",
      });
      expect((await automationOf(id)).pause).toEqual({
        reason: "launch-text-missing",
        inputs: [],
        problem: null,
      });

      expect((await retold(id, TEXT)).automation).toMatchObject({
        pause: null,
        launchText: TEXT,
      });
    });

    it("is ignored by a flow that no longer takes one, and dropped by the next change", async () => {
      const { id } = await createAutomation(bed, {
        ...DIGEST_FORM,
        launchText: TEXT,
      });
      bed.putFlow("digest", "steps:\n  - ask: Fine?\n");
      const create = vi.spyOn(bed.module.get(TaskService), "create");

      await runAutomation(bed, id);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ prompt: "/digest" }),
        expect.anything(),
      );
      expect((await retold(id, TEXT)).automation).toMatchObject({
        launchText: null,
      });
    });
  });

  describe("the result of a run", () => {
    it("is written when the run ends, and corrected when a failed one is taken up", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      const run = await runAutomation(bed, id);
      const taskId = run.task?.id ?? "";

      await endFetch(bed, { taskId, status: "failed" });
      await vi.waitFor(async () => {
        expect(await bed.automations.getOccurrence(run.id)).toMatchObject({
          status: "failed",
          failedStep: { number: 1, name: "fetch" },
          endedAt: expect.any(Date),
        });
      });

      const [failed] = await bed.flows.taskRuns([taskId]);
      void bed.flows.rerunStep({
        runId: failed?.runId ?? "",
        seq: failed?.currentSeq ?? 0,
      });
      await vi.waitFor(async () => {
        expect(await bed.automations.getOccurrence(run.id)).toMatchObject({
          status: "working",
          endedAt: null,
        });
      });
    });
  });

  describe("removing", () => {
    it("keeps the runs and their tasks, and starts nothing more", async () => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      const run = await runAutomation(bed, id);

      await bed.automations.remove(id);

      expect(await bed.automations.get(id)).toBeNull();
      expect(await bed.automations.list(null)).toEqual([]);
      expect(await historyOf(id)).toHaveLength(1);
      expect(await bed.module.get(TaskService).liveIds()).toEqual([
        run.task?.id,
      ]);
      await expect(bed.automations.runNow(id)).rejects.toMatchObject({
        code: "AUTOMATION.NOT_FOUND",
      });
    });
  });

  describe("the history", () => {
    it("is read page by page, and a run that comes in between shifts nothing", async () => {
      const { id } = await createAutomation(bed);
      for (let run = 0; run < 5; run += 1) {
        await runAutomation(bed, id);
        bed.clock.advance(60_000);
      }
      const first = await bed.automations.listOccurrences({
        automationId: id,
        after: null,
        limit: 2,
      });
      await runAutomation(bed, id);
      const second = await bed.automations.listOccurrences({
        automationId: id,
        after: first.next,
        limit: 3,
      });

      expect(first.total).toBe(5);
      expect(second).toMatchObject({ total: 6, next: null });
      const read = [...first.occurrences, ...second.occurrences];
      expect(new Set(read.map((one) => one.id)).size).toBe(5);
      expect(read.map(({ namedAt }) => namedAt)).toEqual(
        read
          .map(({ namedAt }) => namedAt)
          .toSorted((a, b) => b.getTime() - a.getTime()),
      );
    });

    it("tells a page that listens which automation changed", async () => {
      const { id } = await createAutomation(bed);
      const left = new AbortController();
      const changes = bed.automations.watch({ signal: left.signal });
      const next = changes.next();

      await bed.automations.turn({ id, enabled: false });

      expect(await next).toEqual({
        done: false,
        value: { automationId: id, archivedTaskIds: [] },
      });
      left.abort();
      expect(await changes.next()).toMatchObject({ done: true });
    });
  });
});
