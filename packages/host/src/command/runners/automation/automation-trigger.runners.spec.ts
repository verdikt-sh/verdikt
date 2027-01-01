import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  ToolService,
  type TriggerAnswer,
} from "@repo/core/modules/tool/tool.service";
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import {
  fakeToolDiskOf,
  PERSONAL_TOOLS,
} from "@repo/core/test-utils/tool-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const SOURCE = "# Finds the tickets.\n# trigger: true\nprint('{}')\n";
const TOOL_START = {
  kind: "tool" as const,
  tool: { level: "personal" as const, name: "ready-tickets" },
  values: {},
  whose: { kind: "everyone" as const },
  fills: { inputs: {}, launchText: null },
  everyMinutes: 5,
};

function finds(count: number, prefix = "new"): TriggerAnswer {
  return {
    kind: "read",
    me: "u1",
    events: Array.from({ length: count }, (_, index) => ({
      id: `${prefix}-${String(index)}`,
      title: `Ticket ${String(index)}`,
      at: null,
      by: null,
      fields: {},
    })),
  };
}

describe("the commands of an automation a tool starts", () => {
  let bed: CommandBed;
  let automations: AutomationService;
  const reads = vi.fn<() => Promise<TriggerAnswer>>();

  beforeEach(async () => {
    reads.mockReset().mockResolvedValue(finds(0));
    bed = await bootCommands();
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "report", text: "steps:\n  - id: review\n    ask: Send it?\n" },
    ]);
    fakeToolDiskOf(bed.app).put(`${PERSONAL_TOOLS}/ready-tickets.py`, SOURCE);
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Work" });
    automations = bed.app.get(AutomationService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  function answerLooks(): void {
    vi.spyOn(
      bed.app.get(ToolService, { strict: false }),
      "readTrigger",
    ).mockImplementation(reads);
  }

  async function follows(
    level: "personal" | "project" = "personal",
  ): Promise<string> {
    await automations.recovered();
    const connected = await bed.app
      .get(RepoService, { strict: false })
      .connected();
    const repo = connected.find(({ root }) => root === COMMAND_ROOT);
    const { automation } = await automations.create({
      orgId: null,
      agent: null,
      name: "Fix tickets",
      flow: { level: "project", name: "report" },
      repoId: repo?.id ?? "",
      launchText: null,
      inputs: {},
      starts: { ...TOOL_START, tool: { ...TOOL_START.tool, level } },
    });
    const id = automation?.id ?? "";
    await vi.waitFor(async () => {
      expect((await automations.get(id))?.reading?.lookedAt).not.toBeNull();
    });
    return id;
  }

  async function looksAt(id: string, answer: TriggerAnswer): Promise<void> {
    reads.mockResolvedValueOnce(answer);
    await automations.lookNow(id);
  }

  async function shown(): Promise<string> {
    return (await bed.run(["automation", "show", "Fix tickets"])).out;
  }

  it("prints the tool nobody trusted, trusts it once the person said so, and looks again", async () => {
    await follows();
    await expect(shown()).resolves.toMatch(
      /^stopped +nobody trusted the tool "ready-tickets" yet: verdikt automation approve 'Fix tickets'$/mu,
    );
    await expect(
      bed.run(["automation", "resume", "Fix tickets"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt automation approve 'Fix tickets'"),
    });

    const asked = await bed.run(["automation", "approve", "Fix tickets"], {
      actor: AGENT,
    });
    expect(asked.exit).toBe(3);
    const [question] = bed.questions.open();
    await expect(
      bed.run(["question", "show", question?.id ?? ""]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("Finds the tickets."),
    });

    answerLooks();
    const approved = await bed.run(["automation", "approve", "Fix tickets"]);
    expect(approved).toMatchObject({
      exit: 0,
      err: expect.stringContaining("Finds the tickets."),
      out: expect.stringContaining('Trusted the tool "ready-tickets"'),
    });
    await vi.waitFor(async () => {
      await expect(shown()).resolves.toMatch(/^state +on$/mu);
    });
  });

  it("trusts the tool of the repo and never shows the personal one of its name in its place", async () => {
    await follows("project");
    await expect(
      bed.run(["automation", "approve", "Fix tickets"]),
    ).resolves.toMatchObject({ exit: 1 });

    fakeToolDiskOf(bed.app).put(
      `${COMMAND_ROOT}/.verdikt/tools/ready-tickets.py`,
      SOURCE.replace("the tickets", "what the repo shares"),
    );
    await bed.run(["automation", "resume", "Fix tickets"]);
    await vi.waitFor(async () => {
      await expect(shown()).resolves.toContain("nobody trusted the tool");
    });
    await expect(
      bed.run(["automation", "approve", "Fix tickets"]),
    ).resolves.toMatchObject({
      exit: 0,
      err: expect.stringContaining("Finds what the repo shares."),
      out: expect.stringContaining('Trusted the tool "ready-tickets"'),
    });
  });

  it("does not hand a project tool over to the one of its name in another repo", async () => {
    answerLooks();
    await bed.addRepo("/code/website");
    fakeFlowDiskOf(bed.app).put("/code/website/.verdikt/flows", [
      { name: "report", text: "steps:\n  - id: review\n    ask: Send it?\n" },
    ]);
    await follows("project");
    const move = ["automation", "change", "Fix tickets", "--repo", "website"];

    await expect(bed.run(move)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(
        'the tool ready-tickets of the repo "platform", which cannot start it in "website"',
      ),
    });
    await expect(
      bed.run([...move, "--cron", "0 9 * * 1"]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("looks when asked, and says what it came to", async () => {
    answerLooks();
    await follows();
    reads.mockResolvedValueOnce({ kind: "broken", failure: "No JSON" });
    await expect(
      bed.run(["automation", "look", "Fix tickets"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Looked for "Fix tickets": it failed, since .+, the tool "ready-tickets" does not work: No JSON$/u,
      ),
    });
    await expect(shown()).resolves.toMatch(/^failing +since .+: No JSON$/mu);

    reads.mockResolvedValueOnce({ kind: "key-refused", failure: "401" });
    await expect(
      bed.run(["automation", "look", "Fix tickets"]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("it stopped, the key of the tool"),
    });
    await expect(
      bed.run(["automation", "look", "Fix tickets"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(bed.run(["automation", "list"])).resolves.toMatchObject({
      out: expect.stringMatching(/Fix tickets +stopped/u),
    });

    await expect(
      bed.run(["automation", "resume", "Fix tickets"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining('Resumed "Fix tickets"'),
    });
  });

  it("asks what to start of too many events at once, and queues them", async () => {
    answerLooks();
    const id = await follows();
    await looksAt(id, finds(21));
    await expect(shown()).resolves.toContain(
      'the tool "ready-tickets" found 21 new events at once and none was started.',
    );
    await expect(
      bed.run(["automation", "resume", "Fix tickets"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("--start all, or --start none"),
    });

    await expect(
      bed.run(["automation", "resume", "Fix tickets", "--start", "all"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("21 queued: they start one at a time"),
    });
  });

  it("names the event of each run, and sets aside the oldest that waits", async () => {
    answerLooks();
    const id = await follows();
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "report", text: "steps: 4\n" },
    ]);
    const now = (await automations.get(id))?.reading?.lookedAt?.getTime() ?? 0;
    await looksAt(id, {
      kind: "read",
      me: "u1",
      events: [2, 1].map((hours) => ({
        id: `new-${String(hours)}`,
        title: `Ticket of ${String(hours)} hours ago`,
        at: new Date(now - hours * 60 * 60_000),
        by: null,
        fields: {},
      })),
    });
    await vi.waitFor(async () => {
      await expect(shown()).resolves.toMatch(/^state +paused$/mu);
    });
    await expect(shown()).resolves.toMatch(/^queued +2$/mu);

    await expect(
      bed.run(["automation", "skip", "Fix tickets"]),
    ).resolves.toMatchObject({ exit: 0 });
    const { out } = await bed.run(["automation", "runs", "Fix tickets"]);
    expect(out).toMatch(/event +Ticket of 2 hours ago +skipped by you/u);
    expect(out).toMatch(
      /event +Ticket of 1 hours ago +queued, it waits its turn/u,
    );
  });
});
