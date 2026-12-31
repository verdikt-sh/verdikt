import type { TaskRun, TaskRuns } from "@repo/sdk";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { taskRunsQuery } from "~/lib/host-queries";
import { movedRuns } from "~/lib/moved-runs";
import { roundsOf } from "~/lib/rounds";

const host = vi.hoisted(() => ({
  taskRuns: vi.fn<(input: { taskIds: string[] }) => Promise<TaskRuns>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { taskRuns: host.taskRuns } });
});

const recorded = new Map<string, TaskRun[]>();

function runOf(taskId: string, over: Partial<TaskRun> = {}): TaskRun {
  return {
    agent: "claude",
    taskId,
    runId: `${taskId}-1`,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 3,
    outputs: [],
    steps: [],
    ...over,
  };
}

function record(taskId: string, ...runs: Partial<TaskRun>[]): void {
  recorded.set(
    taskId,
    runs.map((over) => runOf(taskId, over)),
  );
}

function recordRuns(taskId: string, count: number): void {
  const runs = Array.from({ length: count }, (_, at) => ({
    runId: `${taskId}-${at}`,
  }));
  record(taskId, ...runs);
}

function recordedOf(taskIds: readonly string[]): TaskRuns {
  return { runs: taskIds.flatMap((id) => recorded.get(id) ?? []) };
}

function byTask({ runs }: TaskRuns): Record<string, TaskRun[]> {
  return Object.fromEntries(
    [...Map.groupBy(runs, ({ taskId }) => taskId)].toSorted(([a], [b]) =>
      a.localeCompare(b),
    ),
  );
}

function answersLater() {
  const landing = Promise.withResolvers<void>();
  host.taskRuns.mockImplementationOnce(async ({ taskIds }) => {
    const answer = recordedOf(taskIds);
    await landing.promise;
    return answer;
  });
  return { land: landing.resolve, fail: landing.reject };
}

function newClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function shown(queryClient: QueryClient, ...taskIds: string[]) {
  const read = taskRunsQuery(taskIds);
  const leave = new QueryObserver(queryClient, read).subscribe(() => undefined);
  await vi.waitFor(() => {
    expect(queryClient.getQueryData(read.queryKey)).toBeDefined();
  });
  host.taskRuns.mockClear();
  return { taskIds, leave };
}

function askedOf(): string[][] {
  return host.taskRuns.mock.calls.map(([{ taskIds }]) => taskIds);
}

function expectWhatAFullReadGives(
  queryClient: QueryClient,
  taskIds: readonly string[],
): void {
  const held = queryClient.getQueryData(taskRunsQuery(taskIds).queryKey);
  expect(byTask(held ?? { runs: [] })).toEqual(byTask(recordedOf(taskIds)));
  expect(
    queryClient.getQueryState(taskRunsQuery(taskIds).queryKey),
  ).toMatchObject({ isInvalidated: false, fetchStatus: "idle" });
}

function moved(queryClient: QueryClient, ...taskIds: (string | null)[]) {
  const runs = movedRuns(queryClient);
  for (const taskId of taskIds) {
    runs.add({ sessionId: null, taskId });
  }
  return runs.reread();
}

