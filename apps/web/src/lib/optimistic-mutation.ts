import type { MutationKey, QueryClient, QueryKey } from "@tanstack/react-query";

export type OptimisticWrite<Input, Data, Output> = {
  queryKey: QueryKey;
  mutationKey: MutationKey;
  serializedBy?: (input: Input) => string;
  call: (input: Input, cached: Data | null) => Promise<Output>;
  apply: (data: Data, input: Input) => Data;
  revert: (data: Data, change: { input: Input; before: Data }) => Data;
};

type Turn = { previous: Promise<void>; done: () => void };

const NO_WAIT: Turn = { previous: Promise.resolve(), done: () => undefined };

const lines = new WeakMap<QueryClient, Map<string, Promise<void>>>();

function lineOf(queryClient: QueryClient): Map<string, Promise<void>> {
  const known = lines.get(queryClient);
  if (known !== undefined) {
    return known;
  }
  const line = new Map<string, Promise<void>>();
  lines.set(queryClient, line);
  return line;
}

function takeTurn(
  queryClient: QueryClient,
  { mutationKey, item }: { mutationKey: MutationKey; item: string },
): Turn {
  const line = lineOf(queryClient);
  const id = JSON.stringify([mutationKey, item]);
  const previous = line.get(id) ?? Promise.resolve();
  const finished = Promise.withResolvers<void>();
  const last = previous.then(() => finished.promise);
  line.set(id, last);
  void last.then(() => {
    if (line.get(id) === last) {
      line.delete(id);
    }
  });
  return { previous, done: () => finished.resolve() };
}

export function optimisticMutation<Input, Data, Output>(
  queryClient: QueryClient,
  write: OptimisticWrite<Input, Data, Output>,
) {
  const { queryKey, mutationKey, serializedBy, call, apply, revert } = write;
  return {
    mutationKey,
    mutationFn: async (input: Input): Promise<Output> => {
      const turn =
        serializedBy === undefined
          ? NO_WAIT
          : takeTurn(queryClient, { mutationKey, item: serializedBy(input) });
      try {
        await queryClient.cancelQueries({ queryKey });
        const before = queryClient.getQueryData<Data>(queryKey) ?? null;
        if (before !== null) {
          queryClient.setQueryData<Data>(queryKey, apply(before, input));
        }
        try {
          await turn.previous;
          return await call(
            input,
            queryClient.getQueryData<Data>(queryKey) ?? null,
          );
        } catch (error) {
          if (before !== null) {
            queryClient.setQueryData<Data>(queryKey, (current) =>
              current === undefined
                ? current
                : revert(current, { input, before }),
            );
          }
          throw error;
        }
      } finally {
        turn.done();
      }
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) === 1) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  };
}
