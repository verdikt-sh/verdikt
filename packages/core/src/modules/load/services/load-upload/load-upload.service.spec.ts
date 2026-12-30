import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import {
  BED_ORGANISATION,
  bootLoadUploads,
  type LoadUploadBed,
  UPLOAD_REPO,
  UPLOAD_TASK,
  writeLoadUploadScript,
} from "@repo/core/test-utils/load-upload-testing";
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

  async function hoursOfTasks(
    hour: string,
    tasks: { count: number; orgId: string },
  ): Promise<void> {
    const taskIds = Array.from(
      { length: tasks.count },
      (_, index) =>
        `${tasks.orgId === BED_ORGANISATION ? "task" : tasks.orgId}-${String(index).padStart(4, "0")}`,
    );
    bed.addTasks(
      taskIds.map((taskId) => ({
        taskId,
        repoName: "shop",
        orgId: tasks.orgId,
      })),
    );
    await hours(
      taskIds.map((taskId) => ({
        hour,
        subject: "task",
        subjectId: taskId,
        part: "script",
      })),
    );
  }

  function manyHoursOf(hour: string, count: number): Promise<void> {
    return hoursOfTasks(hour, { count, orgId: BED_ORGANISATION });
  }

  async function annotate(
    notes: [at: string, taskId: string | null, kind: string, value: string][],
  ): Promise<void> {
    await bed.db
      .insertInto("load_annotation")
      .values(
        notes.map(([at, taskId, kind, value], index) => ({
          id: String(index).padStart(2, "0"),
          at: new Date(at),
          task_id: taskId,
          kind,
          value,
        })),
      )
      .execute();
  }

  function rowsSent(): string[] {
    return bed.api.load.batches.flatMap((batch) =>
      batch.map(
        (row) =>
          `${row.hour} ${row.subject} ${row.subjectKey} ${row.part} ${row.commits.join(",")}`,
      ),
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

    it.each([
      [
        "organisation",
        { organisationId: "0190a3c2-7b1e-7c00-8000-00000000f001" },
      ],
      ["member", { memberId: "0190a3c2-7b1e-7c00-8000-00000000f002" }],
    ])("while the yes names another %s", async (_, other) => {
      await bed.connect();
      const membership = await bed.membership();
      if (membership === null) {
        throw new Error("the bed is not a member");
      }
      await bed.preferences.set("loadSharing", {
        ...membership,
        ...other,
        since: "2026-12-07T10:30:00.000Z",
      });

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
      await sharing();
      await writeLoadUploadScript(directory, { answers: "unreachable" });
      await bed.check();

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
        subject: "task",
        subjectId: UPLOAD_TASK,
      },
      { hour: "2026-12-07T13:00:00.000Z" },
      { hour: "2026-12-07T14:00:00.000Z" },
    ]);
    await sharing();

    await bed.settle();

    expect(sent()).toEqual([
      [
        "2026-12-07T11:00:00.000Z app all",
        "2026-12-07T12:00:00.000Z task all",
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

  describe("sending an organisation only its own load", () => {
    const OTHER_ORG = "0190a3c2-7b1e-7c00-8000-00000000f0b1";
    const PERSONAL_ORG = "0190a3c2-7b1e-7c00-8000-00000000f0c1";
    const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000b2";
    const PERSONAL_TASK = "0190a3c2-7b1e-7c00-8000-0000000000c2";

    beforeEach(async () => {
      await sharing();
      await bed.preferences.attachOrganisation({
        orgId: OTHER_ORG,
        owner: "0190a3c2-7b1e-7c00-8000-00000000f0b9",
      });
      bed.addTasks([
        { taskId: OTHER_TASK, repoName: "shop", orgId: OTHER_ORG },
        { taskId: PERSONAL_TASK, repoName: "shop", orgId: PERSONAL_ORG },
      ]);
    });

    it("leaves out the tasks of another organisation and the Personal tasks of the same repo, with their annotations", async () => {
      const hour = "2026-12-07T12:00:00.000Z";
      await hours([
        { hour },
        { hour, subject: "task", subjectId: UPLOAD_TASK },
        { hour, subject: "task", subjectId: UPLOAD_TASK, part: "script" },
        { hour, subject: "task", subjectId: OTHER_TASK },
        { hour, subject: "task", subjectId: OTHER_TASK, part: "session" },
        { hour, subject: "task", subjectId: PERSONAL_TASK },
      ]);
      await annotate([
        ["2026-12-07T12:10:00.000Z", UPLOAD_TASK, "commit", "aaa111 feat/a"],
        ["2026-12-07T12:10:00.000Z", OTHER_TASK, "commit", "bbb222 feat/b"],
        ["2026-12-07T12:10:00.000Z", PERSONAL_TASK, "commit", "ccc333 mine"],
      ]);

      await bed.settle();

      expect(rowsSent()).toEqual([
        `${hour} app  all `,
        `${hour} task ${UPLOAD_TASK} all aaa111`,
        `${hour} task ${UPLOAD_TASK} script aaa111`,
      ]);
      expect(await sentThrough()).toEqual([hourAt(hour)]);
    });

    it("never sends a repo's hour, even one only its own tasks had load in, and names the repo on its task's hour", async () => {
      const hour = "2026-12-07T12:00:00.000Z";
      await hours([
        { hour, subject: "repo", subjectId: UPLOAD_REPO },
        { hour, subject: "task", subjectId: UPLOAD_TASK },
      ]);
      await annotate([
        ["2026-12-07T12:10:00.000Z", UPLOAD_TASK, "commit", "aaa111 feat/a"],
      ]);

      await bed.settle();

      expect(rowsSent()).toEqual([`${hour} task ${UPLOAD_TASK} all aaa111`]);
      expect(bed.api.load.batches[0]?.[0]).toMatchObject({
        repoName: "shop",
        repoRemote: "github.com/acme/shop",
      });
      expect(await sentThrough()).toEqual([hourAt(hour)]);
    });

    it("leaves out a task it no longer knows", async () => {
      const hour = "2026-12-07T12:00:00.000Z";
      await hours([
        { hour, subject: "task", subjectId: "gone-task" },
        { hour },
      ]);

      await bed.settle();

      expect(rowsSent()).toEqual([`${hour} app  all `]);
    });

    it("moves past batches holding only the load of others, without a call, and sends its own after them", async () => {
      await hoursOfTasks("2026-12-07T11:00:00.000Z", {
        count: 300,
        orgId: OTHER_ORG,
      });
      await hoursOfTasks("2026-12-07T12:00:00.000Z", {
        count: 501,
        orgId: PERSONAL_ORG,
      });
      await hours([{ hour: "2026-12-07T13:00:00.000Z" }]);

      await bed.settle();

      expect(sent()).toEqual([["2026-12-07T13:00:00.000Z app all"]]);
      expect(await sentThrough()).toEqual([hourAt("2026-12-07T13:00:00.000Z")]);
    });

    it("sends its own rows of an hour of more than 500 rows mixed with others, in calls of at most 500, and resumes after the last one stored", async () => {
      const hour = "2026-12-07T13:00:00.000Z";
      await hoursOfTasks(hour, { count: 300, orgId: OTHER_ORG });
      await manyHoursOf(hour, 501);
      const { api } = bed;
      api.load.failing = { ok: false, failure: "unreachable" };
      api.load.storedBeforeFailing = 1;
      await bed.settle();
      api.load.failing = null;
      await bed.check();

      await bed.settle();

      expect(api.load.batches.map((batch) => batch.length)).toEqual([
        500, 1, 1,
      ]);
      expect(
        api.load.batches
          .flat()
          .every(({ taskId }) => taskId?.startsWith("task-")),
      ).toBe(true);
      expect(api.load.batches[2]?.[0]?.taskId).toBe(
        api.load.batches[1]?.[0]?.taskId,
      );
      expect(await sentThrough()).toEqual([hourAt(hour)]);
    });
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
    await bed.preferences.set("loadSharing", null);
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
      afterEachCall(() => bed.preferences.set("loadSharing", null));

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

  it("logs a round the server cut", async () => {
    await hours([{ hour: "2026-12-07T12:00:00.000Z" }]);
    await sharing();
    bed.api.load.failing = { ok: false, failure: "unreachable" };

    await bed.settle();

    expect(bed.logger.messages("warn")).toContain(
      "the load could not be sent to the server",
    );
  });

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
});
