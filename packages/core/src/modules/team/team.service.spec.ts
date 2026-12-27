import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  bootTeam,
  connectTeam,
  pullTheirs,
  TEAM_ORG,
  type TeamBed,
  THEIR_OWNER,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("TeamService, telling of a member's task", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-team-"));
    bed = await bootTeam({ directory });
    await connectTeam(bed);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("gives the title of a member's task, and null for one this device does not hold", async () => {
    await pullTheirs(bed, {
      tasks: [theirTask(1, { title: "Ship the sync" })],
    });

    await expect(bed.team.titleOf(theirTaskId(1))).resolves.toBe(
      "Ship the sync",
    );
    await expect(bed.team.titleOf(theirTaskId(9))).resolves.toBeNull();
  });

  it("says which organisation and which member a task is of, by task and by organisation", async () => {
    await pullTheirs(bed, { tasks: [theirTask(1), theirTask(2)] });
    const facts = { orgId: TEAM_ORG, owner: THEIR_OWNER };

    await expect(
      bed.team.factsOf([theirTaskId(1), theirTaskId(9)]),
    ).resolves.toEqual(new Map([[theirTaskId(1), facts]]));
    await expect(bed.team.factsIn(TEAM_ORG)).resolves.toEqual(
      new Map([
        [theirTaskId(1), facts],
        [theirTaskId(2), facts],
      ]),
    );
    await expect(bed.team.factsIn("another")).resolves.toEqual(new Map());
  });

  it("tells a task its member took back from one that only left the sync window", async () => {
    await pullTheirs(bed, { tasks: [theirTask(1), theirTask(2)] });

    const applied = await bed.team.applyRemote({
      orgId: TEAM_ORG,
      tasks: [
        theirTask(1, { deletedAt: "2026-11-04T09:00:00.000Z" }),
        theirTask(2, { archivedAt: "2020-01-01T09:00:00.000Z" }),
      ],
      documents: [],
    });

    expect(applied.dropped).toEqual(new Set([theirTaskId(1), theirTaskId(2)]));
    expect(applied.withdrawn).toEqual(new Set([theirTaskId(1)]));
  });
});
