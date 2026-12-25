import type { KyselyPlugin } from "kysely";

export interface QueryCount {
  readonly plugin: KyselyPlugin;
  taken: () => number;
}

export function countQueries(): QueryCount {
  let queries = 0;
  return {
    plugin: {
      transformQuery: ({ node }) => {
        queries += 1;
        return node;
      },
      transformResult: ({ result }) => Promise.resolve(result),
    },
    taken: () => {
      const count = queries;
      queries = 0;
      return count;
    },
  };
}
