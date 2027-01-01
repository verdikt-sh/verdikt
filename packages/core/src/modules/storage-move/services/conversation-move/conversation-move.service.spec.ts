import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ServerService } from "@repo/core/modules/server/server.service";
import { ConversationMoveService } from "@repo/core/modules/storage-move/services/conversation-move/conversation-move.service";
import { SIDE_SESSION } from "@repo/core/test-utils/side-files-testing";
import {
  bootStorageMoves,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("ConversationMoveService", () => {
  let directory: string;
  let bed: StorageMoveBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-facts-")));
    bed = await bootStorageMoves(directory);
    await bed.side.converse();
    await bed.side.kept();
    await bed.archive();
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("asks an organization once for the dates of a set", async () => {
    bed.rule = { ...bed.rule, maxAgeDays: 90 };
    const conversations = bed.module.get(ConversationMoveService, {
      strict: false,
    });
    const items = (await conversations.archived()).flatMap(({ item }) => [
      item,
      { ...item, itemId: "0190a3c2-7b1e-7c00-9000-00000000beef" },
      { ...item, itemId: "0190a3c2-7b1e-7c00-9000-00000000cafe" },
    ]);
    const asked = vi.spyOn(
      bed.module.get(ServerService, { strict: false }),
      "conversationCopies",
    );

    const known = await conversations.factsOfAll(items);

    expect(asked).toHaveBeenCalledOnce();
    expect(known.map(({ item }) => item.itemId)).toEqual(
      items.map(({ itemId }) => itemId),
    );
    expect(known[0]).toMatchObject({
      item: { itemId: SIDE_SESSION },
      facts: { isReachable: true, serverDeletesAt: expect.any(Number) },
    });
  });
});
