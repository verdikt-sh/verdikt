import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { LoadHourRow } from "@repo/server-contract/load.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  AccountsFixtures,
  type Joined,
  join,
  PASSWORD,
  signedInToken,
} from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import { numbered, taskSave } from "./sync-fixtures";

const ALEX = "alex.martin@example.com";

async function startServer(): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  await app.get(StartupService).run();
  return { app, baseUrl: await app.getUrl() };
}

function hourRow(overrides: Partial<LoadHourRow> = {}): LoadHourRow {
  return {
    hour: "2026-12-07T11:00:00.000Z",
    subject: "task",
    subjectKey: "0195f0c4-5b7a-7000-8000-0000000000a1",
    part: "script",
    repoName: "shop",
    repoRemote: "github.com/acme/shop",
    taskId: "0195f0c4-5b7a-7000-8000-0000000000a1",
    cpuMedian: 12.5,
    cpuPeak: 80,
    memoryMedian: 6_000_000_000,
    memoryPeak: 7_000_000_000,
    minutes: 60,
    versions: ["0.5.0"],
    commits: ["abc123 feat/cart"],
    skills: ["review"],
    flows: ["ship"],
    machine: {
      chip: "Apple M3",
      cores: 8,
      memoryBytes: 17_179_869_184,
      os: "darwin",
      osVersion: "24.1.0",
    },
    ...overrides,
  };
}

describe("the hourly load a member's devices send to the server, one way", () => {
  let container: StartedPostgreSqlContainer;
  let fixtures: AccountsFixtures;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let alex: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(serverClient(baseUrl));
    owner = serverClient(baseUrl, sessionToken);
    alex = await join({ baseUrl, owner, email: ALEX });
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  function stored(): Promise<{ member_id: string; device_id: string }[]> {
    return fixtures.query(
      "select member_id, device_id, part, memory_peak, versions_json from member_load_hour order by device_id, part",
    );
  }

  it("announces that it takes the load", async () => {
    await expect(
      serverClient(baseUrl).compatibility.get(),
    ).resolves.toMatchObject({ features: expect.arrayContaining(["load"]) });
  });

  it("refuses the hours of someone signed out", async () => {
    await expect(
      serverClient(baseUrl).load.putHours({ rows: [hourRow()] }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });

  it("stores the hours under the member and the device that sent them, and ignores a resend", async () => {
    const device = (await alex.client.account.me()).deviceId;

    await expect(
      alex.client.load.putHours({
        rows: [hourRow(), hourRow({ part: "all" })],
      }),
    ).resolves.toEqual({ stored: 2 });
    await expect(
      alex.client.load.putHours({ rows: [hourRow()] }),
    ).resolves.toEqual({ stored: 0 });

    await expect(stored()).resolves.toEqual([
      {
        member_id: alex.memberId,
        device_id: device,
        part: "all",
        memory_peak: "7000000000",
        versions_json: '{"v":1,"value":["0.5.0"]}',
      },
      expect.objectContaining({ device_id: device, part: "script" }),
    ]);
  });

  it("keeps the same hour from a second device of the member apart", async () => {
    const second = serverClient(
      baseUrl,
      await signedInToken({ baseUrl, email: ALEX, password: PASSWORD }),
    );

    await expect(second.load.putHours({ rows: [hourRow()] })).resolves.toEqual({
      stored: 1,
    });

    const devices = new Set((await stored()).map((row) => row.device_id));
    expect(devices.size).toBe(2);
  });

  it("stores the hour of a subject and a part a newer app knows and this server does not", async () => {
    await expect(
      alex.client.load.putHours({
        rows: [
          hourRow({
            subject: "robot",
            subjectKey: "r-1",
            part: "arm",
            taskId: null,
          }),
        ],
      }),
    ).resolves.toEqual({ stored: 1 });

    await expect(
      fixtures.query(
        "select subject, part from member_load_hour where subject = 'robot'",
      ),
    ).resolves.toEqual([{ subject: "robot", part: "arm" }]);
  });

  it("refuses the answer of someone signed out about sharing", async () => {
    await expect(
      serverClient(baseUrl).load.share({ shares: true }),
    ).rejects.toMatchObject({ code: "AUTH.UNAUTHORIZED", status: 401 });
  });

  it("tells an owner who shares, and the load of the tasks of the organization only", async () => {
    const taskId = randomUUIDv7();
    const hour = new Date();
    hour.setUTCMinutes(0, 0, 0);
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(taskId, { title: "Fix the login", repoName: "shop" }),
      ]),
    });
    const ownerId = (await owner.account.me()).member.id;
    const task = { hour: hour.toISOString(), part: "all" };
    await owner.load.share({ shares: false });
    await expect(alex.client.load.share({ shares: true })).resolves.toEqual({});
    await alex.client.load.putHours({
      rows: [
        hourRow({ ...task, subjectKey: taskId, taskId }),
        hourRow({ ...task, subjectKey: "personal", taskId: "personal" }),
        hourRow({ ...task, subject: "repo", subjectKey: "r", taskId: null }),
      ],
    });

    const load = await owner.insights.load({ period: "7d" });

    expect(load.sharing).toEqual(
      expect.arrayContaining([
        {
          memberId: ownerId,
          name: expect.any(String),
          state: "does-not-share",
          lastHour: null,
        },
        {
          memberId: alex.memberId,
          name: expect.any(String),
          state: "shares",
          lastHour: hour.toISOString(),
        },
      ]),
    );
    const figures = { cpuMedian: 12.5, cpuPeak: 80, memoryPeak: 7_000_000_000 };
    expect({ ...load, sharing: null }).toEqual({
      sharing: null,
      tasks: [{ taskId, title: "Fix the login", repo: "shop", ...figures }],
      repos: [{ repo: "shop", ...figures }],
      byVersion: [{ version: "0.5.0", hours: 1, ...figures }],
      byCommit: [
        {
          commit: "abc123 feat/cart",
          hours: 1,
          ...figures,
          lastSeenAt: hour.toISOString(),
        },
      ],
    });
  });

  it("shows a member their own load, even when they ask for another's", async () => {
    const { members } = await owner.members.list();
    const other = members.find(({ id }) => id !== alex.memberId);

    const own = await alex.client.insights.load({ period: "30d" });

    expect(own.sharing.map(({ memberId }) => memberId)).toEqual([
      alex.memberId,
    ]);
    await expect(
      alex.client.insights.load({ period: "30d", member: other?.id }),
    ).resolves.toEqual(own);
  });
});
