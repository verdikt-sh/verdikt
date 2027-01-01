import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { LoadSharerService } from "@repo/core/modules/load/services/load-sharer/load-sharer.service";
import { UnsentLoadService } from "@repo/core/modules/load/services/unsent-load/unsent-load.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import {
  bootLoadUploads,
  type LoadUploadBed,
  UPLOAD_REPO,
  UPLOAD_TASK,
  writeLoadUploadScript,
} from "@repo/core/test-utils/load-upload-testing";
import {
  heldSending,
  ruleSending,
  backWithRulesUnread,
} from "@repo/core/test-utils/sending-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-12-07T14:20:00.000Z");
const HOUR_MS = 3_600_000;

const FIGURES = {
  minutes: 60,
  cpu_median: 10,
  cpu_peak: 40,
  memory_median: 100,
  memory_peak: 200,
};

function hourAt(iso: string) {
  return new Date(iso);
}

describe.runIf(testDatabaseKind() === "sqlite")("LoadUploadService", () => {
  let directory: string;
  let bed: LoadUploadBed;

  async function hours(
    rows: {
      hour: string;
      subject?: string;
      subjectId?: string;
      part?: string;
    }[],
  ): Promise<void> {
    await bed.db
      .insertInto("load_hour")
      .values(
        rows.map(({ hour, subject, subjectId, part }) => ({
          hour: hourAt(hour),
          subject: subject ?? "app",
          subject_id: subjectId ?? "",
          part: part ?? "all",
          ...FIGURES,
        })),
      )
      .execute();
  }

  async function manyHoursOf(hour: string, count: number): Promise<void> {
    await hours(
      Array.from({ length: count }, (_, index) => ({
        hour,
        subject: "task",
        subjectId: `task-${String(index).padStart(4, "0")}`,
        part: "script",
      })),
    );
  }

  function sent(): string[][] {
    return bed.api.load.batches.map((batch) =>
      batch.map((row) => `${row.hour} ${row.subject} ${row.part}`),
    );
  }

  function afterEachCall(happens: () => Promise<void>): void {
    const { load } = bed.api;
    const put = load.putHours.bind(load);
    vi.spyOn(load, "putHours").mockImplementation(async (session, rows) => {
      const answer = await put(session, rows);
      await happens();
      return answer;
    });
  }

  async function sentThrough(): Promise<Date[]> {
    const rows = await bed.db
      .selectFrom("load_upload")
      .select("sent_through")
      .execute();
    return rows.map((row) => row.sent_through);
  }

  async function sharing(since = "2026-12-07T10:30:00.000Z"): Promise<void> {
    await bed.connect();
    await bed.share(since);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-load-upload-"));
    await writeLoadUploadScript(directory);
    vi.useFakeTimers({ toFake: ["setInterval"] });
    bed = await bootLoadUploads(directory);
    bed.clock.set(NOW);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  describe("sending nothing", () => {
    beforeEach(async () => {
      await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    });

    it("while the app is used alone", async () => {
      await bed.settle();

      expect(bed.api.load.batches).toEqual([]);
    });

    it("while the member has not said yes to sharing", async () => {
      await bed.connect();

      await bed.settle();

      expect(bed.api.load.batches).toEqual([]);
    });

    it("while the server has no room for the load", async () => {
      await sharing();
      vi.spyOn(bed.storage, "takes").mockResolvedValue(false);

      await bed.settle();

      expect(bed.api.load.batches).toEqual([]);
    });

    it("to a server that does not offer the load", async () => {
      await writeLoadUploadScript(directory, { features: [] });
      await sharing();

      await bed.settle();

      expect(bed.api.load.batches).toEqual([]);
    });

    it("to a server out of reach", async () => {
      await bed.connect();
      await writeLoadUploadScript(directory, { answers: "unreachable" });
      await bed.check();
      await bed.share("2026-12-07T10:30:00.000Z");

      await bed.settle();

      expect(bed.api.load.batches).toEqual([]);
    });
  });

  it("sends the finished hours after the yes, and neither an earlier hour nor the current one", async () => {
    await hours([
      { hour: "2026-12-07T10:00:00.000Z" },
      { hour: "2026-12-07T11:00:00.000Z" },
      {
        hour: "2026-12-07T12:00:00.000Z",
        subject: "repo",
        subjectId: UPLOAD_REPO,
      },
      { hour: "2026-12-07T13:00:00.000Z" },
      { hour: "2026-12-07T14:00:00.000Z" },
    ]);
    await sharing();

    await bed.settle();

    expect(sent()).toEqual([
      [
        "2026-12-07T11:00:00.000Z app all",
        "2026-12-07T12:00:00.000Z repo all",
        "2026-12-07T13:00:00.000Z app all",
      ],
    ]);
    expect(bed.api.load.batches[0]?.[1]).toMatchObject({
      repoName: "shop",
      repoRemote: "github.com/acme/shop",
      machine: { chip: "Fake M1" },
    });
    expect(await sentThrough()).toEqual([hourAt("2026-12-07T13:00:00.000Z")]);
  });

  it("names a task's repo through the repo of the same name, with the version in effect and what changed that hour", async () => {
    await hours([
      {
        hour: "2026-12-07T12:00:00.000Z",
        subject: "task",
        subjectId: UPLOAD_TASK,
        part: "script",
      },
    ]);
    await bed.db
      .insertInto("load_annotation")
      .values(
        [
          ["01", "2026-12-07T08:00:00.000Z", null, "version", "0.4.0"],
          ["02", "2026-12-07T09:00:00.000Z", null, "version", "0.5.0"],
          ["03", "2026-12-07T09:10:00.000Z", UPLOAD_TASK, "commit", "aaa111"],
          ["04", "2026-12-07T12:10:00.000Z", UPLOAD_TASK, "commit", "bbb222"],
          ["05", "2026-12-07T13:10:00.000Z", UPLOAD_TASK, "commit", "ccc333"],
        ].map(([id, at, taskId, kind, value]) => ({
          id: id ?? "",
          at: new Date(at ?? ""),
          task_id: taskId ?? null,
          kind: kind ?? "",
          value: value ?? "",
        })),
      )
      .execute();
    await sharing();

    await bed.settle();

    expect(bed.api.load.batches[0]?.[0]).toMatchObject({
      taskId: UPLOAD_TASK,
      repoName: "shop",
      versions: ["0.5.0"],
      commits: ["aaa111", "bbb222"],
    });
  });

  it("tells the oldest hour an organisation still waits for, and none once nothing is sent", async () => {
    const unsent = bed.module.get(UnsentLoadService);
    expect(await unsent.oldestHour()).toBeNull();
    await sharing("2026-12-07T10:30:00.000Z");
    vi.spyOn(bed.storage, "takes").mockResolvedValue(false);
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await bed.settle();
    expect(await unsent.oldestHour()).toEqual(
      new Date("2026-12-07T10:30:00.000Z"),
    );

    vi.mocked(bed.storage.takes).mockRestore();
    await bed.settle();
    expect(await unsent.oldestHour()).toEqual(
      new Date("2026-12-07T12:00:00.000Z"),
    );

    vi.spyOn(bed.server, "membership").mockResolvedValue(null);
    expect(await unsent.oldestHour()).toEqual(
      new Date("2026-12-07T12:00:00.000Z"),
    );

    await bed.shareNoMore();
    expect(await unsent.oldestHour()).toBeNull();
  });

  it("takes what it cannot tell for hours an organisation still waits for", async () => {
    const unsent = bed.module.get(UnsentLoadService);
    await sharing("2026-12-07T10:30:00.000Z");
    vi.spyOn(bed.storage, "sendAnswer").mockResolvedValue({
      sends: false,
      rule: "choice",
      decidedBy: "unreadable",
      isFull: false,
    });
    expect(await unsent.oldestHour()).toEqual(
      new Date("2026-12-07T10:30:00.000Z"),
    );

    vi.spyOn(bed.storage, "sendingSince").mockResolvedValue(null);
    expect(await unsent.oldestHour()).toEqual(new Date(0));
  });

  it("sends only what came since the last stored batch", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();
    await bed.settle();
    bed.clock.set(new Date(NOW.getTime() + HOUR_MS));
    await hours([{ hour: "2026-12-07T14:00:00.000Z" }]);

    await bed.settle();

    expect(sent()).toEqual([
      ["2026-12-07T12:00:00.000Z app all"],
      ["2026-12-07T14:00:00.000Z app all"],
    ]);
  });

  it("sends nothing of the hours between a no and a new yes", async () => {
    await hours([{ hour: "2026-12-07T11:00:00.000Z" }]);
    await sharing();
    await bed.settle();
    await bed.shareNoMore();
    bed.clock.set(new Date(NOW.getTime() + HOUR_MS));
    await hours([
      { hour: "2026-12-07T12:00:00.000Z" },
      { hour: "2026-12-07T13:00:00.000Z" },
      { hour: "2026-12-07T14:00:00.000Z" },
    ]);
    await bed.settle();

    await bed.share("2026-12-07T12:30:00.000Z");
    await bed.settle();

    expect(sent()).toEqual([
      ["2026-12-07T11:00:00.000Z app all"],
      ["2026-12-07T13:00:00.000Z app all", "2026-12-07T14:00:00.000Z app all"],
    ]);
  });

  it("keeps its place when a batch is not stored, and sends it again the next time", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();
    const { api } = bed;
    api.load.failing = { ok: false, failure: "unreachable" };
    await bed.settle();
    api.load.failing = null;
    await bed.check();

    await bed.settle();

    expect(sent()).toEqual([
      ["2026-12-07T12:00:00.000Z app all"],
      ["2026-12-07T12:00:00.000Z app all"],
    ]);
    expect(await sentThrough()).toEqual([hourAt("2026-12-07T12:00:00.000Z")]);
  });

  it("sends at most 500 rows a call, and splits an hour of more than 500 rows across calls", async () => {
    await manyHoursOf("2026-12-07T11:00:00.000Z", 300);
    await manyHoursOf("2026-12-07T12:00:00.000Z", 300);
    await manyHoursOf("2026-12-07T13:00:00.000Z", 501);
    await sharing();

    await bed.settle();

    expect(bed.api.load.batches.map((batch) => batch.length)).toEqual([
      300, 300, 500, 1,
    ]);
    expect(await sentThrough()).toEqual([hourAt("2026-12-07T13:00:00.000Z")]);
  });

  it("skips a group it cannot read and sends the readable ones of the same hour", async () => {
    const hour = "2026-12-07T12:00:00.000Z";
    await hours([
      { hour, subject: "robot", subjectId: "r-1", part: "arm" },
      { hour },
    ]);
    await sharing();

    await bed.settle();

    expect(sent()).toEqual([["2026-12-07T12:00:00.000Z app all"]]);
    expect(await sentThrough()).toEqual([hourAt(hour)]);
  });

  it("moves past hours holding only groups it cannot read, and does not read them again", async () => {
    await hours([
      { hour: "2026-12-07T11:00:00.000Z", subject: "robot", part: "arm" },
      { hour: "2026-12-07T12:00:00.000Z", subject: "robot", part: "arm" },
    ]);
    await sharing();
    await bed.settle();
    expect(await sentThrough()).toEqual([hourAt("2026-12-07T12:00:00.000Z")]);
    bed.clock.set(new Date(NOW.getTime() + HOUR_MS));
    await hours([{ hour: "2026-12-07T14:00:00.000Z" }]);

    await bed.settle();

    expect(sent()).toEqual([["2026-12-07T14:00:00.000Z app all"]]);
    expect(await sentThrough()).toEqual([hourAt("2026-12-07T14:00:00.000Z")]);
  });

  it("keeps the calls of an hour already stored when a later call of the same hour is not, and sends only the rest again", async () => {
    await manyHoursOf("2026-12-07T13:00:00.000Z", 501);
    await sharing();
    const { api } = bed;
    api.load.failing = { ok: false, failure: "unreachable" };
    api.load.storedBeforeFailing = 1;
    await bed.settle();
    api.load.failing = null;
    await bed.check();

    await bed.settle();

    expect(bed.api.load.batches.map((batch) => batch.length)).toEqual([
      500, 1, 1,
    ]);
    expect(bed.api.load.batches[2]?.[0]?.taskId).toBe(
      bed.api.load.batches[1]?.[0]?.taskId,
    );
    expect(await sentThrough()).toEqual([hourAt("2026-12-07T13:00:00.000Z")]);
  });

  it("gives a repo's hour the commit of a task whose row goes in the next call of the same hour", async () => {
    const hour = "2026-12-07T12:00:00.000Z";
    await hours([
      { hour, subject: "repo", subjectId: UPLOAD_REPO },
      ...Array.from({ length: 499 }, (_, index) => ({
        hour,
        subject: "task",
        subjectId: `0000-${String(index).padStart(4, "0")}`,
      })),
      { hour, subject: "task", subjectId: UPLOAD_TASK },
    ]);
    await bed.db
      .insertInto("load_annotation")
      .values({
        id: "01",
        at: new Date("2026-12-07T12:10:00.000Z"),
        task_id: UPLOAD_TASK,
        kind: "commit",
        value: "bbb222 feat/cart",
      })
      .execute();
    await sharing();

    await bed.settle();

    expect(bed.api.load.batches.map((batch) => batch.length)).toEqual([500, 1]);
    expect(bed.api.load.batches[0]?.[0]).toMatchObject({
      subject: "repo",
      commits: ["bbb222"],
    });
  });

  it.each([
    ["the next hour", [300, 300]],
    ["the next call of the same hour", [501]],
  ])(
    "sends no more once the member says no while a call is under way, not even %s",
    async (_, counts) => {
      for (const [index, count] of counts.entries()) {
        await manyHoursOf(`2026-12-07T1${String(index + 1)}:00:00.000Z`, count);
      }
      await sharing();
      afterEachCall(() => bed.shareNoMore());

      await bed.settle();

      expect(bed.api.load.batches).toHaveLength(1);
    },
  );

  it("sends no more under the session of another member who signs in while a call is under way", async () => {
    await manyHoursOf("2026-12-07T11:00:00.000Z", 300);
    await manyHoursOf("2026-12-07T12:00:00.000Z", 300);
    await sharing();
    const membership = await bed.membership();
    afterEachCall(() => {
      vi.spyOn(bed.server, "membership").mockResolvedValue(
        membership === null
          ? null
          : { ...membership, memberId: "0190a3c2-7b1e-7c00-8000-00000000f002" },
      );
      return Promise.resolve();
    });

    await bed.settle();

    expect(bed.api.load.batches).toHaveLength(1);
  });

  it("waits for the call under way when the app quits, keeps its place, and sends no more", async () => {
    await manyHoursOf("2026-12-07T11:00:00.000Z", 300);
    await manyHoursOf("2026-12-07T12:00:00.000Z", 300);
    await sharing();
    const called = Promise.withResolvers<null>();
    const answered = Promise.withResolvers<null>();
    afterEachCall(async () => {
      called.resolve(null);
      await answered.promise;
    });
    const sending = bed.settle();
    await called.promise;

    const quitting = bed.uploads.beforeApplicationShutdown();
    answered.resolve(null);
    await quitting;

    expect(await sentThrough()).toEqual([hourAt("2026-12-07T11:00:00.000Z")]);
    await sending;
    await bed.settle();
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(bed.api.load.batches).toHaveLength(1);
  });

  it("sends to each organisation the member shares with, though another cannot be reached", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();
    const sharer = await bed.module
      .get(LoadSharerService)
      .sharerWith(bed.orgId());
    if (sharer === null) throw new Error("nobody shares");
    vi.spyOn(bed.module.get(LoadSharerService), "sharers").mockResolvedValue([
      { ...sharer, organisationId: "0190a3c2-7b1e-7c00-8000-00000000f001" },
      sharer,
    ]);
    const { sharerWith } = LoadSharerService.prototype;
    vi.spyOn(
      bed.module.get(LoadSharerService),
      "sharerWith",
    ).mockImplementation((orgId) =>
      orgId === bed.orgId()
        ? sharerWith.call(bed.module.get(LoadSharerService), orgId)
        : Promise.reject(new Error("it cannot be read")),
    );

    await bed.settle();

    expect(sent()).toEqual([["2026-12-07T12:00:00.000Z app all"]]);
  });

  it("logs a round the server cut", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();
    bed.api.load.failing = { ok: false, failure: "unreachable" };

    await bed.settle();

    expect(bed.logger.messages("warn")).toContain(
      "the load could not be sent to the server",
    );
  });

  it.each([
    { usage: "never", skills: [], flows: [] },
    { usage: "required", skills: ["review"], flows: ["ship"] },
  ] as const)(
    "names the skills and flows only to an organization the usage is sent to ($usage)",
    async ({ usage, skills, flows }) => {
      const hour = "2026-12-07T12:00:00.000Z";
      await hours([{ hour, subject: "task", subjectId: UPLOAD_TASK }]);
      await bed.db
        .insertInto("load_annotation")
        .values(
          [
            { id: "1", kind: "skill", value: "shared:review" },
            { id: "2", kind: "flow", value: "shared:ship" },
          ].map((note) => ({
            ...note,
            at: hourAt(hour),
            task_id: UPLOAD_TASK,
          })),
        )
        .execute();
      await sharing();
      await ruleSending(bed.module, {
        orgId: bed.orgId(),
        rules: { usage },
      });

      await bed.settle();

      expect(bed.api.load.batches.flat()).toMatchObject([{ skills, flows }]);
    },
  );

  it("sends on its own every hour", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();

    await vi.advanceTimersByTimeAsync(HOUR_MS);

    await expect.poll(sent).toEqual([["2026-12-07T12:00:00.000Z app all"]]);
  });

  it("sends once the link to the server changes", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(bed.orgId(), true));

    await expect.poll(sent).toEqual([["2026-12-07T12:00:00.000Z app all"]]);
  });

  it("holds the hours while the server has no room for them, says how many, and sends them later", async () => {
    await sharing();
    await bed.settle();
    const orgId = bed.orgId();
    await ruleSending(bed.module, { orgId, full: ["load"] });
    await hours([
      { hour: "2026-12-07T12:00:00.000Z" },
      { hour: "2026-12-07T13:00:00.000Z" },
    ]);

    await bed.settle();
    expect(bed.api.load.batches).toEqual([]);
    await expect(
      heldSending(bed.module, { orgId, kind: "load" }),
    ).resolves.toEqual({ count: 2, bytes: null });

    await ruleSending(bed.module, { orgId });
    await bed.settle();
    expect(bed.api.load.batches.flat()).toHaveLength(2);
  });

  it.each([
    { rule: "never", leaves: false },
    { rule: "choice", leaves: true },
  ] as const)(
    "holds what was done out of reach until the rules are read again, then follows them ($rule)",
    async ({ rule, leaves }) => {
      await bed.connect();
      const read = await backWithRulesUnread({
        module: bed.module,
        orgId: bed.orgId(),
        kind: "load",
        features: ["load"],
        was: "choice",
        rule,
        script: (changes) => writeLoadUploadScript(directory, changes),
        beforeLeaving: () => bed.share("2026-12-07T10:30:00.000Z"),
        meanwhile: () => hours([{ hour: "2026-12-07T12:00:00.000Z" }]),
      });
      await bed.settle();
      expect(sent()).toEqual([]);

      await read();
      await bed.settle();
      expect(sent()).toEqual(
        leaves ? [["2026-12-07T12:00:00.000Z app all"]] : [],
      );
    },
  );
});
