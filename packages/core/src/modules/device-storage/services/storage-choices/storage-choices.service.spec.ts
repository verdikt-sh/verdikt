import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import {
  bootDeviceStorage,
  type StorageBed,
} from "@repo/core/test-utils/device-storage-testing";
import { spoilPreference } from "@repo/core/test-utils/preference-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER = "0193f5a0-7c1e-7a00-8000-000000000002";

describe("StorageChoicesService", () => {
  let directory: string;
  let bed: StorageBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-storage-choices-"));
    bed = await bootDeviceStorage(directory);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("tells the patterns never sent to an organisation, and none it cannot read", async () => {
    const choices = bed.module.get(StorageChoicesService);
    const neverSend = { type: "never-send" } as const;
    for (const rule of [
      { pattern: "everywhere.md", scope: "all", action: neverSend },
      { pattern: "here.md", scope: ORG, action: neverSend },
      { pattern: "elsewhere.md", scope: OTHER, action: neverSend },
      {
        pattern: "removed.md",
        scope: "all",
        action: { type: "remove", unusedDays: 7 } as const,
      },
    ]) {
      await bed.removals.change({
        type: "save-rule",
        rule: { id: null, ...rule },
      });
    }

    await expect(choices.neverSentTo(ORG)).resolves.toEqual([
      "everywhere.md",
      "here.md",
    ]);
    await spoilPreference(bed.module, "deviceStorage");
    await expect(choices.neverSentTo(ORG)).resolves.toBeNull();
  });
});
