import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { describe, expect, it } from "vitest";

describe("KeyedQueue", () => {
  it("runs the work of one key one after the other, in the order it came", async () => {
    const queue = new KeyedQueue();
    const order: string[] = [];
    const gate = Promise.withResolvers<void>();

    const first = queue.run("a", async () => {
      await gate.promise;
      order.push("first");
      return 1;
    });
    const second = queue.run("a", () => {
      order.push("second");
      return Promise.resolve(2);
    });
    gate.resolve();

    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(["first", "second"]);
  });

  it("lets the work of another key run meanwhile", async () => {
    const queue = new KeyedQueue();
    const gate = Promise.withResolvers<void>();
    const held = queue.run("a", () => gate.promise);

    await expect(queue.run("b", () => Promise.resolve("b"))).resolves.toBe("b");

    gate.resolve();
    await held;
  });

  it("names the keys that still have work, and no other", async () => {
    const queue = new KeyedQueue();
    const gate = Promise.withResolvers<void>();
    const held = queue.run("a", () => gate.promise);
    await queue.run("b", () => Promise.resolve());

    expect(queue.keys()).toEqual(["a"]);

    gate.resolve();
    await held;
    expect(queue.keys()).toEqual([]);
  });

  it("goes on with a key after its work failed, and gives the failure to its caller only", async () => {
    const queue = new KeyedQueue();

    const failed = queue.run("a", () => Promise.reject(new Error("disk full")));
    const next = queue.run("a", () => Promise.resolve("next"));

    await expect(failed).rejects.toThrow("disk full");
    await expect(next).resolves.toBe("next");
  });

  it("holds the work asked while the second of a key runs, once the first has ended", async () => {
    const queue = new KeyedQueue();
    const order: string[] = [];
    const gates = new Map(
      ["first", "second", "third"].map((name) => [
        name,
        Promise.withResolvers<void>(),
      ]),
    );
    const ask = (name: string): Promise<void> =>
      queue.run("a", async () => {
        order.push(`${name} starts`);
        await gates.get(name)?.promise;
        order.push(`${name} ends`);
      });
    const first = ask("first");
    const second = ask("second");
    gates.get("first")?.resolve();
    await first;
    await new Promise(setImmediate);

    const third = ask("third");
    await new Promise(setImmediate);
    gates.get("third")?.resolve();
    gates.get("second")?.resolve();
    await Promise.all([second, third]);

    expect(order).toEqual([
      "first starts",
      "first ends",
      "second starts",
      "second ends",
      "third starts",
      "third ends",
    ]);
  });

  it("runs one work alone on several keys, whatever their order and named twice or not", async () => {
    const queue = new KeyedQueue();
    const order: string[] = [];
    const gate = Promise.withResolvers<void>();
    const held = queue.run("b", async () => {
      await gate.promise;
      order.push("b alone");
    });

    const several = ["first", "second"].map((name, index) =>
      queue.runAll(index === 0 ? ["b", "a", "b"] : ["a", "b"], () => {
        order.push(name);
        return Promise.resolve(name);
      }),
    );
    const after = queue.run("a", () => {
      order.push("a alone");
      return Promise.resolve();
    });
    gate.resolve();

    await expect(Promise.all(several)).resolves.toEqual(["first", "second"]);
    await Promise.all([held, after]);
    expect(order).toEqual(["b alone", "first", "second", "a alone"]);
  });
});
