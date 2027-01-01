import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RenameLabelCommand } from "@repo/core/modules/label/commands/rename-label/rename-label.command";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { LabelService } from "@repo/core/modules/label/label.service";
import { ListUsedLabelsQuery } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  becomeAdmin,
  labelOf,
  leaveTheOrganisation,
  pullFromAColleague,
  shareTask,
  takeTaskBack,
} from "@repo/core/test-utils/label-testing";
import {
  type ConnectedMac,
  MacsOnOneServer,
  NORTHWIND_ID,
} from "@repo/core/test-utils/macs-on-one-server";
import { seeServerFeatures } from "@repo/core/test-utils/server-testing";
import { failingOn } from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { labelText } from "@repo/sdk/label";
import { LABELS_FEATURE } from "@repo/server-contract/protocol";
import type { TaskLabelArgs } from "@repo/server-contract/sync.contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const THEIR_TASK = documentTaskId(8);
const ELSEWHERE = documentTaskId(9);

interface Change {
  taskId?: string;
  set?: readonly string[];
  remove?: string[];
}

function named(...values: [string, string | null][]): unknown[] {
  return values.map(([key, value]) => expect.objectContaining({ key, value }));
}

function labelOn({ bed }: ConnectedMac, text: string): Promise<void> {
  return bed.commands.execute(
    new SetLabelsCommand({
      taskId: TASK,
      set: [labelOf(text)],
      remove: [],
      actor: null,
    }),
  );
}

async function shownOn({ bed }: ConnectedMac): Promise<string[]> {
  const labels = await bed.module.get(LabelService).shownOn([TASK]);
  return (labels.get(TASK) ?? []).map(labelText);
}

