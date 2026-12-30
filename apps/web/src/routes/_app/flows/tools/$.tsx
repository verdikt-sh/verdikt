import { createFileRoute } from "@tanstack/react-router";

import { serverQuery } from "~/lib/host-queries";
import { toolCallsQuery, toolGroupsQuery, toolQuery } from "~/lib/tool-queries";
import { toolAt, validateToolSearch } from "~/lib/tool-ref";

export const Route = createFileRoute("/_app/flows/tools/$")({
  validateSearch: validateToolSearch,
  loaderDeps: ({ search: { repo } }) => ({ repo }),
  loader: ({
    context: { queryClient },
    params: { _splat: name = "" },
    deps: { repo },
  }) => {
    void queryClient
      .query(toolGroupsQuery())
      .then((groups) => {
        const listed = toolAt(groups, { name, repo });
        return listed === null
          ? null
          : Promise.all([
              queryClient.query(toolQuery({ repoId: listed.repoId, name })),
              queryClient
                .query({ ...serverQuery(), staleTime: Infinity })
                .then(({ shown }) =>
                  queryClient.query(toolCallsQuery(listed, shown)),
                ),
            ]);
      })
      .catch(() => null);
  },
  staticData: { rightPanel: false, toolScript: true },
});
