import type { Occurrence, OccurrencePage } from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { automation, occurrence } from "~/__tests__/automations";
import {
  rereadRuns,
  withNewestRuns,
  withoutAutomation,
  withRestored,
  withTurned,
  withTurnUndone,
} from "~/lib/automation-cache";
import { automationRunsQuery } from "~/lib/automation-queries";

const host = vi.hoisted(() => ({
  occurrences: vi.fn<() => Promise<OccurrencePage>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ automation: { occurrences: () => host.occurrences() } });
});

const ID = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  host.occurrences.mockReset();
});

function run(day: number, changes: Partial<Occurrence> = {}): Occurrence {
  return occurrence({
    id: `00000000-0000-4000-8000-0000000000${String(day).padStart(2, "0")}`,
    namedAt: new Date(Date.UTC(2026, 11, day, 8)).toISOString(),
    ...changes,
  });
}

function page(
  occurrences: Occurrence[],
  { total, older }: { total: number; older: boolean },
): OccurrencePage {
  const last = occurrences.at(-1);
  return {
    occurrences,
    total,
    next:
      older && last !== undefined
        ? { namedAt: last.namedAt, id: last.id }
        : null,
  };
}

const daysOf = (pages: readonly OccurrencePage[]): number[] =>
  pages.flatMap(({ occurrences }) =>
    occurrences.map(({ namedAt }) => new Date(namedAt).getUTCDate()),
  );

describe("the newest runs read again", () => {
  const read = {
    pages: [
      page([run(9), run(8)], { total: 6, older: true }),
      page([run(7), run(6)], { total: 6, older: true }),
    ],
    pageParams: [null, null],
  };

  it("adds a new run and the new state of another, and keeps the older ones already read", () => {
    const newest = page([run(10), run(9, { status: "failed" })], {
      total: 7,
      older: true,
    });
    const joined = withNewestRuns(read, newest);
    expect(daysOf(joined.pages)).toEqual([10, 9, 8, 7, 6]);
    expect(joined.pages[0]?.occurrences[1]?.status).toBe("failed");
    expect(joined.pages[0]?.total).toBe(7);
    expect(joined.pages.at(-1)?.next).toEqual(read.pages[1]?.next);
  });

  it("starts over when more runs came than one page holds, so none is skipped", () => {
    const newest = page([run(20), run(19)], { total: 16, older: true });
    expect(withNewestRuns(read, newest).pages).toEqual([newest]);
  });

  it("keeps the runs of the same moment that the first page left out", () => {
    const { namedAt } = run(8);
    const tied = [run(8), run(9, { namedAt })];
    const known = {
      pages: [page(tied, { total: 2, older: false })],
      pageParams: [null],
    };
    const newest = page([run(8)], { total: 2, older: true });
    expect(withNewestRuns(known, newest).pages[0]?.occurrences).toEqual(tied);
  });

  it("drops the runs that are no longer there", () => {
    const newest = page([run(9)], { total: 1, older: false });
    expect(daysOf(withNewestRuns(read, newest).pages)).toEqual([9]);
  });
});

it("puts a deleted automation back where it was", () => {
  const [one, two, three] = ["1", "2", "3"].map((id) => automation({ id }));
  const before = {
    automations: [one, two, three].filter((kept) => kept !== undefined),
  };
  const without = withoutAutomation(before, "2");
  expect(without.automations.map(({ id }) => id)).toEqual(["1", "3"]);
  expect(withRestored(without, { id: "2", before })).toEqual(before);
});

function reading() {
  const queryClient = new QueryClient();
  const query = automationRunsQuery(ID);
  return {
    queryClient,
    first: () => queryClient.infiniteQuery(query),
    shown: () => daysOf(queryClient.getQueryData(query.queryKey)?.pages ?? []),
  };
}

describe("the runs read again after a change", () => {
  it("keeps the newest answer when an older one comes after it", async () => {
    const { queryClient, first, shown } = reading();
    host.occurrences.mockResolvedValueOnce(
      page([run(1)], { total: 1, older: false }),
    );
    await first();
    const slow = Promise.withResolvers<OccurrencePage>();
    host.occurrences.mockReturnValueOnce(slow.promise);
    host.occurrences.mockResolvedValueOnce(
      page([run(3), run(2), run(1)], { total: 3, older: false }),
    );

    const early = rereadRuns(queryClient, ID);
    await rereadRuns(queryClient, ID);
    slow.resolve(page([run(2), run(1)], { total: 2, older: false }));
    await early;

    expect(shown()).toEqual([3, 2, 1]);
  });

  it("does not lose a change that comes during the first read", async () => {
    const { queryClient, first, shown } = reading();
    const slow = Promise.withResolvers<OccurrencePage>();
    host.occurrences.mockReturnValueOnce(slow.promise);
    host.occurrences.mockResolvedValueOnce(
      page([run(2), run(1)], { total: 2, older: false }),
    );

    const read = first();
    const again = rereadRuns(queryClient, ID);
    slow.resolve(page([run(1)], { total: 1, older: false }));
    await Promise.all([read, again]);

    expect(shown()).toEqual([2, 1]);
  });
});

describe("an automation turned on before the host answers", () => {
  it("runs here at once, and is as it was once refused", () => {
    const before = {
      automations: [automation({ runsHere: false, enabled: false })],
    };
    const input = { id: ID, enabled: true };
    const turned = withTurned(before, input);
    expect(turned.automations[0]).toMatchObject({
      runsHere: true,
      enabled: true,
    });
    expect(withTurnUndone(turned, { input, before })).toEqual(before);
  });

  it("still runs here once turning it off was refused", () => {
    const before = { automations: [automation()] };
    const input = { id: ID, enabled: false };
    expect(
      withTurnUndone(withTurned(before, input), { input, before }),
    ).toEqual(before);
  });
});

describe("the queued runs beyond the first page", () => {
  it("are read again too, so a run that started is not still shown as queued", async () => {
    const { queryClient } = reading();
    const { queryKey } = automationRunsQuery(ID);
    queryClient.setQueryData(queryKey, {
      pages: [
        page([run(9), run(8)], { total: 5, older: true }),
        page([run(7, { status: "queued" }), run(6)], { total: 5, older: true }),
      ],
      pageParams: [null, null],
    });
    host.occurrences.mockResolvedValueOnce(
      page([run(9), run(8)], { total: 5, older: true }),
    );
    host.occurrences.mockResolvedValueOnce(
      page([run(7, { status: "working" }), run(6)], { total: 5, older: true }),
    );

    await rereadRuns(queryClient, ID);

    const runs = queryClient
      .getQueryData(queryKey)
      ?.pages.flatMap(({ occurrences }) => occurrences);
    expect(runs?.map(({ status }) => status)).toEqual([
      "done",
      "done",
      "working",
      "done",
    ]);
    expect(host.occurrences).toHaveBeenCalledTimes(2);
  });
});
