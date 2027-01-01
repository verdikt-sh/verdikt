import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestingModule } from "@nestjs/testing";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import type { InMemorySkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/in-memory-skill-use-file.adapter";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import { SkillUseRecordedEvent } from "@repo/core/modules/skill-use/domain/skill-use/skill-use-recorded.event";
import type {
  SkillUse,
  FlowStepStart,
} from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { SkillUseUploadService } from "@repo/core/modules/skill-use/services/skill-use-upload/skill-use-upload.service";
import { SyncOrganisationAttachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation-attached.event";
import {
  heldSending,
  ruleSending,
  backWithRulesUnread,
} from "@repo/core/test-utils/sending-testing";
import {
  type AttachedSync,
  bootSkillUseUploads,
  type KnownTasks,
  type SkillUseServer,
  type SkillUseScript,
  type SkillUseUploadBed,
  writeSkillUseScript,
} from "@repo/core/test-utils/skill-use-upload-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-0000000000f1";

const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-0000000000f2";

const TASK = "0193f5a0-7c1e-7a00-8000-0000000000d1";

const OTHER_TASK = "0193f5a0-7c1e-7a00-8000-0000000000d2";

const GONE_TASK = "0193f5a0-7c1e-7a00-8000-0000000000d3";

const PERSONAL_TASK = "0193f5a0-7c1e-7a00-8000-0000000000d4";

const LOCAL_ORG = "0193f5a0-7c1e-7a00-8000-0000000000f3";

describe("SkillUseUploadService", () => {
  let directory: string;
  let bed: SkillUseUploadBed;
  let module: TestingModule;
  let api: SkillUseServer;
  let file: InMemorySkillUseFileAdapter;
  let tasks: KnownTasks;
  let sync: AttachedSync;
  let server: ServerService;
  let uploads: SkillUseUploadService;
  let orgId: string;
  let count: number;

  function script(changes: SkillUseScript = {}): Promise<void> {
    return writeSkillUseScript(directory, changes);
  }

  function record(changes: Partial<SkillUse> = {}): SkillUse {
    count += 1;
    const use: SkillUse = {
      id: `0193f5a0-7c1e-7a00-8000-${count.toString().padStart(12, "0")}`,
      at: new Date(Date.UTC(2026, 11, 6, 9, 0, count)),
      member: "alex",
      org: orgId,
      skill: "review-pr",
      level: "organisation",
      caller: "person",
      flow: null,
      flowLevel: null,
      flowRun: null,
      flowStep: null,
      flowSteps: null,
      repo: "verdikt",
      task: TASK,
      session: "session-1",
      conversation: null,
      model: "opus",
      effort: null,
      ...changes,
    };
    file.write(`${new SkillUseLineDomainService().lineOf(use)}\n`);
    return use;
  }

  function recordStart(changes: Partial<FlowStepStart> = {}): FlowStepStart {
    count += 1;
    const start: FlowStepStart = {
      id: `0193f5a0-7c1e-7a00-8000-${count.toString().padStart(12, "0")}`,
      at: new Date(Date.UTC(2026, 11, 6, 9, 0, count)),
      member: "alex",
      org: orgId,
      flow: "ship",
      flowLevel: "organisation",
      run: "0193f5a0-7c1e-7a00-8000-0000000000e1",
      task: TASK,
      step: 1,
      steps: 2,
      repo: "verdikt",
      ...changes,
    };
    file.write(
      `${new SkillUseLineDomainService().flowStepStartLineOf(start)}\n`,
    );
    return start;
  }

  function startsSent(): string[] {
    return api.startBatches.flat().map((start) => start.id);
  }

  function startsTaken(): string[] {
    return api.startBatches
      .filter((batch) => !batch.some(({ id }) => api.refusedIds.has(id)))
      .flat()
      .map(({ id }) => id);
  }

  function outageIs(outage: "failing" | "sessionEnded", on: boolean): void {
    api[outage] = on;
  }

  function usesTaken(): Set<string> {
    return new Set(
      api.batches
        .filter((batch) => !batch.some(({ id }) => api.refusedIds.has(id)))
        .flat()
        .map(({ id }) => id),
    );
  }

  function sent(): string[] {
    return api.batches.flat().map((use) => use.id);
  }

  function recorded(): Promise<void> {
    return uploads.handle(new SkillUseRecordedEvent());
  }

  async function offset(): Promise<number | null> {
    return (await bed.repository.getById(orgId))?.offset ?? null;
  }

  async function signIn(): Promise<void> {
    ({ orgId } = await server.connect({
      server: "https://verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "correct-horse",
    }));
    await server.check(orgId);
  }

  async function connect(): Promise<void> {
    await signIn();
    sync.orgId = orgId;
    tasks.orgs.set(TASK, orgId);
    tasks.orgs.set(OTHER_TASK, OTHER_ORG);
    tasks.orgs.set(PERSONAL_TASK, LOCAL_ORG);
    await uploads.handle(new ServerCheckedEvent(orgId));
  }

  async function boot(): Promise<void> {
    bed = await bootSkillUseUploads(directory);
    ({ module, api, file, tasks, sync } = bed);
    server = module.get(ServerService);
    uploads = module.get(SkillUseUploadService);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-skill-use-upload-"));
    await script();
    count = 0;
    orgId = "";
    await boot();
  });

  afterEach(async () => {
    await module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("sends nothing while the app is solo", async () => {
    record({ org: OTHER_ORG });

    await recorded();

    expect(api.batches).toEqual([]);
  });

  it("sends, on the first attachment, the calls made before it in tasks now of the organisation", async () => {
    await script({ organisationId: ORG });
    tasks.orgs.set(TASK, ORG);
    const before = record({ org: LOCAL_ORG });

    await connect();

    expect(sent()).toEqual([before.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("holds, on the first attachment, the calls of tasks the sync engine has yet to adopt, and sends them once it attached", async () => {
    await script({ organisationId: ORG });
    tasks.orgs.set(TASK, LOCAL_ORG);
    const before = record({ org: LOCAL_ORG });
    await signIn();

    await uploads.handle(new ServerCheckedEvent(orgId));

    expect(api.batches).toEqual([]);
    expect(await offset()).toBeNull();

    tasks.orgs.set(TASK, ORG);
    sync.orgId = ORG;
    await uploads.handle(new SyncOrganisationAttachedEvent());

    expect(sent()).toEqual([before.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("sends nothing to a server that does not offer skill uses", async () => {
    await script({ features: [] });
    await connect();
    record();

    await recorded();

    expect(api.batches).toEqual([]);
    expect(await offset()).toBeNull();
  });

  it("sends the shared calls recorded while the server was out of reach once it answers again", async () => {
    await connect();
    await script({ answers: "unreachable" });
    await server.check(orgId);
    const first = record();
    const second = record({ level: "project" });

    await recorded();
    expect(api.batches).toEqual([]);

    await script();
    await server.check(orgId);
    await uploads.handle(new ServerCheckedEvent(orgId));

    expect(api.batches).toEqual([
      [
        expect.objectContaining({
          id: first.id,
          at: first.at.toISOString(),
          level: "organisation",
        }),
        expect.objectContaining({ id: second.id, level: "project" }),
      ],
    ]);
    expect(await offset()).toBe(file.text().length);
  });

  it.each([
    { held: "turned off", ruled: { rules: { usage: "never" } }, waiting: null },
    {
      held: "full",
      ruled: { full: ["usage"] },
      waiting: { count: 2, bytes: null },
    },
  ] as const)(
    "sends nothing while the usage is $held, keeps its place, and counts what waits",
    async ({ ruled, waiting }) => {
      await connect();
      const kept = record();
      await recorded();
      const before = await offset();
      await ruleSending(module, { orgId, ...ruled });
      record();
      recordStart();
      record({ org: OTHER_ORG, task: OTHER_TASK });

      await recorded();
      expect(sent()).toEqual([kept.id]);
      expect(await offset()).toBe(before);
      await expect(
        heldSending(module, { orgId, kind: "usage" }),
      ).resolves.toEqual(waiting);
    },
  );

  it("sends what waited once there is room, and nothing twice", async () => {
    await connect();
    const kept = record();
    await recorded();
    await ruleSending(module, { orgId, full: ["usage"] });
    const held = record();
    await recorded();

    await ruleSending(module, { orgId });
    await recorded();

    expect(sent()).toEqual([kept.id, held.id]);
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      await connect();
      let made = "";
      const read = await backWithRulesUnread({
        module,
        orgId,
        kind: "usage",
        features: ["skill-uses"],
        was: "required",
        rule,
        script: (changes) => writeSkillUseScript(directory, changes),
        meanwhile: () => {
          made = record().id;
          return Promise.resolve();
        },
      });
      await recorded();
      expect(sent()).toEqual([]);

      await read();
      await recorded();
      expect(sent()).toEqual(leaves ? [made] : []);
    },
  );

  it("sends the past again once the usage is turned on, a single time", async () => {
    await connect();
    const kept = record();
    await recorded();
    await ruleSending(module, { orgId, rules: { usage: "never" } });
    const held = record();
    await recorded();

    await ruleSending(module, { orgId });
    await recorded();
    expect(sent()).toEqual([kept.id, kept.id, held.id]);

    await recorded();
    await uploads.handle(new ServerCheckedEvent(orgId));
    expect(sent()).toHaveLength(3);
  });

  it("sends a long file in batches of 500, from where the last round stopped", async () => {
    await connect();
    for (let index = 0; index < 1200; index += 1) {
      record();
    }

    await recorded();
    record();
    await recorded();

    expect(api.batches.map((batch) => batch.length)).toEqual([
      500, 500, 200, 1,
    ]);
    expect(new Set(sent()).size).toBe(1201);
  });

  it("keeps the offset when the server does not take a batch, and sends it again on the next round", async () => {
    await connect();
    const first = record();
    await recorded();
    const kept = await offset();
    const use = record();
    api.failing = true;

    await recorded();
    expect(await offset()).toBe(kept);
    expect(
      bed.logger.entries.filter(({ level }) =>
        ["warn", "error"].includes(level),
      ),
    ).toEqual([]);

    api.failing = false;
    await server.check(orgId);
    await uploads.handle(new ServerCheckedEvent(orgId));

    expect(sent()).toEqual([first.id, use.id, use.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("keeps the offset on a batch the server refuses as invalid, with a warning, and sends it once the server takes it", async () => {
    await connect();
    const first = record();
    api.refusing = true;

    await recorded();
    expect(await offset()).toBeNull();
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        fields: expect.objectContaining({ uses: 1 }),
      }),
    );

    api.refusing = false;
    const next = record();
    await recorded();

    expect(api.batches.at(-1)?.map((use) => use.id)).toEqual([
      first.id,
      next.id,
    ]);
    expect(await offset()).toBe(file.text().length);
  });

  it("stops at a line a newer Verdikt wrote, with a warning, and sends the lines before it", async () => {
    await connect();
    const before = record();
    const end = file.text().length;
    const newer = new SkillUseLineDomainService().lineOf({
      ...before,
      id: "0193f5a0-7c1e-7a00-8000-999999999999",
    });
    file.write(`${newer.replace('"v":2', '"v":3')}\n`);
    record();

    await recorded();

    expect(sent()).toEqual([before.id]);
    expect(await offset()).toBe(end);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({ level: "warn" }),
    );
  });

  it("waits in front of a line a newer Verdikt wrote when it is the first of the file", async () => {
    await connect();
    record();
    const text = file.text();
    const newer = bed.file.text().replace('"v":2', '"v":3');
    vi.spyOn(file, "readFrom").mockImplementation((from) =>
      Promise.resolve(
        from === 0 ? [{ text: newer.trimEnd(), end: text.length }] : [],
      ),
    );

    await recorded();

    expect(api.batches).toEqual([]);
    expect(await offset()).toBeNull();
  });

  it("never sends a personal skill, and moves past it", async () => {
    await connect();
    record({ level: "personal" });

    await recorded();

    expect(api.batches).toEqual([]);
    expect(await offset()).toBe(file.text().length);
  });

  it("sends how many steps the flow of a call has", async () => {
    await connect();
    record({
      caller: "flow",
      flow: "ship",
      flowLevel: "organisation",
      flowRun: "run-1",
      flowStep: 0,
      flowSteps: 3,
    });

    await recorded();

    expect(api.batches.flat()).toEqual([
      expect.objectContaining({ flow: "ship", flowStep: 0, flowSteps: 3 }),
    ]);
  });

  it("empties the flow of a call made in a personal flow", async () => {
    await connect();
    record({
      caller: "flow",
      flow: "my-ship",
      flowLevel: "personal",
      flowRun: "run-1",
      flowStep: 0,
      flowSteps: 2,
    });

    await recorded();

    expect(api.batches.flat()).toEqual([
      expect.objectContaining({
        caller: "flow",
        flow: null,
        flowLevel: null,
        flowRun: null,
        flowStep: null,
        flowSteps: null,
      }),
    ]);
  });

  it("keeps back the call of a task another organisation owns, and falls back on the line's organisation when the task is gone", async () => {
    await connect();
    record({ task: OTHER_TASK });
    const gone = record({ task: GONE_TASK });
    record({ task: GONE_TASK, org: OTHER_ORG });

    await recorded();

    expect(sent()).toEqual([gone.id]);
  });

  it("keeps a use in a Personal task on the device", async () => {
    await connect();
    record({ task: PERSONAL_TASK, org: LOCAL_ORG });

    await recorded();

    expect(api.batches).toEqual([]);
    expect(await offset()).toBe(file.text().length);
  });

  it("keeps on the device what was done in a task taken back to Personal, then deleted", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    tasks.deleted.add(PERSONAL_TASK);
    record({ task: PERSONAL_TASK });
    recordStart({ task: PERSONAL_TASK });

    await recorded();

    expect(sent()).toEqual([]);
    expect(startsSent()).toEqual([]);
  });

  it("keeps on the device, with a warning, a use the server would refuse, and sends the rest", async () => {
    await connect();
    const refused = record({ effort: "x".repeat(33) });
    const kept = record();

    await recorded();

    expect(sent()).toEqual([kept.id]);
    expect(await offset()).toBe(file.text().length);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        fields: expect.objectContaining({ id: refused.id }),
      }),
    );
  });

  it("skips a line it cannot read", async () => {
    await connect();
    file.write('{"v":1,"id":"cut\n');
    const use = record();

    await recorded();

    expect(sent()).toEqual([use.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("keeps the offset and gives up the round on an error that is not the server's", async () => {
    await connect();
    record();
    api.broken = new Error("the adapter broke");

    await recorded();

    expect(api.batches).toHaveLength(1);
    expect(await offset()).toBeNull();
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "error",
        fields: expect.objectContaining({ err: api.broken }),
      }),
    );
  });

  it("sends nothing once the app is closing", async () => {
    await connect();
    record();
    uploads.beforeApplicationShutdown();

    await recorded();

    expect(api.batches).toEqual([]);
  });

  it("sends the flow step starts beside the skill uses once the server takes them", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    const start = recordStart({ step: 0 });
    const use = record();
    const last = recordStart({ step: 1 });

    await recorded();

    expect(sent()).toEqual([use.id]);
    expect(startsSent()).toEqual([start.id, last.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("leaves behind, saying how many, the flow step starts of a server that does not take them, and moves past them", async () => {
    await connect();
    recordStart();
    recordStart({ step: 0 });
    const use = record();

    await recorded();

    expect(sent()).toEqual([use.id]);
    expect(api.startBatches).toEqual([]);
    expect(await offset()).toBe(file.text().length);
    expect(bed.logger.entries).toContainEqual({
      level: "info",
      message:
        "flow step starts are left behind, the server does not take them",
      fields: expect.objectContaining({ starts: 2 }),
    });
  });

  it("keeps the offset on flow step starts the server refuses, and sends them once the server takes them", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    const start = recordStart();
    api.refusingStarts = true;

    await recorded();
    expect(await offset()).toBeNull();

    api.refusingStarts = false;
    const use = record();
    await recorded();

    expect(sent()).toEqual([use.id]);
    expect(api.startBatches.at(-1)?.map(({ id }) => id)).toEqual([start.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("sets aside, with a warning that names it, the one flow step start the server refuses, and sends the rest", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    const before = recordStart({ step: 0 });
    const refused = recordStart();
    const after = recordStart({ step: 0 });
    const use = record();
    api.refusedIds.add(refused.id);

    await recorded();

    expect(sent()).toEqual([use.id]);
    expect(startsTaken().toSorted()).toEqual([before.id, after.id]);
    expect(await offset()).toBe(file.text().length);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        fields: expect.objectContaining({ id: refused.id }),
      }),
    );
    const next = record();
    await recorded();
    expect(sent()).toEqual([use.id, next.id]);
  });

  it("holds a refused flow step start back until the server takes another one, and goes on with the skill uses", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    const refused = recordStart();
    const use = record();
    api.refusedIds.add(refused.id);

    await recorded();
    const next = record();
    await recorded();

    expect(sent()).toEqual([use.id, next.id]);
    expect(await offset()).toBeNull();

    const taken = recordStart();
    await recorded();

    expect(startsTaken()).toContain(taken.id);
    expect(await offset()).toBe(file.text().length);
  });

  it("sets aside the one skill use the server refuses, and sends the rest", async () => {
    await connect();
    const uses = Array.from({ length: 7 }, () => record());
    const refused = uses[4]?.id ?? "";
    api.refusedIds.add(refused);

    await recorded();

    const taken = api.batches
      .filter((batch) => !batch.some(({ id }) => id === refused))
      .flat()
      .map(({ id }) => id);
    expect(taken).toEqual(
      uses.map(({ id }) => id).filter((id) => id !== refused),
    );
    expect(await offset()).toBe(file.text().length);
  });

  it("stops asking a server that refuses every line of a long batch, and keeps the offset", async () => {
    await connect();
    for (let index = 0; index < 500; index += 1) {
      record();
    }
    api.refusing = true;

    await recorded();

    expect(api.batches.length).toBeLessThanOrEqual(64);
    expect(await offset()).toBeNull();
  });

  it("loses no flow step start, recorded one by one, to a server that refuses them all", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    api.refusingStarts = true;
    const uses: string[] = [];
    const starts: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      uses.push(record().id);
      starts.push(recordStart().id);
      await recorded();
    }

    expect(sent()).toEqual(uses);
    expect((await offset()) ?? 0).toBeLessThan(file.text().length);

    api.refusingStarts = false;
    api.startBatches.length = 0;
    await recorded();

    expect(new Set(startsSent())).toEqual(new Set(starts));
    expect(await offset()).toBe(file.text().length);
  });

  it("sends every skill use past flow step starts the server refuses, over more than a batch", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    api.refusingStarts = true;
    recordStart();
    recordStart();
    const uses = Array.from({ length: 1100 }, () => record().id);

    await recorded();

    expect(sent()).toEqual(uses);
    expect(await offset()).toBeNull();
  });

  it("asks once a round for lines that wait, whatever is recorded beside them", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    api.refusingStarts = true;
    for (let index = 0; index < 20; index += 1) {
      recordStart();
    }
    await recorded();
    const asked = api.startBatches.length;

    for (let index = 0; index < 5; index += 1) {
      record();
      await recorded();
    }

    expect(api.startBatches.length - asked).toBe(5);
  });

  it("sends a flow step start in the round where the skill uses before it reach the most requests", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    for (let index = 0; index < 200; index += 1) {
      record();
    }
    const start = recordStart();
    api.refusing = true;

    await recorded();

    expect(api.batches).toHaveLength(64);
    expect(startsSent()).toEqual([start.id]);
  });

  it.each([
    ["thirty at the head", (index: number) => index < 30],
    ["every other line", (index: number) => index % 2 === 0],
    [
      "twenty at the head, then one in eight",
      (index: number) => index < 20 || index % 8 === 0,
    ],
  ])(
    "passes the lines the server refuses, %s, in rounds of at most 64 requests, and loses none it takes",
    async (_name, refuses) => {
      await connect();
      const uses = Array.from({ length: 500 }, () => record());
      const refused = uses.filter((_, index) => refuses(index));
      for (const { id } of refused) {
        api.refusedIds.add(id);
      }

      for (
        let round = 0;
        round < 60 && (await offset()) !== file.text().length;
        round += 1
      ) {
        const asked = api.batches.length;
        await recorded();
        expect(api.batches.length - asked).toBeLessThanOrEqual(64);
      }

      expect(await offset()).toBe(file.text().length);
      expect(usesTaken()).toEqual(
        new Set(
          uses.filter((use) => !refused.includes(use)).map(({ id }) => id),
        ),
      );
      const named = bed.logger.entries.flatMap(({ message, fields }) =>
        message === "a skill use the server refused stays here"
          ? [String(fields?.id)]
          : [],
      );
      expect(named).toEqual(refused.map(({ id }) => id));
    },
  );

  it.each(["failing", "sessionEnded"] as const)(
    "loses nothing when the server stops answering among refused lines (%s)",
    async (outage) => {
      await connect();
      const uses = Array.from({ length: 100 }, () => record());
      const refused = uses.slice(0, 70).map(({ id }) => id);
      for (const id of refused) {
        api.refusedIds.add(id);
      }
      await recorded();
      outageIs(outage, true);
      const asked = api.batches.length;

      await recorded();

      expect(api.batches).toHaveLength(asked + 1);
      expect(await offset()).toBeNull();

      outageIs(outage, false);
      if (outage === "sessionEnded") {
        await signIn();
      }
      await server.check(orgId);
      for (let round = 0; round < 5; round += 1) {
        await uploads.handle(new ServerCheckedEvent(orgId));
      }

      expect(await offset()).toBe(file.text().length);
      expect(usesTaken()).toEqual(new Set(uses.slice(70).map(({ id }) => id)));
    },
  );

  it("keeps the flow step starts of a round whose session ends on the skill uses, and sends them once signed in again", async () => {
    await script({ features: ["skill-uses", "flow-step-starts"] });
    await connect();
    const use = record();
    const start = recordStart();
    outageIs("sessionEnded", true);

    await recorded();

    expect(await offset()).toBeNull();

    outageIs("sessionEnded", false);
    await signIn();
    await uploads.handle(new ServerCheckedEvent(orgId));

    expect(usesTaken()).toContain(use.id);
    expect(startsSent()).toEqual([start.id]);
    expect(await offset()).toBe(file.text().length);
  });

  it("asks again for every line that waits once the server runs another release", async () => {
    await connect();
    const uses = Array.from({ length: 5 }, () => record());
    api.refusing = true;
    await recorded();
    api.refusing = false;
    const first = uses[0]?.id ?? "";
    api.refusedIds.add(first);
    await script({ release: "0.2.0" });
    await server.check(orgId);

    await uploads.handle(new ServerCheckedEvent(orgId));

    expect(usesTaken()).toEqual(new Set(uses.slice(1).map(({ id }) => id)));
    expect(await offset()).toBe(file.text().length);
  });

  function whileSending(act: () => void): void {
    const take = api.skillUses.append.bind(api.skillUses);
    vi.spyOn(api.skillUses, "append").mockImplementationOnce(
      (session, uses) => {
        act();
        return take(session, uses);
      },
    );
  }

  it("sends once a call recorded while a batch is on its way", async () => {
    await connect();
    const first = record();
    const next: { sent: Promise<void>; id: string }[] = [];
    whileSending(() => {
      const { id } = record();
      next.push({ id, sent: recorded() });
    });

    await recorded();
    await Promise.all(next.map((one) => one.sent));

    expect(sent()).toEqual([first.id, ...next.map((one) => one.id)]);
    expect(await offset()).toBe(file.text().length);
  });

  it("sends no other batch when the app closes while one is on its way", async () => {
    await connect();
    for (let index = 0; index < 501; index += 1) {
      record();
    }
    whileSending(() => {
      uploads.beforeApplicationShutdown();
    });

    await recorded();

    expect(api.batches.map((batch) => batch.length)).toEqual([500]);
  });

  it("goes on after a restart from where it stopped, sending no call twice", async () => {
    await connect();
    record();
    await recorded();
    const next = record();
    const kept = file.text();
    await module.close();

    await boot();
    file.write(kept);
    sync.orgId = orgId;
    tasks.orgs.set(TASK, orgId);
    await server.check(orgId);
    await uploads.handle(new ServerCheckedEvent(orgId));

    expect(sent()).toEqual([next.id]);
    expect(await offset()).toBe(kept.length);
  });
});
