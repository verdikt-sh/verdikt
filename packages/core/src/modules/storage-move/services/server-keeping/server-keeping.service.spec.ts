import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootStorageMoves,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("ServerKeepingService, for what a server keeps", () => {
  let directory: string;
  let bed: StorageMoveBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-keeps-")));
    bed = await bootStorageMoves(directory);
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("is being read at first, then known", async () => {
    expect(await bed.keepsShown()).toEqual({ isKnown: false, isUnread: false });

    await vi.waitFor(async () => {
      expect(await bed.keepsShown()).toEqual({
        isKnown: true,
        isUnread: false,
      });
    });
  });

  it("is said to be unread when the server cannot be asked", async () => {
    await bed.side.uploads.script({ answers: "unreachable" });
    await bed.side.uploads.server.check(CONNECTED_ORGANISATION_ID);

    await vi.waitFor(async () => {
      expect(await bed.keepsShown()).toEqual({
        isKnown: false,
        isUnread: true,
      });
    });
  });
});
