import { createFileRoute } from "@tanstack/react-router";

import { toolGroupsQuery, toolQuery } from "~/lib/tool-queries";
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
          : queryClient.query(toolQuery({ repoId: listed.repoId, name }));
      })
      .catch(() => null);
  },
  staticData: { rightPanel: false, toolScript: true },
});