describe("movedRuns", () => {
  beforeEach(() => {
    recorded.clear();
    for (const taskId of ["a", "b", "c"]) {
      record(taskId, {});
    }
    host.taskRuns.mockReset();
    host.taskRuns.mockImplementation(({ taskIds }) =>
      Promise.resolve(recordedOf(taskIds)),
    );
  });

  it("reads the runs of the task that moved alone, once for every read that shows it", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    await shown(queryClient, "b");
    await shown(queryClient, "c");
    record("b", { stepIndex: 1 });

    await moved(queryClient, "b");

    expect(askedOf()).toEqual([["b"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
    expectWhatAFullReadGives(queryClient, ["b"]);
  });

  it("keeps the very runs of the tasks that did not move, so their rows do not render again", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    const { queryKey } = taskRunsQuery(taskIds);
    const before = queryClient.getQueryData(queryKey)?.runs;
    record("b", { stepIndex: 1 });

    await moved(queryClient, "b");

    const after = queryClient.getQueryData(queryKey)?.runs;
    expect(after?.map(({ taskId }) => taskId)).toEqual(taskIds);
    expect(after?.[0]).toBe(before?.[0]);
    expect(after?.[2]).toBe(before?.[2]);
  });

  it("reads two tasks that moved in one round together", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    record("a", { status: "success" });
    record("c", { status: "failed" });

    await moved(queryClient, "a", "c", "a");

    expect(askedOf()).toEqual([["a", "c"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads every task when a change names none", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    record("c", { stepIndex: 2 });

    await moved(queryClient, "a", null);

    expect(askedOf()).toEqual([taskIds]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads nothing for a task no read shows", async () => {
    const queryClient = newClient();
    await shown(queryClient, "a", "b");

    await moved(queryClient, "archived");

    expect(host.taskRuns).not.toHaveBeenCalled();
  });

  it("shows a run that started, one that stopped and one that is gone, in the order the host gives", async () => {
    const queryClient = newClient();
    record("b", { runId: "b-1" }, { runId: "b-2" }, { runId: "b-3" });
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    record("a", { status: "canceled" }, { runId: "a-2", number: 2 });
    record("b", { runId: "b-1", number: 9 }, { runId: "b-3" });
    record("c");

    await moved(queryClient, "a", "b", "c");

    expect(askedOf()).toEqual([["a", "b", "c"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it.each<[string, Partial<TaskRun>[]]>([
    ["starts", [{}, { runId: "b-2", number: 2 }]],
    ["stops", [{ status: "canceled" }]],
    ["is deleted", []],
  ])(
    "reads the task again when a run %s while it is being read",
    async (_what, runs) => {
      const queryClient = newClient();
      const { taskIds } = await shown(queryClient, "a", "b", "c");
      const first = answersLater();
      const following = movedRuns(queryClient);
      following.add({ sessionId: null, taskId: "b" });
      const reading = following.reread();
      record("b", ...runs);
      following.add({ sessionId: null, taskId: "b" });
      first.land();
      await reading;

      await following.reread();

      expect(askedOf()).toEqual([["b"], ["b"]]);
      expectWhatAFullReadGives(queryClient, taskIds);
    },
  );

  it("does not let a full read asked before the change land over it", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    const full = answersLater();
    const reading = queryClient.invalidateQueries({
      queryKey: taskRunsQuery(taskIds).queryKey,
    });
    record("b", { stepIndex: 2 });

    const rereading = moved(queryClient, "b");
    full.land();
    await Promise.all([reading, rereading]);

    expect(askedOf()).toEqual([taskIds, ["b"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("does not let the read of one task land over a full read asked after it", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    const one = answersLater();
    const rereading = moved(queryClient, "b");
    record("b", { status: "success" });
    await queryClient.invalidateQueries({
      queryKey: taskRunsQuery(taskIds).queryKey,
    });

    one.land();
    await rereading;

    expect(askedOf()).toEqual([["b"], taskIds, ["b"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("does not let it land either when that full read changed nothing", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    record("b", { paused: true });
    const one = answersLater();
    const rereading = moved(queryClient, "b");
    record("b", {});
    await queryClient.invalidateQueries({
      queryKey: taskRunsQuery(taskIds).queryKey,
    });

    one.land();
    await rereading;

    expect(askedOf()).toEqual([["b"], taskIds, ["b"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads every task again when the full read under way fails", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    const full = answersLater();
    const reading = queryClient.invalidateQueries({
      queryKey: taskRunsQuery(taskIds).queryKey,
    });
    record("b", { stepIndex: 2 });
    record("c", { stepIndex: 2 });

    const rereading = moved(queryClient, "b");
    full.fail(new Error("host gone"));
    await Promise.all([reading, rereading]);

    expect(askedOf()).toEqual([taskIds, taskIds]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads every task again when the read of the one that moved fails", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    record("b", { stepIndex: 2 });
    host.taskRuns.mockRejectedValueOnce(new Error("host gone"));

    await moved(queryClient, "b");

    expect(askedOf()).toEqual([["b"], taskIds]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads every task again once connected when the host stops while a run moves", async () => {
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c");
    host.taskRuns.mockRejectedValueOnce(new Error("host gone"));
    host.taskRuns.mockRejectedValueOnce(new Error("host gone"));
    await moved(queryClient, "b");
    record("a", { status: "failed" });
    record("b", { status: "failed" });

    await moved(queryClient, "b");

    expect(askedOf().at(-1)).toEqual(taskIds);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads the task that moved once the first read of a new task list is in", async () => {
    const queryClient = newClient();
    const read = taskRunsQuery(["a", "b", "new"]);
    const first = answersLater();
    new QueryObserver(queryClient, read).subscribe(() => undefined);
    record("new", { stepIndex: 1 });

    const rereading = moved(queryClient, "new");
    first.land();
    await rereading;

    expect(askedOf()).toEqual([["a", "b", "new"], ["new"]]);
    expectWhatAFullReadGives(queryClient, ["a", "b", "new"]);
  });

  it("reads every task again after the first read, when a change that names none came before its answer", async () => {
    const queryClient = newClient();
    const read = taskRunsQuery(["a", "b"]);
    const first = answersLater();
    new QueryObserver(queryClient, read).subscribe(() => undefined);
    record("a", { stepIndex: 1 });

    const rereading = moved(queryClient, null);
    first.land();
    await rereading;

    expect(askedOf()).toEqual([
      ["a", "b"],
      ["a", "b"],
    ]);
    expectWhatAFullReadGives(queryClient, ["a", "b"]);
  });

  it("marks the runs of a list nobody shows, and reads them when it shows again", async () => {
    const queryClient = newClient();
    const { taskIds, leave } = await shown(queryClient, "a", "b", "c");
    leave();
    record("b", { stepIndex: 2 });

    await moved(queryClient, "b");
    expect(host.taskRuns).not.toHaveBeenCalled();

    new QueryObserver(queryClient, taskRunsQuery(taskIds)).subscribe(
      () => undefined,
    );
    await vi.waitFor(() => {
      expectWhatAFullReadGives(queryClient, taskIds);
    });
  });

  it("marks a read nobody shows yet, though the change came before its answer", async () => {
    const queryClient = newClient();
    const read = taskRunsQuery(["b"]);
    const first = answersLater();
    const loading = queryClient.query(read);
    record("b", { stepIndex: 2 });

    const rereading = moved(queryClient, "b");
    first.land();
    await Promise.all([loading, rereading]);

    expect(queryClient.getQueryState(read.queryKey)?.isInvalidated).toBe(true);
  });

  it("asks for one task alone among more than a call may name", async () => {
    const queryClient = newClient();
    const many = Array.from({ length: 1_001 }, (_, at) => `task-${at}`);
    for (const taskId of many) {
      record(taskId, {});
    }
    await shown(queryClient, ...many);
    record("task-1000", { stepIndex: 2 });

    await moved(queryClient, "task-1000");

    expect(askedOf()).toEqual([["task-1000"]]);
    expectWhatAFullReadGives(queryClient, many);
  });
});

describe("movedRuns, checking every task once a minute", () => {
  const MINUTE_MS = 60_000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    recorded.clear();
    host.taskRuns.mockReset();
    host.taskRuns.mockImplementation(({ taskIds }) =>
      Promise.resolve(recordedOf(taskIds)),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a change nobody told of at the first reread after a minute, and not before", async () => {
    record("a", {});
    record("b", {});
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b");
    const following = movedRuns(queryClient);
    record("b", { status: "failed" });

    vi.advanceTimersByTime(MINUTE_MS - 1);
    await following.reread();
    expect(host.taskRuns).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await following.reread();
    await following.reread();

    expect(askedOf()).toEqual([taskIds]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("reads them a page at a time, the tasks that moved first and between two pages", async () => {
    recordRuns("a", 60);
    recordRuns("b", 40);
    recordRuns("c", 300);
    record("d", {});
    const queryClient = newClient();
    const { taskIds } = await shown(queryClient, "a", "b", "c", "d");
    const following = movedRuns(queryClient);
    vi.advanceTimersByTime(MINUTE_MS);
    following.add({ sessionId: null, taskId: "d" });
    const first = answersLater();
    const page = answersLater();

    const checking = following.reread();
    first.land();
    await vi.waitFor(() => {
      expect(askedOf()).toEqual([["d"], ["a", "b"]]);
    });
    record("d", { status: "success" });
    following.add({ sessionId: null, taskId: "d" });
    page.land();
    await checking;

    expect(askedOf()).toEqual([["d"], ["a", "b"], ["d"], ["c"], ["d"]]);
    expectWhatAFullReadGives(queryClient, taskIds);
  });

  it("leaves alone the runs of a list nobody shows", async () => {
    record("a", {});
    const queryClient = newClient();
    const { taskIds, leave } = await shown(queryClient, "a");
    leave();
    const following = movedRuns(queryClient);
    vi.advanceTimersByTime(MINUTE_MS);

    await following.reread();

    expect(host.taskRuns).not.toHaveBeenCalled();
    expectWhatAFullReadGives(queryClient, taskIds);
  });
});

function drawnFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
  for (let warmUp = 0; warmUp < 5; warmUp += 1) {
    next();
  }
  return {
    chance: (odds: number) => next() < odds,
    below: (limit: number) => Math.floor(next() * limit),
  };
}

async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}

describe("movedRuns, over sequences drawn from fixed seeds", () => {
  const BATCHES = 16;
  const BATCH = 25;
  const MOVES = 40;
  const EVERY_TASK = ["a", "b", "c", "d", "e", "f"];

  afterEach(() => {
    vi.useRealTimers();
  });

  async function staleAfter(seed: number): Promise<string[]> {
    const draw = drawnFrom(seed);
    const oneOf = (values: readonly string[]) =>
      values[draw.below(values.length)] ?? "";
    let runCount = 0;
    const started = () => ({ runId: `run-${(runCount += 1)}` });
    recorded.clear();
    for (const taskId of EVERY_TASK) {
      record(taskId, started());
    }
    host.taskRuns.mockReset();
    host.taskRuns.mockImplementation(async ({ taskIds }) => {
      const early = draw.chance(0.5) ? recordedOf(taskIds) : null;
      const fails = draw.chance(0.08);
      await turns(draw.below(6));
      if (fails) {
        throw new Error("no answer");
      }
      return early ?? recordedOf(taskIds);
    });

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: seed % 2 === 0 ? 2 : false, retryDelay: 0 },
      },
    });
    const following = movedRuns(queryClient);
    const rounds = roundsOf(
      () => following.reread(),
      new AbortController().signal,
    );
    let listed = ["a", "b", "c", "d"];
    const list = new QueryObserver(queryClient, taskRunsQuery(listed));
    const leaveList = list.subscribe(() => undefined);
    const panel: { leave?: () => void } = {};

    const told = (taskId: string, ...runs: Partial<TaskRun>[]) => {
      record(taskId, ...runs);
      following.add({
        sessionId: null,
        taskId: draw.chance(0.05) ? null : taskId,
      });
      rounds.ask();
    };
    const moves = [
      ...Array.from({ length: 10 }, () => (taskId: string) => {
        const runs = recorded.get(taskId) ?? [];
        const at = draw.below(runs.length);
        told(
          taskId,
          ...runs.map((run, index) =>
            index === at ? { ...run, stepIndex: draw.below(3) } : run,
          ),
        );
      }),
      (taskId: string) => {
        told(taskId, ...(recorded.get(taskId) ?? []), started());
      },
      (taskId: string) => {
        told(taskId, ...(recorded.get(taskId) ?? []).slice(1));
      },
      () => {
        const taskId = oneOf(EVERY_TASK);
        const others = listed.filter((id) => id !== taskId);
        listed =
          others.length < listed.length && others.length > 0
            ? others
            : [...others, taskId].toSorted((a, b) => a.localeCompare(b));
        list.setOptions(taskRunsQuery(listed));
      },
      (taskId: string) => {
        panel.leave?.();
        panel.leave = new QueryObserver(
          queryClient,
          taskRunsQuery([taskId]),
        ).subscribe(() => undefined);
      },
      () => {
        void queryClient.invalidateQueries();
      },
      () => {
        if (seed % 4 < 2) {
          vi.advanceTimersByTime(60_000);
        }
      },
    ];
    for (let move = 0; move < MOVES; move += 1) {
      moves[draw.below(moves.length)]?.(oneOf(listed));
      await turns(draw.below(4));
    }

    await vi.waitFor(async () => {
      await rounds.settled();
      expect(queryClient.isFetching()).toBe(0);
    });
    const stale = queryClient
      .getQueryCache()
      .getAll()
      .filter(({ state }) => state.status === "success" && !state.isInvalidated)
      .filter(({ state, meta }) => {
        const held = JSON.stringify(byTask(state.data as TaskRuns));
        const full = recordedOf(Object.values(meta ?? {}).flat() as string[]);
        return held !== JSON.stringify(byTask(full));
      })
      .map(({ queryHash }) => `seed ${seed}: ${queryHash}`);
    leaveList();
    panel.leave?.();
    queryClient.clear();
    return stale;
  }

  it.each(Array.from({ length: BATCHES }, (_, batch) => batch * BATCH + 1))(
    "ends every one on what a full read gives, from seed %i on",
    async (first) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const stale: string[] = [];
      for (let seed = first; seed < first + BATCH; seed += 1) {
        stale.push(...(await staleAfter(seed)));
      }

      expect(stale).toEqual([]);
    },
  );
});
