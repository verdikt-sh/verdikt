import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FRICTION_LOG_PORT } from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { InMemoryFrictionLogAdapter } from "@repo/core/modules/friction/adapters/friction-log/in-memory-friction-log.adapter";
import type { SentFrictions } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import { CoreFrictionModule } from "@repo/core/modules/friction/friction.module";
import { FrictionService } from "@repo/core/modules/friction/friction.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  FrictionReportedEvent,
  type ReportedFriction,
} from "@repo/core/modules/session/domain/session/friction-reported.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { deleteTask } from "@repo/core/test-utils/archive-testing";
import { envFileOf } from "@repo/core/test-utils/env-file-testing";
import {
  bootFrictionUploads,
  frictionOf,
  type FrictionUploadBed,
  writeFrictionScript,
} from "@repo/core/test-utils/friction-upload-testing";
import {
  heldSending,
  ruleSending,
  backWithRulesUnread,
  chooseSending,
} from "@repo/core/test-utils/sending-testing";
import {
  bootTaskCreation,
  createTaskInRepo,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { FRICTION_SENTENCE_LONGEST } from "@repo/server-contract/frictions.contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = "0190a3c2-7b1e-7c00-9000-000000000001";
const ORG_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";
const OWNER = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const REPORTED_AT = new Date("2026-12-05T09:12:03.120Z");
const REMOTE = "github.com/northwind/platform";
const UNREACHABLE = { ok: false, failure: "unreachable" } as const;
const REFUSED = { ok: false, failure: "refused", reason: "invalid" } as const;

const REPORTED: ReportedFriction = {
  taskId: TASK_ID,
  sessionId: SESSION_ID,
  sentence: "pnpm test:one ignores the file filter",
  reportedAt: REPORTED_AT,
  model: "opus",
  agent: "claude",
  agentVersion: "2.4.1",
};

describe("FrictionService", () => {
  let bed: TaskCreationBed;
  let log: InMemoryFrictionLogAdapter;
  let frictions: FrictionService;

  beforeEach(async () => {
    bed = await bootTaskCreation({ imports: [CoreFrictionModule] });
    log = bed.module.get<symbol, InMemoryFrictionLogAdapter>(FRICTION_LOG_PORT);
    frictions = bed.module.get(FrictionService);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function created(orgId: string | null = null): Promise<void> {
    return createTaskInRepo(bed, {
      taskId: TASK_ID,
      root: "/code/platform",
      originUrl: "git@github.com:northwind/platform.git",
      orgId,
    });
  }

  function organisation(): Promise<void> {
    return bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
  }

  it("keeps the friction of a solo task with no organisation, an id of its time, and the task's repository", async () => {
    await created();
    const local = await bed.module
      .get(PreferenceService)
      .localIdentity(new Date());

    await frictions.handle(new FrictionReportedEvent(REPORTED));

    expect(log.frictions()).toEqual([
      {
        ...REPORTED,
        id: expect.stringMatching(/^01a24579-8b30-7/u),
        orgId: null,
        owner: local.owner,
        repo: { name: "platform", remote: REMOTE },
      },
    ]);
  });

  it("keeps the friction of an organisation task with its organisation and owner", async () => {
    await organisation();
    await created(ORG_ID);

    await frictions.handle(new FrictionReportedEvent(REPORTED));

    expect(log.frictions()).toEqual([
      expect.objectContaining({
        orgId: ORG_ID,
        owner: OWNER,
        repo: { name: "platform", remote: REMOTE },
      }),
    ]);
  });

  it("keeps the friction of a picked up task with its organisation and the member who reported it", async () => {
    await organisation();
    const repo = await bed.addRepo({
      root: "/code/other",
      originUrl: "git@github.com:northwind/platform.git",
    });
    await bed.module.get(TaskService).pickUp({
      taskId: TASK_ID,
      repoId: repo.id,
      orgId: ORG_ID,
      memberId: "0190a3c2-7b1e-7c00-8000-0000000000cc",
      memberName: "Grace",
      title: "Their plan",
      taskFolder: null,
      memberTaskState: "on",
      lockedCopies: () => Promise.resolve(null),
    });

    await frictions.handle(new FrictionReportedEvent(REPORTED));

    expect(log.frictions()).toEqual([
      expect.objectContaining({
        orgId: ORG_ID,
        owner: OWNER,
        repo: { name: "other", remote: REMOTE },
      }),
    ]);
  });

  async function keptOf(sentence: string): Promise<string | undefined> {
    await frictions.handle(
      new FrictionReportedEvent({ ...REPORTED, sentence }),
    );
    return log.frictions()[0]?.sentence;
  }

  describe("a secret in the sentence", () => {
    const KEY = "nw-key-042";

    beforeEach(async () => {
      await created();
      envFileOf(bed.module).put("/code/platform", { NORTHWIND_KEY: KEY });
      await bed.module
        .get(FlowSecretService, { strict: false })
        .environmentForTool({
          tool: "clients/find",
          repoRoot: "/code/platform",
          names: ["NORTHWIND_KEY"],
        });
    });

    it("is masked in the file, so a restart does not show it", async () => {
      expect(await keptOf(`clients/find refuses ${KEY} with no reason`)).toBe(
        "clients/find refuses •••• NORTHWIND_KEY with no reason",
      );
    });

    it("leaves a sentence the server still takes once masked", async () => {
      const kept = await keptOf(`${KEY} `.repeat(90).trim());

      expect(kept).not.toContain(KEY);
      expect(kept).toHaveLength(FRICTION_SENTENCE_LONGEST);
    });
  });

  it("keeps nothing for a task it does not know, and logs it", async () => {
    await frictions.handle(new FrictionReportedEvent(REPORTED));

    expect(log.frictions()).toEqual([]);
    expect(bed.logger.messages("warn")).toContain(
      "the friction of an unknown task was not kept",
    );
  });

  it("logs a friction it could not keep, and goes on", async () => {
    await created();
    vi.spyOn(log, "append").mockRejectedValueOnce(new Error("disk full"));

    await frictions.handle(new FrictionReportedEvent(REPORTED));

    expect(bed.logger.messages("error")).toContain(
      "a friction could not be kept",
    );
  });

  it("logs a friction the full log could not keep", async () => {
    await created();
    vi.spyOn(log, "append").mockResolvedValueOnce("full");

    await frictions.handle(new FrictionReportedEvent(REPORTED));

    expect(bed.logger.messages("warn")).toContain(
      "the friction log is full, so a friction was not kept",
    );
  });

  it("hears the friction through the event bus", async () => {
    await created();

    bed.events.publish(new FrictionReportedEvent(REPORTED));

    await vi.waitFor(() => {
      expect(log.frictions()).toHaveLength(1);
    });
  });
});

describe("FrictionService sending frictions to the organisation's server", () => {
  let directory: string;
  let bed: FrictionUploadBed;
  let open: FrictionUploadBed[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-friction-upload-"));
    await writeFrictionScript(directory);
    bed = await bootFrictionUploads({ directory, restartOf: null });
    open = [bed];
  });

  afterEach(async () => {
    await Promise.all(open.map(({ tasks }) => tasks.module.close()));
    await rm(directory, { recursive: true, force: true });
  });

  it("sends the friction of an organisation task once, as the member signed in", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.tasks.module.get(PreferenceService).attachOrganisation(member);
    await createTaskInRepo(bed.tasks, {
      taskId: TASK_ID,
      root: "/code/platform",
      originUrl: "git@github.com:northwind/platform.git",
      orgId: member.orgId,
    });

    await bed.frictions.handle(new FrictionReportedEvent(REPORTED));
    await bed.settle();

    expect(bed.api.batches).toEqual([
      [
        {
          id: expect.stringMatching(/^01a24579-8b30-7/u),
          reportedAt: "2026-12-05T09:12:03.120Z",
          sentence: REPORTED.sentence,
          taskId: TASK_ID,
          sessionId: SESSION_ID,
          repo: { name: "platform", remote: REMOTE },
          model: "opus",
          claudeCodeVersion: "2.4.1",
          agent: "claude",
          agentVersion: "2.4.1",
        },
      ],
    ]);
    expect(await bed.rows()).toMatchObject([
      { ...member, offset: (await bed.log.readFrom(0, 100)).end },
    ]);
  });

  it("never sends the friction of a solo task", async () => {
    await bed.connect();
    await createTaskInRepo(bed.tasks, {
      taskId: TASK_ID,
      root: "/code/platform",
      originUrl: "git@github.com:northwind/platform.git",
    });

    await bed.frictions.handle(new FrictionReportedEvent(REPORTED));
    await bed.settle();

    expect(bed.log.frictions()).toHaveLength(1);
    expect(bed.api.batches).toEqual([]);
  });

  it("keeps the frictions of another organisation or another member on this device", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.keep({ ...member, orgId: ORG_ID }, 1);
    await bed.keep({ ...member, owner: OWNER }, 1);
    await bed.keep(member, 1);

    await bed.settle();

    expect(bed.sent()).toEqual(["friction 3"]);
  });

  it("sends nothing without a member signed in", async () => {
    await bed.keep({ orgId: ORG_ID, owner: OWNER }, 1);

    await bed.settle();

    expect(bed.api.batches).toEqual([]);
    expect(await bed.rows()).toEqual([]);
  });

  it("sends nothing to a server that does not offer frictions", async () => {
    await bed.script({ features: [] });
    await bed.connect();
    await bed.keep(await bed.member(), 1);

    await bed.settle();

    expect(bed.api.batches).toEqual([]);
  });

  it("sends what waited once the server is back", async () => {
    await bed.connect();
    bed.api.answers.set(0, UNREACHABLE);
    await bed.keep(await bed.member(), 2);
    await bed.settle();
    expect(await bed.link()).toBe("unreachable");

    await bed.check();
    await bed.changed();

    expect(bed.sent()).toEqual([
      "friction 1",
      "friction 2",
      "friction 1",
      "friction 2",
    ]);
    expect(bed.api.batches).toHaveLength(2);
  });

  it.each([
    {
      held: "turned off",
      ruled: { rules: { frictions: "never" } },
      waiting: null,
    },
    {
      held: "full",
      ruled: { full: ["frictions"] },
      waiting: { count: 2, bytes: null },
    },
  ] as const)(
    "sends nothing while frictions are $held, and all of them once they are taken again",
    async ({ ruled, waiting }) => {
      await bed.connect();
      const member = await bed.member();
      const { module } = bed.tasks;
      const { orgId } = member;
      await ruleSending(module, { orgId, ...ruled });
      await bed.keep(member, 2);

      await bed.settle();
      expect(bed.api.batches).toEqual([]);
      await expect(
        heldSending(module, { orgId, kind: "frictions" }),
      ).resolves.toEqual(waiting);

      await ruleSending(module, { orgId });
      await expect.poll(() => bed.sent()).toEqual(["friction 1", "friction 2"]);
    },
  );

  it("sends the log from its start once when frictions are turned on again, for the server to ignore what it has", async () => {
    await bed.connect();
    const member = await bed.member();
    const { module } = bed.tasks;
    const { orgId } = member;
    await ruleSending(module, { orgId });
    await bed.keep(member, 1);
    await bed.settle();
    expect(bed.sent()).toEqual(["friction 1"]);

    await ruleSending(module, { orgId, rules: { frictions: "never" } });
    await bed.settle();
    await ruleSending(module, { orgId });
    await expect.poll(() => bed.sent()).toEqual(["friction 1", "friction 1"]);

    await bed.changed();
    await bed.settle();
    expect(bed.sent()).toEqual(["friction 1", "friction 1"]);
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "required", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      await bed.connect();
      const member = await bed.member();
      const read = await backWithRulesUnread({
        module: bed.tasks.module,
        orgId: member.orgId,
        kind: "frictions",
        features: ["frictions"],
        was: "required",
        rule,
        script: (changes) => bed.script(changes),
        meanwhile: () => bed.keep(member, 1),
      });
      await bed.settle();
      expect(bed.sent()).toEqual([]);

      await read();
      await bed.settle();
      expect(bed.sent()).toEqual(leaves ? ["friction 1"] : []);
    },
  );

  it.each(["here", "deleted since"])(
    "keeps on the device the frictions of a task taken back to Personal before they left, the task %s",
    async (state) => {
      await bed.connect();
      const member = await bed.member();
      const { module } = bed.tasks;
      const { orgId } = member;
      await module.get(PreferenceService).attachOrganisation(member);
      await createTaskInRepo(bed.tasks, {
        taskId: TASK_ID,
        root: "/code/platform",
        originUrl: "git@github.com:northwind/platform.git",
        orgId,
      });
      await ruleSending(module, { orgId, rules: { frictions: "choice" } });
      await chooseSending(module, { orgId, send: { frictions: false } });
      await bed.frictions.handle(new FrictionReportedEvent(REPORTED));

      await module.get(TaskService).returnToPersonal({
        orgId,
        taskIds: [TASK_ID],
        to: await module.get(PreferenceService).localIdentity(new Date()),
      });
      if (state === "deleted since") {
        await deleteTask(module, { taskId: TASK_ID, at: new Date() });
      }
      await chooseSending(module, { orgId, send: { frictions: true } });
      await bed.settle();

      expect(bed.sent()).toEqual([]);
    },
  );

  it("stops between two batches once frictions are turned off", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.keep(member, 150);
    const { module } = bed.tasks;
    const put = bed.api.frictions.report.bind(bed.api.frictions);
    vi.spyOn(bed.api.frictions, "report").mockImplementationOnce(
      async (session, batch) => {
        const answer = await put(session, batch);
        await ruleSending(module, {
          orgId: member.orgId,
          rules: { frictions: "never" },
        });
        return answer;
      },
    );

    await bed.settle();

    expect(bed.sent()).toHaveLength(100);
  });

  it("sends 250 frictions in batches of 100, 100 and 50", async () => {
    await bed.connect();
    await bed.keep(await bed.member(), 250);

    await bed.settle();

    expect(bed.api.batches.map((batch) => batch.length)).toEqual([
      100, 100, 50,
    ]);
  });

  it("keeps the first batch sent when the second fails, and goes on from there without sending it twice", async () => {
    await bed.connect();
    bed.api.answers.set(1, UNREACHABLE);
    await bed.keep(await bed.member(), 150);
    await bed.settle();

    await bed.check();
    await bed.settle();

    expect(bed.api.batches.map((batch) => batch.length)).toEqual([100, 50, 50]);
    expect(new Set(bed.sent()).size).toBe(150);
  });

  it("stops a round when another member signs in between two batches, and never sends a friction under their session", async () => {
    await bed.connect();
    const member = await bed.member();
    const connected = (await bed.server.connections())[0]?.orgId ?? null;
    await bed.keep(member, 150);
    const read = bed.log.readFrom.bind(bed.log);
    let reads = 0;
    vi.spyOn(bed.log, "readFrom").mockImplementation(async (offset, limit) => {
      reads += 1;
      if (reads === 2) {
        await bed.server.disconnect(connected ?? "");
        await bed.server.connect({
          server: "https://verdikt.northwind.dev",
          email: "sam@northwind.dev",
          password: "battery-staple",
        });
      }
      return read(offset, limit);
    });

    await bed.settle();
    await bed.settle();

    expect(bed.api.batches.map((batch) => batch.length)).toEqual([100]);

    await bed.server.disconnect(connected ?? "");
    await bed.connect("alex@northwind.dev");

    expect(new Set(bed.sent()).size).toBe(150);
  });

  it("sends nothing twice after the app restarts", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.keep(member, 2);
    await bed.settle();
    await bed.tasks.module.close();
    open = [];
    const restarted = await bootFrictionUploads({ directory, restartOf: bed });
    open.push(restarted);
    await restarted.keep(member, 1);

    await restarted.connect();
    await restarted.changed();

    expect(restarted.sent()).toEqual([
      "friction 1",
      "friction 2",
      "friction 3",
    ]);
  });

  it("keeps a batch the server refuses where it was, logs it, and sends it again in the next round, losing none", async () => {
    await bed.connect();
    bed.api.answers.set(0, REFUSED);
    await bed.keep(await bed.member(), 150);

    await bed.settle();
    expect(await bed.rows()).toEqual([]);
    await bed.settle();

    expect(bed.api.batches.map((batch) => batch.length)).toEqual([
      100, 100, 50,
    ]);
    expect(new Set(bed.sent()).size).toBe(150);
    expect(bed.tasks.logger.messages("warn")).toContain(
      "the server refused a batch of frictions, which waits for the next round",
    );
    expect(await bed.link()).toBe("reachable");
  });

  it("sends a repository with an empty remote as one with no remote, and steps over only the friction the server would refuse, logging it", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.log.append({
      ...frictionOf(1, member),
      repo: { name: "platform", remote: "" },
    });
    await bed.log.append({
      ...frictionOf(2, member),
      repo: { name: "", remote: null },
    });
    await bed.log.append({ ...frictionOf(3, member), model: "m".repeat(201) });
    await bed.log.append(frictionOf(4, member));

    await bed.settle();

    expect(bed.sent()).toEqual(["friction 1", "friction 2", "friction 4"]);
    expect(bed.api.batches[0]?.[0]?.repo).toEqual({
      name: "platform",
      remote: null,
    });
    expect(bed.tasks.logger.messages("warn")).toContain(
      "a friction the server would refuse was skipped",
    );
    expect(await bed.rows()).toMatchObject([
      { offset: (await bed.log.readFrom(0, 100)).end },
    ]);
  });

  it("steps over an unreadable line, and logs it", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.keep(member, 1);
    bed.log.appendRaw("not json\n");
    await bed.keep(member, 1);

    await bed.settle();

    expect(bed.sent()).toEqual(["friction 1", "friction 2"]);
    expect(bed.tasks.logger.messages("warn")).toContain(
      "an unreadable line of the friction log was skipped",
    );
  });

  it("stops before a line a newer Verdikt wrote, sends the frictions before it, and logs it once", async () => {
    await bed.connect();
    const member = await bed.member();
    await bed.keep(member, 1);
    bed.log.appendRaw('{"v":99,"value":{}}\n');
    await bed.keep(member, 1);

    await bed.settle();
    await bed.settle();

    expect(bed.sent()).toEqual(["friction 1"]);
    expect(
      bed.tasks.logger
        .messages("warn")
        .filter(
          (message) =>
            message ===
            "a line a newer Verdikt wrote waits in the friction log for it",
        ),
    ).toHaveLength(1);
  });

  it("logs a round that failed for another reason than the server, and keeps the frictions", async () => {
    await bed.connect();
    await bed.keep(await bed.member(), 1);
    vi.spyOn(bed.server, "callFrictions").mockRejectedValueOnce(
      new Error("the batch could not be built"),
    );

    await bed.settle();

    expect(bed.tasks.logger.messages("error")).toContain(
      "a round of friction uploads failed",
    );
    expect(await bed.rows()).toEqual([]);
  });

  it("sends nothing once the app is shutting down", async () => {
    await bed.connect();
    await bed.keep(await bed.member(), 1);
    await bed.frictions.beforeApplicationShutdown();

    await bed.settle();

    expect(bed.api.batches).toEqual([]);
  });

  describe("at shutdown", () => {
    let blocked: PromiseWithResolvers<SentFrictions>;
    let stopped: boolean;

    async function blockARound(): Promise<void> {
      await bed.connect();
      await bed.keep(await bed.member(), 1);
      blocked = Promise.withResolvers<SentFrictions>();
      const put = vi
        .spyOn(bed.server, "callFrictions")
        .mockReturnValueOnce(blocked.promise);
      void bed.settle();
      await vi.waitFor(() => {
        expect(put).toHaveBeenCalled();
      });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      stopped = false;
    }

    async function shutDown(): Promise<void> {
      await bed.frictions.beforeApplicationShutdown();
      stopped = true;
    }

    afterEach(() => {
      blocked.resolve({ stored: 0 });
      vi.useRealTimers();
    });

    it("waits for the round under way to end", async () => {
      await blockARound();
      const shutdown = shutDown();

      await vi.advanceTimersByTimeAsync(4999);
      expect(stopped).toBe(false);
      blocked.resolve({ stored: 1 });
      await shutdown;

      expect(stopped).toBe(true);
      expect(await bed.rows()).toHaveLength(1);
    });

    it("stops waiting after 5 seconds when the round does not end", async () => {
      await blockARound();
      const shutdown = shutDown();

      await vi.advanceTimersByTimeAsync(4999);
      expect(stopped).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await shutdown;

      expect(stopped).toBe(true);
      expect(await bed.rows()).toEqual([]);
    });
  });
});
