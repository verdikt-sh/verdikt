import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { optimisticMutation } from "~/lib/optimistic-mutation";

const QUERY_KEY = ["counter"];
const MUTATION_KEY = ["counter", "add"];

type Counter = { total: number };

type CounterHost = {
  call: (amount: number, cached: Counter | null) => Promise<null>;
  apply?: (counter: Counter, amount: number) => Counter;
};

function counterMutation(
  queryClient: QueryClient,
  call: (amount: number) => Promise<null>,
) {
  return new MutationObserver(
    queryClient,
    optimisticMutation(queryClient, {
      queryKey: QUERY_KEY,
      mutationKey: MUTATION_KEY,
      call,
      apply: (counter: Counter, amount: number) => ({
        total: counter.total + amount,
      }),
      revert: (counter, { input }) => ({ total: counter.total - input }),
    }),
  );
}

function add(counter: Counter, amount: number): Counter {
  return { total: counter.total + amount };
}

function serializedMutation(
  queryClient: QueryClient,
  { call, apply = add }: CounterHost,
) {
  return new MutationObserver(
    queryClient,
    optimisticMutation(queryClient, {
      queryKey: QUERY_KEY,
      mutationKey: MUTATION_KEY,
      serializedBy: () => "counter",
      call,
      apply,
      revert: (counter, { input }) => ({ total: counter.total - input }),
    }),
  );
}