describe("the labels an organisation shares", () => {
  let bed: SyncDeliveryBed;

  afterEach(async () => {
    await bed.close();
  });

  async function open(features: readonly string[]): Promise<void> {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk: true, features });
    await bed.connect();
    await bed.createTask(1, "Report for Acme");
    await bed.settle();
  }

  function change({ taskId = TASK, set = [], remove = [] }: Change) {
    return bed.core.commands.execute<SetLabelsCommand, void>(
      new SetLabelsCommand({
        taskId,
        set: set.map(labelOf),
        remove,
        actor: null,
      }),
    );
  }

  async function shown(taskId = TASK): Promise<string[]> {
    const labels = await bed.core.module.get(LabelService).shownOn([taskId]);
    return (labels.get(taskId) ?? []).map(labelText);
  }

  function onServer(taskId = TASK): unknown {
    return bed.rowsOnServer("task").find(({ id }) => id === taskId)?.labels;
  }

  function setOnAnotherDevice(taskId: string, text: string): void {
    const { key, value } = labelOf(text);
    const at = bed.core.clock.now().toISOString();
    const args: TaskLabelArgs = {
      id: taskId,
      updatedAt: at,
      set: [{ key, value, originKind: "hand", originName: null, setAt: at }],
      remove: [],
    };
    bed.writeOnAnotherDevice([{ name: "task.label", args }]);
  }

  describe("on a server that keeps labels", () => {
    beforeEach(() => open([LABELS_FEATURE]));

    it("sends what changed key by key, a removal included", async () => {
      await change({ set: ["client=Acme", "urgent"] });
      await bed.settle();
      expect(onServer()).toEqual(named(["client", "Acme"], ["urgent", null]));

      await change({ set: ["client=Nova"], remove: ["urgent"] });
      await bed.settle();

      expect(onServer()).toEqual(named(["client", "Nova"]));
      await expect(shown()).resolves.toEqual(["client=Nova"]);
    });

    it("keeps the change that waits over the row pulled meanwhile, and takes the other keys", async () => {
      bed.outOfReach.add(bed.orgId);
      await change({ set: ["client=Acme"] });
      setOnAnotherDevice(TASK, "client=Nova");
      setOnAnotherDevice(TASK, "project=website");
      bed.outOfReach.clear();
      bed.pushThrough(() => Promise.reject(new Error("the push is lost")));
      await bed.core.module.get(LabelService).receive({
        orgId: bed.orgId,
        tasks: bed.rowsOnServer("task"),
        names: [],
        resending: false,
      });

      await expect(shown()).resolves.toEqual([
        "client=Acme",
        "project=website",
      ]);
      bed.pushThrough(null);
      await bed.settle();
      expect(onServer()).toEqual(
        expect.arrayContaining(
          named(["client", "Acme"], ["project", "website"]),
        ),
      );
    });

    it("has the label of a step win over the one somebody set before it arrived", async () => {
      bed.outOfReach.add(bed.orgId);
      setOnAnotherDevice(TASK, "client=Acme");
      await bed.core.module.get(LabelEditService).set({
        taskId: TASK,
        set: [labelOf("client=Nova")],
        remove: [],
        author: { origin: "step", name: "identify" },
      });
      bed.outOfReach.clear();

      await bed.settle();

      expect(onServer()).toEqual(named(["client", "Nova"]));
      await expect(shown()).resolves.toEqual(["client=Nova"]);

      setOnAnotherDevice(TASK, "client=Orbit");
      await bed.settle();

      await expect(shown()).resolves.toEqual(["client=Orbit"]);
    });

    it("sends a removal made while signed out once I am back", async () => {
      await change({ set: ["client=Acme"] });
      await bed.settle();
      await bed.endSession();

      await change({ remove: ["client"] });
      await bed.connect();
      await bed.settle();

      expect(onServer()).toEqual([]);
      await expect(shown()).resolves.toEqual([]);
    });

    it("sends the labels of a task that moves here, after the task, and has the server forget them once it goes back", async () => {
      await bed.core.createTask({ index: 2, title: "Mine", orgId: null });
      const taskId = documentTaskId(2);
      await change({ taskId, set: ["client=Acme"] });

      await shareTask(bed, taskId);
      await bed.settle();
      expect(onServer(taskId)).toEqual(named(["client", "Acme"]));

      await takeTaskBack(bed, taskId);
      await bed.settle();
      expect(onServer(taskId)).toEqual([]);
      await expect(shown(taskId)).resolves.toEqual(["client=Acme"]);
    });

    it("keeps the labels of my tasks of another device, for the costs, until they are deleted", async () => {
      const at = bed.core.clock.now().toISOString();
      const args = {
        id: ELSEWHERE,
        visibility: "organization",
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        title: "Elsewhere",
        state: "on",
        repoName: "platform",
        repoRemote: null,
        branch: null,
        archivedAt: null,
      };
      bed.writeOnAnotherDevice([{ name: "task.save", args }]);
      setOnAnotherDevice(ELSEWHERE, "client=Acme");
      await bed.settle();
      await expect(shown(ELSEWHERE)).resolves.toEqual(["client=Acme"]);

      bed.writeOnAnotherDevice([
        { name: "task.save", args: { ...args, deletedAt: at } },
      ]);
      await bed.settle();
      await expect(shown(ELSEWHERE)).resolves.toEqual([]);
    });

    it("gives back the labels of the server when it refuses mine", async () => {
      await pullFromAColleague(bed, { id: THEIR_TASK });
      becomeAdmin(bed);

      await change({ taskId: THEIR_TASK, set: ["client=Acme"] });
      await expect(shown(THEIR_TASK)).resolves.toEqual(["client=Acme"]);
      await bed.settle();
      await expect(shown(THEIR_TASK)).resolves.toEqual([]);

      bed.letManageLabels();
      await change({ taskId: THEIR_TASK, set: ["client=Acme"] });
      await bed.settle();
      expect(onServer(THEIR_TASK)).toEqual(named(["client", "Acme"]));
    });

    it("holds back only the label the server fails on, and sends it once it saves it", async () => {
      await bed.createTask(2, "Report for Nova");
      await bed.settle();
      bed.pushThrough((batch, deliver) =>
        batch.mutations[0]?.name === "task.label"
          ? failingOn(TASK)(batch, deliver)
          : Promise.resolve(deliver(batch)),
      );

      await change({ set: ["client=Acme"] });
      await change({ taskId: documentTaskId(2), set: ["client=Nova"] });
      await bed.rename(1, "Renamed");
      await bed.settle();

      expect(onServer(documentTaskId(2))).toEqual(named(["client", "Nova"]));
      expect(bed.titlesOn(bed.orgId)).toContain("Renamed");
      expect(onServer()).toEqual([]);
      await expect(shown()).resolves.toEqual(["client=Acme"]);

      bed.pushThrough(null);
      await bed.settle();

      expect(onServer()).toEqual(named(["client", "Acme"]));
    });

    it("does not say a label waits when its task is what is not sent", async () => {
      await bed.createTask(2, "Report for Nova");
      await bed.settle();
      bed.pushThrough(failingOn(documentTaskId(2)));
      await bed.rename(2, "Renamed");
      await change({ taskId: documentTaskId(2), set: ["client=Nova"] });
      await bed.settle();

      const [outbox] = bed.core.module.get(LabelService).syncOutboxes();
      const identity = await bed.connect();

      await expect(outbox?.waiting(identity)).resolves.toBe(0);
    });

    it("does not show the older label a pull read before mine went through", async () => {
      setOnAnotherDevice(TASK, "client=Nova");
      const pull = vi.mocked(bed.server.pullChanges).getMockImplementation();
      const held = Promise.withResolvers<void>();
      const read = Promise.withResolvers<void>();
      vi.mocked(bed.server.pullChanges).mockImplementationOnce(
        async (input) => {
          const page = await pull?.(input);
          read.resolve();
          await held.promise;
          if (page === undefined) throw new Error("nothing was pulled");
          return page;
        },
      );
      const received: unknown[] = [];
      const labels = bed.core.module.get(LabelService);
      const receive = labels.receive.bind(labels);
      vi.spyOn(labels, "receive").mockImplementation(async (rows) => {
        await receive(rows);
        received.push(await shown());
      });

      const passing = bed.settle();
      await read.promise;
      await change({ set: ["client=Acme"] });
      await vi.waitFor(() => {
        expect(onServer()).toEqual(named(["client", "Acme"]));
      });
      held.resolve();
      await passing;
      await bed.settle();

      expect(received).not.toContainEqual(["client=Nova"]);
      await expect(shown()).resolves.toEqual(["client=Acme"]);
    });

    describe("once the server came back from an older backup", () => {
      let restore: () => void;

      beforeEach(async () => {
        await change({ set: ["client=Nova"] });
        await bed.settle();
        bed.tick();
        restore = bed.backUpServer();
      });

      async function restored(meanwhile = () => {}): Promise<void> {
        restore();
        bed.tick();
        meanwhile();
        await bed.restart();
        await bed.server.check(bed.orgId);
        await bed.settle();
      }

      it("brings back the labels written since", async () => {
        await change({ set: ["client=Acme", "urgent"] });
        await bed.settle();

        await restored();

        expect(onServer()).toEqual(
          expect.arrayContaining(named(["client", "Acme"], ["urgent", null])),
        );
        await expect(shown()).resolves.toEqual(["client=Acme", "urgent"]);
      });

      it("leaves the label another device wrote since the restore", async () => {
        await change({ set: ["client=Acme", "urgent"] });
        await bed.settle();

        await restored(() => {
          setOnAnotherDevice(TASK, "client=Initech");
        });

        expect(onServer()).toEqual(
          expect.arrayContaining(
            named(["client", "Initech"], ["urgent", null]),
          ),
        );
        await expect(shown()).resolves.toEqual(["client=Initech", "urgent"]);
      });

      it("keeps the label of a colleague's task until their device brings the task back", async () => {
        becomeAdmin(bed);
        bed.letManageLabels();
        await pullFromAColleague(bed, { id: THEIR_TASK });
        await change({ taskId: THEIR_TASK, set: ["client=Acme"] });
        await bed.settle();
        expect(onServer(THEIR_TASK)).toEqual(named(["client", "Acme"]));

        await restored();

        await expect(shown(THEIR_TASK)).resolves.toEqual(["client=Acme"]);
        expect(onServer(THEIR_TASK)).toBeUndefined();

        await pullFromAColleague(bed, { id: THEIR_TASK });
        await bed.settle();

        expect(onServer(THEIR_TASK)).toEqual(named(["client", "Acme"]));
        await expect(shown(THEIR_TASK)).resolves.toEqual(["client=Acme"]);
      });

      it("brings back the name an administrator gave a label", async () => {
        becomeAdmin(bed);
        await bed.core.commands.execute(
          new RenameLabelCommand({
            orgId: bed.orgId,
            from: labelOf("client=Nova"),
            to: labelOf("client=Nova SA"),
          }),
        );
        await bed.settle();
        expect(bed.rowsOnServer("label_name")).toHaveLength(1);

        await restored();

        expect(bed.rowsOnServer("label_name")).toHaveLength(1);
        await expect(shown()).resolves.toEqual(["client=Nova SA"]);
      });
    });

    it("sends nothing more of an organisation I left", async () => {
      bed.outOfReach.add(bed.orgId);
      await change({ set: ["client=Acme"] });
      await leaveTheOrganisation(bed);
      bed.outOfReach.clear();

      await bed.connect();
      await bed.settle();

      expect(onServer()).toEqual([]);
      await expect(shown()).resolves.toEqual(["client=Acme"]);
    });
  });

  it("keeps labels waiting for a server that does not know them, and sends them once it does", async () => {
    await open([]);
    await change({ set: ["client=Acme"] });
    await bed.settle();
    expect(onServer()).toEqual([]);
    await expect(shown()).resolves.toEqual(["client=Acme"]);

    seeServerFeatures(bed.core.module, {
      orgId: bed.orgId,
      features: [LABELS_FEATURE],
    });
    await bed.settle();

    expect(onServer()).toEqual(named(["client", "Acme"]));
  });
});

