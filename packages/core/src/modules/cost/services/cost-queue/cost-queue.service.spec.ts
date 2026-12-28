import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { fakeLogging } from "@repo/core/test-utils/cost-testing";
import { beforeEach, describe, expect, it } from "vitest";

describe("CostQueueService", () => {
  let logger: ReturnType<typeof fakeLogging>["logger"];
  let queue: CostQueueService;
  let done: string[];

  beforeEach(() => {
    const fake = fakeLogging();
    ({ logger } = fake);
    queue = new CostQueueService(fake.logging);
    done = [];
  });

  function does(name: string, after: Promise<void> = Promise.resolve()) {
    return async (): Promise<void> => {
      await after;
      done.push(name);
    };
  }

  it("keeps the order of one task, and delays no other", async () => {
    const slow = Promise.withResolvers<void>();
    void queue.run(["one"], does("one: first", slow.promise));
    void queue.run(["one", "two"], does("one: second"));
    await queue.run(["three"], does("three"));
    expect(done).toEqual(["three"]);

    slow.resolve();
    await queue.settled();
    expect(done).toEqual(["three", "one: first", "one: second"]);
  });

  it("lets what goes alone wait for the work before it, and holds the work after it", async () => {
    const slow = Promise.withResolvers<void>();
    void queue.run(["one"], does("before", slow.promise));
    void queue.runAlone(does("alone"));
    void queue.run(["two"], does("after"));

    slow.resolve();
    await queue.settled();

    expect(done).toEqual(["before", "alone", "after"]);
  });

  it("waits for each task a work turns out to concern, and holds none of them for what goes alone", async () => {
    const slow = Promise.withResolvers<void>();
    const found = Promise.withResolvers<string[]>();
    void queue.run(["two"], does("two", slow.promise));
    void queue.run(() => found.promise, does("one and two"));
    void queue.runAlone(does("alone"));
    void queue.run(["one"], does("after"));

    found.resolve(["one", "two"]);
    slow.resolve();
    await queue.settled();

    expect(done).toEqual(["two", "one and two", "alone", "after"]);
  });

  it("logs a work that fails, and goes on", async () => {
    await queue.run(["one"], () => Promise.reject(new Error("disk full")));
    await queue.run(["one"], does("next"));

    expect(done).toEqual(["next"]);
    expect(logger.messages("error")).toEqual([
      "what the agents cost could not be recorded",
    ]);
  });

  it("ends the work under way when the app stops, and starts no other", async () => {
    const slow = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    void queue.run(["one"], async () => {
      started.resolve();
      await does("under way", slow.promise)();
    });
    void queue.run(["one"], does("waiting"));
    await started.promise;

    const stopped = queue.beforeApplicationShutdown();
    slow.resolve();
    await stopped;

    expect(done).toEqual(["under way"]);
  });

  it("does at once what cannot wait, even while the app stops, which waits for it", async () => {
    const slow = Promise.withResolvers<void>();
    void queue.run(["one"], does("under way", slow.promise));
    const stopped = queue.beforeApplicationShutdown();
    await queue.runAtOnce(does("at once"));
    expect(done).toEqual(["at once"]);

    void queue.runAtOnce(does("last", slow.promise));
    slow.resolve();
    await stopped;
    expect(done).toContain("last");
  });
});
