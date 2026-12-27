import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { taskSaveArgsSchema } from "@repo/server-contract/sync.contract";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import {
  SyncFixtures,
  labelNameSave,
  numbered,
  taskLabel,
  taskSave,
  type UnnumberedMutation,
} from "./sync-fixtures";

const DELETED_AT = "2026-11-02T10:00:00.000Z";

const MORE_LABELS_THAN_ONE_STATEMENT_TAKES = 9000;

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

async function push(
  client: ServerClient,
  ...mutations: UnnumberedMutation[]
): Promise<string[]> {
  const { results } = await client.sync.push({
    clientId: randomUUIDv7(),
    mutations: numbered(mutations),
  });
  return results.map(({ status, code }) => code ?? status);
}

function acme(taskId: string): UnnumberedMutation {
  return taskLabel(taskId, { set: { client: "Acme" } });
}

describe("the labels of the shared tasks", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let fixtures: AccountsFixtures;
  let sync: SyncFixtures;
  let owner: ServerClient;
  let admin: Joined;
  let alex: Joined;
  let sam: Joined;

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    let baseUrl: string;
    ({ app, baseUrl } = await startServer());
    fixtures = new AccountsFixtures(container.getConnectionUri());
    sync = new SyncFixtures(fixtures, container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(serverClient(baseUrl));
    owner = serverClient(baseUrl, sessionToken);
    admin = await join({ baseUrl, owner, email: "admin@example.com" });
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
    sam = await join({ baseUrl, owner, email: "sam@example.com" });
    await fixtures.query("update auth_user set role = 'admin' where id = $1", [
      admin.memberId,
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  async function sharedTask(
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const id = randomUUIDv7();
    await expect(push(alex.client, taskSave(id, overrides))).resolves.toEqual([
      "applied",
    ]);
    return id;
  }

  function stored(taskId: string): Promise<unknown[]> {
    return fixtures.query(
      "select key, value, set_by from member_task_label where task_id = $1 order by key",
      [taskId],
    );
  }

  it("gives the other members the task again with its labels, after each change of them", async () => {
    const task = await sharedTask();
    const before = await sync.reached();

    await expect(
      push(
        alex.client,
        taskLabel(task, { set: { client: "Acme", urgent: null } }),
        taskLabel(task, { set: { client: "Nova" }, remove: ["urgent"] }),
      ),
    ).resolves.toEqual(["applied", "applied"]);

    const pulled = await sam.client.sync.pull({ after: before });
    expect(pulled.cursor).toBe(before + 2);
    expect(pulled.changes).toMatchObject([
      {
        seq: before + 2,
        table: "task",
        row: {
          id: task,
          owner: alex.memberId,
          labels: [
            {
              key: "client",
              value: "Nova",
              originKind: "hand",
              originName: null,
              setBy: alex.memberId,
              setAt: "2026-11-01T10:00:00.000Z",
            },
          ],
        },
      },
    ]);
    expect(pulled.changes[0]?.row.labels).toHaveLength(1);
  });

  it("never lets a flow, a step or an agent replace the label somebody else wrote, and tells them the one it keeps", async () => {
    const task = await sharedTask();
    await push(admin.client, acme(task));
    const before = await sync.reached();

    for (const kind of ["flow", "step", "agent"]) {
      await expect(
        push(
          alex.client,
          taskLabel(task, {
            set: { client: "Nova", [kind]: "filled" },
            origin: { kind, name: "identify" },
          }),
        ),
      ).resolves.toEqual(["applied"]);
    }

    const { changes } = await alex.client.sync.pull({ after: before });
    expect(changes).toMatchObject([
      {
        row: {
          labels: [
            { key: "agent" },
            { key: "client", value: "Acme", setBy: admin.memberId },
            { key: "flow" },
            { key: "step" },
          ],
        },
      },
    ]);
  });

  it("lets a step correct its own label, no other step, and a person any of them", async () => {
    const task = await sharedTask();
    const by = (name: string, value: string) =>
      taskLabel(task, {
        set: { client: value },
        origin: { kind: "step", name },
      });

    await push(alex.client, by("identify", "Acme"), by("identify", "Nova"));
    await expect(stored(task)).resolves.toMatchObject([{ value: "Nova" }]);

    await push(alex.client, by("guess", "Globex"));
    await push(admin.client, by("identify", "Globex"));
    await expect(stored(task)).resolves.toMatchObject([{ value: "Nova" }]);

    await push(alex.client, taskLabel(task, { set: { client: "Orbit" } }));
    await expect(stored(task)).resolves.toMatchObject([{ value: "Orbit" }]);
  });

  it("keeps two keys changed from two devices", async () => {
    const task = await sharedTask();

    await Promise.all([
      push(alex.client, acme(task)),
      push(alex.client, taskLabel(task, { set: { project: "Website" } })),
    ]);

    await expect(stored(task)).resolves.toMatchObject([
      { key: "client", value: "Acme" },
      { key: "project", value: "Website" },
    ]);
  });

  it("lets the owner and an admin label the task of a member, under their own name, and refuses another member", async () => {
    const task = await sharedTask();
    const label = (key: string) => taskLabel(task, { set: { [key]: "x" } });

    await expect(push(admin.client, label("by-admin"))).resolves.toEqual([
      "applied",
    ]);
    await expect(push(owner, label("by-owner"))).resolves.toEqual(["applied"]);
    await expect(
      push(
        sam.client,
        label("by-member"),
        taskLabel(task, { remove: ["by-admin"] }),
      ),
    ).resolves.toEqual(["SYNC.NOT_OWNER", "SYNC.NOT_OWNER"]);

    await expect(stored(task)).resolves.toMatchObject([
      { key: "by-admin", set_by: admin.memberId },
      { key: "by-owner" },
    ]);
  });

  it("tells nobody of a private task, an admin included, and shows its labels to its owner alone", async () => {
    const task = await sharedTask({ visibility: "private" });
    const label = taskLabel(task, { set: { client: "Secret" } });
    const before = await sync.reached();

    await expect(push(admin.client, label)).resolves.toEqual([
      "SYNC.PARENT_NOT_FOUND",
    ]);
    await expect(push(alex.client, label)).resolves.toEqual(["applied"]);

    const seenBy = async (client: ServerClient) =>
      (await client.sync.pull({ after: before })).changes;
    await expect(seenBy(admin.client)).resolves.toEqual([]);
    await expect(seenBy(alex.client)).resolves.toMatchObject([
      { row: { labels: [{ value: "Secret" }] } },
    ]);
  });

  it("forgets the labels of a task when it is deleted, takes none after, and starts from none when it comes back", async () => {
    const task = await sharedTask();
    const other = await sharedTask();

    await expect(
      push(
        alex.client,
        acme(task),
        acme(other),
        taskSave(task, { deletedAt: DELETED_AT }),
        acme(task),
      ),
    ).resolves.toEqual([
      "applied",
      "applied",
      "applied",
      "SYNC.PARENT_NOT_FOUND",
    ]);
    await expect(stored(task)).resolves.toEqual([]);
    await expect(stored(other)).resolves.toHaveLength(1);

    await expect(
      push(
        alex.client,
        taskSave(task),
        taskLabel(task, { set: { project: "Website" } }),
      ),
    ).resolves.toEqual(["applied", "applied"]);
    await expect(stored(task)).resolves.toMatchObject([{ key: "project" }]);
  });

  it("keeps the labels when a member who does not own the task tries to delete it", async () => {
    const task = await sharedTask();
    await push(alex.client, acme(task));

    await expect(
      push(sam.client, taskSave(task, { deletedAt: DELETED_AT })),
    ).resolves.toEqual(["SYNC.NOT_OWNER"]);

    await expect(stored(task)).resolves.toHaveLength(1);
  });

  it("leaves no label on a task deleted while an admin labels it", async () => {
    const task = await sharedTask();
    const counter = await sync.lockCounter();
    try {
      const deleting = push(
        alex.client,
        taskSave(task, { deletedAt: DELETED_AT }),
      );
      await counter.waitForWaiters(1);
      const labelling = push(admin.client, acme(task));
      await counter.waitForWaiters(2);
      await counter.release();

      await expect(deleting).resolves.toEqual(["applied"]);
      await expect(labelling).resolves.toEqual(["SYNC.PARENT_NOT_FOUND"]);
    } finally {
      await counter.release();
    }
    await expect(stored(task)).resolves.toEqual([]);
  });

  it("keeps the labels when an app that does not know them saves the task, and gives it a task it still reads", async () => {
    const task = await sharedTask();
    await push(alex.client, acme(task));
    const before = await sync.reached();

    await push(alex.client, taskSave(task, { title: "Renamed" }));

    const { changes } = await sam.client.sync.pull({ after: before });
    expect(changes).toMatchObject([
      { row: { title: "Renamed", labels: [{ key: "client" }] } },
    ]);
    expect(taskSaveArgsSchema.parse(changes[0]?.row)).toEqual(
      taskSave(task, { title: "Renamed" }).args,
    );
  });

  it("takes a task with more labels than one statement takes", async () => {
    const task = await sharedTask();
    const keys = Array.from(
      { length: MORE_LABELS_THAN_ONE_STATEMENT_TAKES },
      (_, index) => `k${index}`,
    );

    await expect(
      push(
        alex.client,
        taskLabel(task, {
          set: Object.fromEntries(keys.map((key) => [key, null])),
        }),
      ),
    ).resolves.toEqual(["applied"]);
    await expect(stored(task)).resolves.toHaveLength(keys.length);

    await expect(
      push(alex.client, taskLabel(task, { remove: keys })),
    ).resolves.toEqual(["applied"]);
    await expect(stored(task)).resolves.toEqual([]);
  });

  it("lets the owner and the admins name a label for everyone, over each other, and refuses a member", async () => {
    const id = randomUUIDv7();
    const before = await sync.reached();

    await expect(push(admin.client, labelNameSave(id))).resolves.toEqual([
      "applied",
    ]);
    const hidden = labelNameSave(id, {
      toValue: null,
      hiddenBefore: DELETED_AT,
    });
    await expect(push(owner, hidden)).resolves.toEqual(["applied"]);
    await expect(
      push(alex.client, labelNameSave(id), labelNameSave(randomUUIDv7())),
    ).resolves.toEqual(["SYNC.NOT_OWNER", "SYNC.NOT_OWNER"]);

    await expect(
      alex.client.sync.pull({ after: before }),
    ).resolves.toMatchObject({
      changes: [
        {
          seq: before + 2,
          table: "label_name",
          row: { ...hidden.args, owner: admin.memberId },
        },
      ],
      cursor: before + 2,
    });
  });

  it("follows the role a member has when they push", async () => {
    const id = randomUUIDv7();
    await fixtures.query("update auth_user set role = 'member' where id = $1", [
      admin.memberId,
    ]);
    try {
      await expect(push(admin.client, labelNameSave(id))).resolves.toEqual([
        "SYNC.NOT_OWNER",
      ]);
    } finally {
      await fixtures.query(
        "update auth_user set role = 'admin' where id = $1",
        [admin.memberId],
      );
    }
  });
});
