import {
  ARCHIVE_RUN_REPOSITORY,
  type ArchiveRunRepositoryPort,
} from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import {
  RESTORE_RUN_REPOSITORY,
  type RestoreRunRepositoryPort,
} from "@repo/core/modules/archive/database/restore-run/restore-run.repository.port";
import { ArchiveRunAggregate } from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import { RestoreRunAggregate } from "@repo/core/modules/archive/domain/restore-run/restore-run.aggregate";
import {
  DeviceStorageService,
  type ItemRef,
} from "@repo/core/modules/device-storage/device-storage.service";
import {
  type ArchiveBed,
  bootArchives,
} from "@repo/core/test-utils/archive-run-testing";
import { scriptTaskId } from "@repo/core/test-utils/script-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = scriptTaskId(1);

const OTHER_TASK = scriptTaskId(2);

const AT = new Date("2026-12-26T08:00:00.000Z");

const OF_TASK: ItemRef[] = [
  { kind: "run-code", id: TASK },
  { kind: "uncommitted-files", id: TASK },
  { kind: "archived-documents", id: TASK },
  { kind: "ignored-files", id: `${TASK}:node_modules` },
];

const ASKED: ItemRef[] = [...OF_TASK, { kind: "run-code", id: OTHER_TASK }];

describe("RemovalHoldService", () => {
  let bed: ArchiveBed;

  function held(): Promise<ItemRef[]> {
    return bed.module.get(DeviceStorageService).removalHeldAmong(ASKED);
  }

  beforeEach(async () => {
    bed = await bootArchives({ teardownMs: 200 });
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Fix the logout" });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("holds nothing of a task no archive nor restore works on", async () => {
    await expect(held()).resolves.toEqual([]);
  });

  it("holds what an archive that is not done reads, and nothing of another task", async () => {
    const runs = bed.module.get<symbol, ArchiveRunRepositoryPort>(
      ARCHIVE_RUN_REPOSITORY,
    );
    await runs.save(
      ArchiveRunAggregate.start({ taskId: TASK, repoRoot: null, at: AT }),
    );

    await expect(held()).resolves.toEqual(OF_TASK);
  });

  it("holds what a live restore reads, until it fails", async () => {
    const runs = bed.module.get<symbol, RestoreRunRepositoryPort>(
      RESTORE_RUN_REPOSITORY,
    );
    const run = RestoreRunAggregate.start({
      taskId: TASK,
      sessionId: null,
      at: AT,
      kind: "task",
      base: null,
    });
    await runs.save(run);
    await expect(held()).resolves.toEqual(OF_TASK);

    run.fail({ cause: "interrupted", detail: null }, AT);
    await runs.save(run);

    await expect(held()).resolves.toEqual([]);
  });
});
