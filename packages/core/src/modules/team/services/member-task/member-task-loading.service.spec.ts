import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { EventBus } from "@nestjs/cqrs";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerUnreachableException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootTeam,
  connectTeam,
  holdBackgroundCopies,
  pullTheirs,
  shelveTheirDocument,
  TEAM_ORG,
  type TeamBed,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TITLES = ["One", "Two", "Three", "Four", "Five", "Six"];

const LOADS_AT_ONCE = 4;

const SETTLE_MS = 50;

const ARCHIVED = "2026-11-05T09:00:00.000Z";

const INSIDE_THE_WINDOW = new Date("2026-11-10T09:00:00.000Z");

const PAST_THE_WINDOW = new Date("2026-12-10T09:00:00.000Z");

interface Viewer {
  titles: () => (string | null)[] | null;
  gone: () => boolean;
  leave: () => Promise<void>;
}

describe("MemberTaskService, loading documents while something else happens", () => {
  let directory: string;
  let bed: TeamBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-member-loading-"));
    bed = await bootTeam({ directory });
    holdBackgroundCopies(bed.module);
    await connectTeam(bed);
    const documents = [];
    for (const [position, title] of TITLES.entries()) {
      documents.push(
        await shelveTheirDocument(bed, {
          index: position + 1,
          path: `${String(position + 1)}.md`,
          text: `# ${title}\n`,
        }),
      );
    }
    await pullTheirs(bed, { tasks: [theirTask(1)], documents });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function open(): Viewer {
    const controller = new AbortController();
    let titles: (string | null)[] | null = null;
    let gone = false;
    const watching = (async () => {
      for await (const task of bed.team.watchTask(
        { taskId: theirTaskId(1), after: 0, space: "shown" },
        { signal: controller.signal },
      )) {
        gone = task === null;
        titles = (task?.documents ?? []).map(({ title }) => title);
      }
    })();
    return {
      titles: () => titles,
      gone: () => gone,
      leave: async () => {
        controller.abort();
        await watching;
      },
    };
  }

  it("loads the documents of a task left then opened again before its first loading ended", async () => {
    const readDocument = bed.server.readDocument.bind(bed.server);
    const answered = Promise.withResolvers<void>();
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (input) => {
        await answered.promise;
        return readDocument(input);
      });
    const left = open();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(LOADS_AT_ONCE);
    });
    await left.leave();

    const back = open();
    await vi.waitFor(() => {
      expect(back.titles()).toHaveLength(TITLES.length);
    });
    await delay(SETTLE_MS);
    answered.resolve();

    await vi.waitFor(() => {
      expect(back.titles()).toEqual(TITLES);
    });
    await back.leave();
  });

  it("asks again for a document that failed after the server came back", async () => {
    const readDocument = bed.server.readDocument.bind(bed.server);
    const answered = Promise.withResolvers<void>();
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async () => {
        await answered.promise;
        throw new ServerUnreachableException("the server is down");
      });
    const viewer = open();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(LOADS_AT_ONCE);
    });

    reads.mockImplementation(readDocument);
    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await delay(SETTLE_MS);
    answered.resolve();

    await vi.waitFor(() => {
      expect(viewer.titles()).toEqual(TITLES);
    });
    await viewer.leave();
  });

  function failFirst(count: number) {
    const readDocument = bed.server.readDocument.bind(bed.server);
    const answered = Promise.withResolvers<void>();
    let asked = 0;
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (input) => {
        asked += 1;
        if (asked > count) {
          return readDocument(input);
        }
        await answered.promise;
        throw new ServerUnreachableException("the server is down");
      });
    return { reads, answered };
  }

  it("asks again for every document when the server came back before any of them failed", async () => {
    const { reads, answered } = failFirst(TITLES.length);
    const viewer = open();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(LOADS_AT_ONCE);
    });

    bed.module
      .get(EventBus)
      .publish(new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, true));
    await delay(SETTLE_MS);
    answered.resolve();

    await vi.waitFor(() => {
      expect(viewer.titles()).toEqual(TITLES);
    });
    await viewer.leave();
  });

  it("loads a document pulled while every earlier one was failing", async () => {
    const { reads, answered } = failFirst(TITLES.length);
    const viewer = open();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(LOADS_AT_ONCE);
    });

    const late = await shelveTheirDocument(bed, {
      index: TITLES.length + 1,
      path: "7.md",
      text: "# Seven\n",
    });
    await pullTheirs(bed, { tasks: [], documents: [late] });
    await vi.waitFor(() => {
      expect(viewer.titles()).toHaveLength(TITLES.length + 1);
    });
    await delay(SETTLE_MS);
    answered.resolve();

    await vi.waitFor(() => {
      expect(viewer.titles()?.at(-1)).toBe("Seven");
    });
    await viewer.leave();
  });

  it("goes on loading and sending changes to one viewer after another one left", async () => {
    const readDocument = bed.server.readDocument.bind(bed.server);
    const answered = Promise.withResolvers<void>();
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockImplementation(async (input) => {
        await answered.promise;
        return readDocument(input);
      });
    const stays = open();
    const leaves = open();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(LOADS_AT_ONCE);
    });

    await leaves.leave();
    answered.resolve();

    await vi.waitFor(() => {
      expect(stays.titles()).toEqual(TITLES);
    });
    await stays.leave();
  });

  it("asks again for a document that failed once its task is opened again", async () => {
    const readDocument = bed.server.readDocument.bind(bed.server);
    const reads = vi
      .spyOn(bed.server, "readDocument")
      .mockRejectedValue(new ServerUnreachableException("the server is down"));
    const first = open();
    await vi.waitFor(() => {
      expect(reads).toHaveBeenCalledTimes(TITLES.length);
    });
    await delay(SETTLE_MS);
    await first.leave();

    reads.mockImplementation(readDocument);
    const back = open();

    await vi.waitFor(() => {
      expect(back.titles()).toEqual(TITLES);
    });
    await back.leave();
  });

  it("tells an open page its archived task is gone once it leaves the sync window", async () => {
    bed.clock.set(INSIDE_THE_WINDOW);
    await pullTheirs(bed, {
      tasks: [theirTask(1, { archivedAt: ARCHIVED, updatedAt: ARCHIVED })],
    });
    const viewer = open();
    await vi.waitFor(() => {
      expect(viewer.titles()).toEqual(TITLES);
    });

    bed.clock.set(PAST_THE_WINDOW);
    await bed.team.passed(TEAM_ORG);

    await vi.waitFor(() => {
      expect(viewer.gone()).toBe(true);
    });
    await viewer.leave();
  });
});