describe("labels between two devices", () => {
  let directory: string;
  let macs: MacsOnOneServer;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-label-sync-"));
    macs = new MacsOnOneServer(join(directory, "test-server.json"));
    await macs.answers("ok");
  });

  afterEach(async () => {
    await macs.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("keeps two keys set apart, and the last to arrive on the same key", async () => {
    const here = await macs.open();
    const there = await macs.open();
    await macs.answers("unreachable");
    await labelOn(here, "client=Acme");
    await labelOn(here, "urgent");
    await labelOn(there, "client=Nova");
    await labelOn(there, "project=website");
    await Promise.all([macs.synced(here), macs.synced(there)]);
    await macs.answers("ok");

    await macs.synced(here);
    await macs.synced(there);
    await macs.synced(here);

    const both = ["client=Nova", "project=website", "urgent"];
    await expect(shownOn(there)).resolves.toEqual(both);
    await expect(shownOn(here)).resolves.toEqual(both);
  });

  it("renames a label on the other device too", async () => {
    const here = await macs.open();
    const there = await macs.open();
    await labelOn(here, "client=Nova Labs");
    await here.bed.commands.execute(
      new RenameLabelCommand({
        orgId: NORTHWIND_ID,
        from: labelOf("client=Nova Labs"),
        to: labelOf("client=Nova"),
      }),
    );

    await macs.synced(here);
    await macs.synced(there);

    await expect(shownOn(there)).resolves.toEqual(["client=Nova"]);
    await expect(
      there.bed.queries.execute(
        new ListUsedLabelsQuery({ orgId: NORTHWIND_ID }),
      ),
    ).resolves.toMatchObject({
      renamed: [{ label: labelOf("client=Nova Labs") }],
    });
  });
});
