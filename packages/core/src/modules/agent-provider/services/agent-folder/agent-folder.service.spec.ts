import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  fakeStoredFilesOf,
  measuredOverviewOf,
} from "@repo/core/test-utils/device-storage-testing";
import { bootTaskCreation } from "@repo/core/test-utils/task-creation-testing";
import { expect, it } from "vitest";

it("measures the folder each agent keeps its conversations in, which no kind of the device counts", async () => {
  const { module } = await bootTaskCreation();
  const { agents } = await measuredOverviewOf(module);
  expect(agents.length).toBeGreaterThan(0);
  const paths = agents.map(({ path }) => path ?? "");
  expect(new Set(paths).size).toBe(agents.length);

  for (const path of paths) {
    fakeStoredFilesOf(module).files.set(`${path}/one.jsonl`, 50);
  }
  const measured = await measuredOverviewOf(module);

  expect(measured.agents.map(({ bytes }) => bytes)).toEqual(
    agents.map(() => 50),
  );
  expect(module.get(DeviceStorageService).missingKinds()).not.toContain(
    "worktrees",
  );
  await module.close();
});
