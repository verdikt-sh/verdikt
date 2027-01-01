import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { UPLOAD_TASK } from "@repo/core/test-utils/conversation-upload-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { SIDE_FEATURES } from "@repo/core/test-utils/side-files-testing";
import {
  bootStorageMoves,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import {
  CONVERSATION_DELETION_FEATURE,
  STORAGE_POLICIES_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const WHOLE = '{"text":"one"}\n{"text":"two"}\n';

const SIDE = "tool-results/call-1.txt";

const FEATURES = [
  ...SIDE_FEATURES,
  STORAGE_POLICIES_FEATURE,
  CONVERSATION_DELETION_FEATURE,
];

describe("a moved conversation whose task returns to Personal", () => {
  let directory: string;
  let bed: StorageMoveBed;
  let hereAtDeletion: Promise<string[]>[];

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-back-")));
    bed = await bootStorageMoves(directory);
    await bed.side.converse(WHOLE);
    await bed.side.write(SIDE, "a large output");
    await bed.side.kept();
    await bed.archive();
    await bed.side.uploads.script({ features: FEATURES });
    await bed.choose({ type: "device", settings: { removeAgentFiles: true } });
    await bed.moveAfter(0);
    await bed.pass({ days: 7.1 });
    hereAtDeletion = [];
    const { deletions } = bed.side.uploads.api;
    const push = deletions.push.bind(deletions);
    deletions.push = (...asked) => {
      hereAtDeletion.push(
        Promise.all([readFile(bed.side.file, "utf8"), readBeside()]),
      );
      return push(...asked);
    };
  });

  afterEach(async () => {
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function readBeside(): Promise<string> {
    return (await bed.side.read(SIDE)).toString();
  }

  it("asks once for the server's copies to be deleted, when every file is here", async () => {
    expect((await bed.row())?.state).toBe("moved");
    expect(await bed.hasFile()).toBe(false);

    await bed.returnedElsewhere();
    await bed.pass({ days: 0 });
    await bed.side.settle();
    await bed.pass({ days: 0.1 });
    await bed.side.settle();

    expect([...bed.side.uploads.api.deletions]).toEqual([UPLOAD_TASK]);
    await expect(Promise.all(hereAtDeletion)).resolves.toEqual([
      [WHOLE, "a large output"],
    ]);
  });

  it("asks for no deletion while the server cannot be reached, then ends", async () => {
    const { script, server, api } = bed.side.uploads;
    await script({ features: FEATURES, answers: "unreachable" });
    await server.check(CONNECTED_ORGANISATION_ID).catch(() => null);

    await bed.returnedElsewhere();
    await bed.moves.run();
    expect([...api.deletions]).toEqual([]);
    expect((await bed.row())?.state).toBe("moved");

    await script({ features: FEATURES });
    await bed.pass({ days: 0.01 });
    await bed.side.settle();
    await expect(Promise.all(hereAtDeletion)).resolves.toEqual([
      [WHOLE, "a large output"],
    ]);
    expect(await bed.isInOrganisation()).toBe(false);
  });
});
