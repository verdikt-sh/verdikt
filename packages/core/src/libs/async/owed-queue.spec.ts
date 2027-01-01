import { OwedQueue } from "@repo/core/libs/async/owed-queue";
import { describe, expect, it } from "vitest";

function queueOf(items: readonly string[]) {
  const state = { asked: 1, isOwed: true, lists: 0 };
  const queue = new OwedQueue<string, string>({
    keyOf: (owner) => owner,
    asked: () => Promise.resolve(state.isOwed ? state.asked : null),
    list: () => {
      state.lists += 1;
      return Promise.resolve([...items]);
    },
    done: (_owner, asked) => {
      state.isOwed = asked !== state.asked;
      return Promise.resolve();
    },
  });
  return { queue, state };
}

describe("OwedQueue", () => {
  it("gives the same item until it is settled, then says the work is done", async () => {
    const { queue, state } = queueOf(["one", "two"]);
    await expect(queue.next("me")).resolves.toBe("one");
    await expect(queue.next("me")).resolves.toBe("one");
    queue.settled("me");
    await expect(queue.next("me")).resolves.toBe("two");
    queue.settled("me");
    expect(state.isOwed).toBe(true);

    await expect(queue.next("me")).resolves.toBeNull();

    expect(state).toMatchObject({ isOwed: false, lists: 1 });
  });

  it("gives what failed again only after a pause, and is not done before", async () => {
    const { queue, state } = queueOf(["one", "two"]);
    await queue.next("me");
    queue.failed("me");
    await expect(queue.next("me")).resolves.toBe("two");
    queue.settled("me");

    await expect(queue.next("me")).resolves.toBeNull();
    expect(state.isOwed).toBe(true);
    await expect(queue.next("me")).resolves.toBe("one");
  });

  it("lists again when the work is asked once more", async () => {
    const { queue, state } = queueOf(["one"]);
    await queue.next("me");
    queue.settled("me");
    state.asked = 2;

    await expect(queue.next("me")).resolves.toBe("one");
    expect(state.lists).toBe(2);
  });
});
