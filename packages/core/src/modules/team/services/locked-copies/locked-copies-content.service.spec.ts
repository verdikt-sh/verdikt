import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BOARD,
  type BoardPort,
} from "@repo/core/modules/team/services/board/board.port";
import { LockedCopiesContentService } from "@repo/core/modules/team/services/locked-copies/locked-copies-content.service";
import {
  bootTeam,
  connectTeam,
  pullTheirs,
  scriptedMember,
  shelveTheirDocument,
  TEAM_ME,
  type TeamBed,
  THEIR_OWNER,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PLAN = "# Their plan\n\nShip the sync.\n";

describe("LockedCopiesContentService", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-shared-content-"));
    bed = await bootTeam({ directory });
    await connectTeam(bed);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function contentOf(memberTaskId: string) {
    return bed.module.get(LockedCopiesContentService).of(memberTaskId);
  }

  async function pullShelvedPlan(): Promise<void> {
    const plan = await shelveTheirDocument(bed, {
      index: 1,
      text: PLAN,
      path: ".verdikt/tasks/ship-the-sync/plan.md",
    });
    await pullTheirs(bed, { tasks: [theirTask(1)], documents: [plan] });
  }

  it("reads the member task once for all its locked copies", async () => {
    await pullShelvedPlan();
    const reads = vi.spyOn(bed.module.get<symbol, BoardPort>(BOARD), "task");

    const content = await contentOf(theirTaskId(1));

    expect(reads).toHaveBeenCalledTimes(1);
    expect(content?.files.map(({ path }) => path)).toEqual(["plan.md"]);
    expect(content?.kept).toEqual([]);
  });

  it("gives nothing for a member task no longer on this device", async () => {
    await expect(contentOf(theirTaskId(9))).resolves.toBeNull();
  });

  it("keeps the copy of a document the server fails to give, and says why", async () => {
    await pullShelvedPlan();
    await bed.script(
      [
        ...scriptedMember(TEAM_ME, "Alex"),
        ...scriptedMember(THEIR_OWNER, "Grace"),
      ],
      "unreachable",
    );

    await expect(contentOf(theirTaskId(1))).resolves.toEqual({
      files: [],
      kept: ["plan.md"],
    });
    expect(bed.logger.messages("warn")).toContain(
      "a member document could not be copied",
    );
  });
});