describe("optimisticMutation", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
  });

  afterEach(() => {
    queryClient.clear();
  });

  it("writes the change into the cache before the host answers", async () => {
    queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
    const answer = Promise.withResolvers<null>();
    const adding = counterMutation(queryClient, () => answer.promise).mutate(2);

    await vi.waitFor(() => {
      expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 3 });
    });
    answer.resolve(null);
    await adding;
  });

  it("takes the change back out when the host refuses it", async () => {
    queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
    const refused = new Error("refused");

    await expect(
      counterMutation(queryClient, () => Promise.reject(refused)).mutate(2),
    ).rejects.toBe(refused);

    expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 1 });
  });

  it("calls the host and leaves the cache alone when nothing is cached", async () => {
    const call = vi.fn(() => Promise.resolve(null));

    await counterMutation(queryClient, call).mutate(2);

    expect(call).toHaveBeenCalledWith(2, null);
    expect(queryClient.getQueryData(QUERY_KEY)).toBeUndefined();
  });

  it("refetches once, after the last of overlapping changes settles", async () => {
    queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const first = Promise.withResolvers<null>();
    const second = Promise.withResolvers<null>();
    const firstAdding = counterMutation(
      queryClient,
      () => first.promise,
    ).mutate(1);
    const secondAdding = counterMutation(
      queryClient,
      () => second.promise,
    ).mutate(1);
    await vi.waitFor(() => {
      expect(queryClient.isMutating({ mutationKey: MUTATION_KEY })).toBe(2);
    });

    first.resolve(null);
    await firstAdding;
    expect(invalidate).not.toHaveBeenCalled();
    second.resolve(null);
    await secondAdding;

    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: QUERY_KEY });
  });

  describe("serialized", () => {
    it("shows two quick changes at once, and sends each after the one before, with what the cache holds then", async () => {
      queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
      const first = Promise.withResolvers<null>();
      const sent: (Counter | null)[] = [];
      const call = vi.fn((_amount: number, cached: Counter | null) => {
        sent.push(cached);
        return sent.length === 1 ? first.promise : Promise.resolve(null);
      });

      const adding = [
        serializedMutation(queryClient, { call }).mutate(1),
        serializedMutation(queryClient, { call }).mutate(2),
      ];
      await vi.waitFor(() => {
        expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 4 });
      });
      expect(call).toHaveBeenCalledOnce();

      first.resolve(null);
      await Promise.all(adding);

      expect(sent).toEqual([{ total: 4 }, { total: 4 }]);
    });

    it("takes back only the change the host refused, and keeps the one after it", async () => {
      queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
      const refused = new Error("refused");
      const first = Promise.withResolvers<null>();
      const sent: (Counter | null)[] = [];
      const call = vi.fn((_amount: number, cached: Counter | null) => {
        sent.push(cached);
        return sent.length === 1 ? first.promise : Promise.resolve(null);
      });
      vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();

      const refusing = serializedMutation(queryClient, { call }).mutate(1);
      const keeping = serializedMutation(queryClient, { call }).mutate(2);
      await vi.waitFor(() => {
        expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 4 });
      });

      first.reject(refused);
      await expect(refusing).rejects.toBe(refused);
      await keeping;

      expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 3 });
      expect(sent[1]).toEqual({ total: 3 });
    });

    it("sends the changes in the order they were made", async () => {
      queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
      const first = Promise.withResolvers<null>();
      const sent: number[] = [];
      const call = vi.fn((amount: number) => {
        sent.push(amount);
        return sent.length === 1 ? first.promise : Promise.resolve(null);
      });

      const adding = [1, 2, 3].map((amount) =>
        serializedMutation(queryClient, { call }).mutate(amount),
      );
      await vi.waitFor(() => {
        expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 7 });
      });
      first.resolve(null);
      await Promise.all(adding);

      expect(sent).toEqual([1, 2, 3]);
    });

    it("keeps the next change waiting for the one in flight when a change in between fails before it is sent", async () => {
      queryClient.setQueryData<Counter>(QUERY_KEY, { total: 1 });
      const broken = new Error("broken");
      const first = Promise.withResolvers<null>();
      const sent: number[] = [];
      const call = vi.fn((amount: number) => {
        sent.push(amount);
        return sent.length === 1 ? first.promise : Promise.resolve(null);
      });
      const applyOrBreak = (counter: Counter, amount: number): Counter => {
        if (amount === 2) {
          throw broken;
        }
        return add(counter, amount);
      };

      const adding = serializedMutation(queryClient, {
        call,
        apply: applyOrBreak,
      }).mutate(1);
      await expect(
        serializedMutation(queryClient, { call, apply: applyOrBreak }).mutate(
          2,
        ),
      ).rejects.toBe(broken);
      const third = serializedMutation(queryClient, {
        call,
        apply: applyOrBreak,
      }).mutate(3);
      await vi.waitFor(() => {
        expect(queryClient.getQueryData(QUERY_KEY)).toEqual({ total: 5 });
      });

      expect(sent).toEqual([1]);
      first.resolve(null);
      await Promise.all([adding, third]);
      expect(sent).toEqual([1, 3]);
    });

    it("sends the change of one item while another item's waits, and refetches once both are settled", async () => {
      const invalidate = vi.spyOn(queryClient, "invalidateQueries");
      const first = Promise.withResolvers<null>();
      const call = vi.fn(({ item, step }: { item: string; step: number }) =>
        item === "a" && step === 1 ? first.promise : Promise.resolve(null),
      );
      const send = (item: string, step: number) =>
        new MutationObserver(
          queryClient,
          optimisticMutation(queryClient, {
            queryKey: QUERY_KEY,
            mutationKey: MUTATION_KEY,
            serializedBy: (input: { item: string; step: number }) => input.item,
            call,
            apply: (counter: Counter) => counter,
            revert: (counter) => counter,
          }),
        ).mutate({ item, step });

      const slow = [send("a", 1), send("a", 2)];
      await send("b", 1);

      expect(call.mock.calls.map(([input]) => input)).toEqual([
        { item: "a", step: 1 },
        { item: "b", step: 1 },
      ]);
      expect(invalidate).not.toHaveBeenCalled();
      first.resolve(null);
      await Promise.all(slow);

      expect(call).toHaveBeenLastCalledWith({ item: "a", step: 2 }, null);
      expect(invalidate).toHaveBeenCalledExactlyOnceWith({
        queryKey: QUERY_KEY,
      });
    });
  });
});
